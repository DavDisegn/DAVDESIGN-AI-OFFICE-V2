
/**
 * DAVDESIGN AI OFFICE V2 — DAVID AI BRIDGE V4
 * Menghubungkan Ruang David ke Cloudflare Worker FREE.
 * Membaca Bank Karakter dan Bank Latar yang sudah ada.
 * Tidak mengubah atau menghapus data bank.
 * Menambahkan percobaan ulang otomatis untuk gangguan Gemini sementara.
 */
"use strict";

(() => {
  const WORKER_URL = "https://davdesign-ai-core.akunquetsz.workers.dev";
  const PLAN_ENDPOINT = WORKER_URL + "/api/production/plan";
  const PROVIDERS_ENDPOINT = WORKER_URL + "/api/system/providers";

  const CHARACTER_KEYS = [
    "davdesign_character_identity",
    "davdesign_characters"
  ];

  const LOCATION_KEYS = [
    "davdesign_locations",
    "davdesign_backgrounds"
  ];

  const PLAN_KEY = "davdesign_v2_director_plans";
  const MAX_CHARACTERS = 20;
  const MAX_LOCATIONS = 10;

  // Maksimal 3 permintaan termasuk permintaan pertama.
  const MAX_ATTEMPTS = 3;
  const RETRY_DELAYS = [2500, 6000];

  const $ = id => document.getElementById(id);

  function readArray(keys) {
    for (const key of keys) {
      try {
        const value = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(value) && value.length) return value;
      } catch (error) {
        console.warn("Bank tidak dapat dibaca:", key, error);
      }
    }
    return [];
  }

  function cleanName(value) {
    return String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleLowerCase("id-ID");
  }

  function withoutTimeOfDay(value) {
    return String(value || "")
      .trim()
      .replace(/\s+(pagi|siang|sore|malam)$/i, "")
      .trim();
  }

  function getCharacterName(item) {
    return String(
      item?.name ||
      item?.character_name ||
      item?.characterName ||
      item?.nama ||
      ""
    ).trim();
  }

  function getCharacterId(item) {
    return String(
      item?.id ||
      item?.character_id ||
      item?.characterId ||
      ""
    ).trim();
  }

  function getVoiceId(item) {
    return String(
      item?.voice_id ||
      item?.voiceId ||
      ""
    ).trim();
  }

  function getLocationName(item) {
    return String(
      item?.name ||
      item?.title ||
      item?.nama ||
      item?.location_name ||
      item?.locationName ||
      ""
    ).trim();
  }

  function getLocationId(item) {
    return String(
      item?.id ||
      item?.location_id ||
      item?.locationId ||
      item?.background_id ||
      ""
    ).trim();
  }

  // Parser mengikuti format naskah yang digunakan Worker V3.
  function parseSourceScript(raw) {
    const scenes = [];
    const allDialogues = [];
    const lines = String(raw || "").split(/\r?\n/);

    let currentLocation = "";
    let currentScene = {
      location: "",
      dialogue_lines: []
    };

    for (let i = 0; i < lines.length; i++) {
      const original = lines[i].trim();

      if (!original) continue;

      if (/^latar\s*:/i.test(original)) {
        const nextLocation = original
          .replace(/^latar\s*:/i, "")
          .trim();

        if (!nextLocation) {
          throw new Error(
            "Nama lokasi kosong pada baris " + (i + 1) + "."
          );
        }

        if (
          !currentLocation &&
          currentScene.dialogue_lines.length
        ) {
          currentLocation = nextLocation;
          currentScene.location = currentLocation;
        } else {
          if (currentScene.dialogue_lines.length) {
            scenes.push(currentScene);
          }

          currentLocation = nextLocation;

          currentScene = {
            location: currentLocation,
            dialogue_lines: []
          };
        }

        continue;
      }

      const colon = original.indexOf(":");

      if (colon < 1) {
        throw new Error(
          "Format tidak valid pada baris " + (i + 1) +
          ". Gunakan Nama Karakter: dialog atau Latar: nama lokasi."
        );
      }

      const speaker = original.slice(0, colon).trim();
      const dialogue = original.slice(colon + 1).trim();

      if (!speaker || !dialogue) {
        throw new Error(
          "Nama karakter atau dialog kosong pada baris " +
          (i + 1) + "."
        );
      }

      const line = {
        speaker,
        dialogue
      };

      allDialogues.push(line);
      currentScene.dialogue_lines.push(line);
      currentScene.location = currentLocation;
    }

    if (currentScene.dialogue_lines.length) {
      scenes.push(currentScene);
    }

    if (!allDialogues.length) {
      throw new Error("Naskah belum memiliki dialog.");
    }

    if (!scenes.length) {
      throw new Error("Naskah belum memiliki adegan.");
    }

    scenes.forEach((scene, index) => {
      scene.id = "SCENE-" + String(index + 1).padStart(3, "0");
    });

    return {
      scenes,
      dialogues: allDialogues
    };
  }

  function buildPayload() {
    const raw = $("script")?.value || "";

    if (!raw.trim()) {
      throw new Error("Silakan masukkan naskah terlebih dahulu.");
    }

    const parsed = parseSourceScript(raw);
    const characterRecords = readArray(CHARACTER_KEYS);
    const locationRecords = readArray(LOCATION_KEYS);

    const usedNames = [
      ...new Set(
        parsed.dialogues.map(line => cleanName(line.speaker))
      )
    ];

    if (usedNames.length > MAX_CHARACTERS) {
      throw new Error(
        "Naskah memakai " + usedNames.length +
        " karakter. Batas SOP adalah 20 karakter per episode."
      );
    }

    const characters = [];
    const usedVoiceIds = new Map();

    for (const name of usedNames) {
      const record = characterRecords.find(
        item => cleanName(getCharacterName(item)) === name
      );

      if (!record) {
        throw new Error(
          "Karakter tidak ditemukan di Bank Karakter: " + name
        );
      }

      const id = getCharacterId(record);
      const voiceId = getVoiceId(record);

      if (!id) {
        throw new Error(
          "Karakter " + getCharacterName(record) +
          " belum memiliki ID permanen."
        );
      }

      if (!voiceId) {
        throw new Error(
          "Karakter " + getCharacterName(record) +
          " belum memiliki Voice ID."
        );
      }

      if (usedVoiceIds.has(voiceId)) {
        throw new Error(
          "Voice ID " + voiceId +
          " dipakai oleh lebih dari satu karakter: " +
          usedVoiceIds.get(voiceId) + " dan " +
          getCharacterName(record) +
          ". SOP mewajibkan satu Voice ID unik per karakter."
        );
      }

      usedVoiceIds.set(voiceId, getCharacterName(record));

      characters.push({
        ...record,
        id,
        character_id: id,
        name: getCharacterName(record),
        voice_id: voiceId,
        identity_locked:
          record.identity_locked === true ||
          record.identityLocked === true
      });
    }

    const usedLocationNames = [
      ...new Set(
        parsed.scenes
          .map(scene =>
            cleanName(withoutTimeOfDay(scene.location))
          )
          .filter(Boolean)
      )
    ];

    if (usedLocationNames.length > MAX_LOCATIONS) {
      throw new Error(
        "Naskah memakai " + usedLocationNames.length +
        " lokasi unik. Batas SOP adalah 10 lokasi per episode."
      );
    }

    const locations = [];

    for (const normalizedName of usedLocationNames) {
      const record = locationRecords.find(
        item =>
          cleanName(getLocationName(item)) === normalizedName
      );

      if (!record) {
        throw new Error(
          "Lokasi tidak ditemukan di Bank Latar: " +
          normalizedName
        );
      }

      const id = getLocationId(record);

      locations.push({
        ...record,
        ...(id ? { id } : {}),
        name: getLocationName(record)
      });
    }

    const jobId = "JOB-" + Date.now();

    return {
      project: {
        id: jobId,
        title: "Produksi DAVDESIGN " + jobId,
        style: "REALISTIC_CINEMATIC_3D",
        quality: $("videoQuality")?.value || "1080p",
        ratio: "16:9",
        fps: "24 FPS"
      },
      characters,
      locations,
      scenes: parsed.scenes,
      source_script: raw
    };
  }

  function setStatus(element, message, type) {
    if (!element) return;

    element.className = "status" + (type ? " " + type : "");
    element.textContent = message;
  }

  function appendText(parent, tag, className, message) {
    const node = document.createElement(tag);

    if (className) {
      node.className = className;
    }

    node.textContent = message;
    parent.appendChild(node);

    return node;
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Gangguan sementara yang layak dicoba ulang.
  // HTTP 429 tidak diulang agar tidak terus mengirim saat kuota dibatasi.
  function isTemporaryFailure(statusCode, message) {
    if (statusCode === 429) return false;

    if ([408, 500, 502, 503, 504].includes(statusCode)) {
      return true;
    }

    return /overload|overloaded|temporarily unavailable|temporary|unavailable|tidak tersedia|kelebihan beban|coba lagi nanti|try again later|capacity|server busy/i
      .test(String(message || ""));
  }

  async function requestWithRetry(payload, statusElement) {
    let lastError = "AI Director belum memberikan hasil.";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (attempt === 1) {
        setStatus(
          statusElement,
          "Mengirim naskah ke AI Director Gemini Free Tier..."
        );
      } else {
        setStatus(
          statusElement,
          "Gemini sedang mengalami gangguan sementara. " +
          "Percobaan ulang otomatis " + attempt + "/" +
          MAX_ATTEMPTS + "..."
        );
      }

      let response;

      try {
        response = await fetch(PLAN_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        });
      } catch (networkError) {
        lastError =
          "Koneksi ke Worker terganggu: " +
          (networkError.message || "koneksi gagal");

        if (attempt < MAX_ATTEMPTS) {
          setStatus(
            statusElement,
            lastError +
            "\nMencoba kembali secara otomatis..."
          );

          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      let data;

      try {
        data = await response.json();
      } catch (parseError) {
        lastError =
          "Worker memberikan respons yang tidak dapat dibaca.";

        if (
          isTemporaryFailure(response.status, lastError) &&
          attempt < MAX_ATTEMPTS
        ) {
          setStatus(
            statusElement,
            lastError +
            "\nPercobaan ulang " + (attempt + 1) +
            "/" + MAX_ATTEMPTS + "..."
          );

          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      if (!response.ok || !data.success) {
        lastError =
          data.error ||
          "AI Director gagal memproses naskah.";

        if (
          isTemporaryFailure(response.status, lastError) &&
          attempt < MAX_ATTEMPTS
        ) {
          setStatus(
            statusElement,
            "Gemini belum tersedia atau sedang sibuk.\n" +
            "Percobaan ulang " + (attempt + 1) +
            "/" + MAX_ATTEMPTS + "...\n" +
            "Naskah dan data karakter tetap aman."
          );

          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      return data;
    }

    throw new Error(
      lastError +
      "\nPercobaan ulang otomatis sudah mencapai batas."
    );
  }

  async function refreshProviderStatus(target) {
    setStatus(target, "Memeriksa daftar layanan AI Worker...");

    try {
      const response = await fetch(
        PROVIDERS_ENDPOINT,
        {
          method: "GET",
          cache: "no-store"
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Tidak dapat membaca status penyedia."
        );
      }

      const primary = data.primary_text || {};
      const voice = data.character_voice_studio || {};
      const fallback = data.free_fallback || {};

      const lines = [
        "AI Director: " +
          (primary.configured
            ? primary.model + " — Secret terpasang, siap diuji"
            : "Secret Gemini utama belum terpasang"),

        "Voice Studio: " +
          (voice.configured
            ? voice.model + " — Secret khusus suara terpasang"
            : "Secret Voice Studio belum terpasang"),

        "Cadangan Mistral: " +
          (fallback.active
            ? "diaktifkan oleh pemilik"
            : "terkunci sampai Free Mode dipastikan"),

        "Video render: NONAKTIF pada edisi gratis; " +
          "tidak ada permintaan berbayar.",

        "Kunci API tidak dikirim ke halaman GitHub."
      ];

      setStatus(target, lines.join("\n"), "good");

    } catch (error) {
      setStatus(
        target,
        "Status penyedia belum dapat dibaca: " + error.message,
        "bad"
      );
    }
  }

  function createInterface() {
    const saveButton = $("saveButton");

    if (!saveButton || $("requestStoryboardButton")) {
      return;
    }

    const container = document.createElement("section");
    container.className = "panel";
    container.style.marginTop = "16px";

    appendText(
      container,
      "h2",
      "",
      "6. AI Director — Storyboard Visual 3D Realistis"
    );

    appendText(
      container,
      "p",
      "hint",
      "David mengirim naskah asli serta data Bank Karakter/Bank Latar. " +
      "AI hanya menyusun arahan visual, kamera, blocking, ekspresi, " +
      "pencahayaan, dan kontinuitas. Dialog tidak boleh ditulis ulang."
    );

    const providerStatus = document.createElement("div");
    providerStatus.id = "directorProviderStatus";
    providerStatus.className = "status";
    providerStatus.textContent = "Memeriksa layanan AI...";

    const refreshButton = document.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "secondary";
    refreshButton.textContent = "PERIKSA STATUS API";

    refreshButton.addEventListener(
      "click",
      () => refreshProviderStatus(providerStatus)
    );

    const button = document.createElement("button");
    button.id = "requestStoryboardButton";
    button.type = "button";
    button.className = "primary";
    button.textContent = "MINTA DAVID BUAT STORYBOARD";

    const status = document.createElement("div");
    status.id = "directorBridgeStatus";
    status.className = "status";
    status.textContent = "Belum ada permintaan storyboard.";

    const result = document.createElement("pre");
    result.id = "directorBridgeResult";
    result.className = "status";
    result.style.whiteSpace = "pre-wrap";
    result.style.overflowWrap = "anywhere";
    result.style.maxHeight = "600px";
    result.style.overflow = "auto";
    result.textContent = "Hasil storyboard akan tampil di sini.";

    container.append(
      providerStatus,
      refreshButton,
      button,
      status,
      result
    );

    saveButton.closest(".panel").after(container);

    refreshProviderStatus(providerStatus);
    button.addEventListener("click", requestStoryboard);
  }

  async function requestStoryboard() {
    const button = $("requestStoryboardButton");
    const status = $("directorBridgeStatus");
    const result = $("directorBridgeResult");

    if (!button || !status || !result) {
      return;
    }

    button.disabled = true;
    button.textContent = "DAVID SEDANG MEMBUAT STORYBOARD...";

    setStatus(
      status,
      "Memeriksa naskah, ID karakter, Voice ID, dan Bank Latar..."
    );

    result.textContent = "Menunggu rancangan visual...";

    try {
      const payload = buildPayload();

      setStatus(
        status,
        "Data sesuai. Menyiapkan permintaan AI Director..."
      );

      const data = await requestWithRetry(payload, status);

      if (!data.plan || !Array.isArray(data.plan.scenes)) {
        throw new Error(
          "Respons AI tidak berisi storyboard yang dapat diperiksa."
        );
      }

      let savedPlans = [];

      try {
        const old = JSON.parse(
          localStorage.getItem(PLAN_KEY) || "[]"
        );

        if (Array.isArray(old)) {
          savedPlans = old;
        }

      } catch (error) {
        console.warn(
          "Arsip storyboard lama tidak terbaca; tidak ditimpa.",
          error
        );

        throw new Error(
          "Arsip storyboard di perangkat tidak dapat dibaca. " +
          "Arsip lama tidak diubah."
        );
      }

      savedPlans.push({
        id: data.project_id || payload.project.id,
        created_at: new Date().toISOString(),
        source_script: payload.source_script,
        plan: data.plan,
        provider: data.provider || "AI Director",
        validated: data.validated === true,
        video_rendered: false,
        rendering_status:
          data.rendering_status || "NOT_CONNECTED_FREE_MODE"
      });

      localStorage.setItem(
        PLAN_KEY,
        JSON.stringify(savedPlans)
      );

      const validation = data.validation || {};

      setStatus(
        status,
        "STORYBOARD BERHASIL DITERIMA.\n" +
        "Penyedia: " + (data.provider || "AI Director") + "\n" +
        "Pemeriksaan dialog asli: " +
          (validation.original_dialogue_copied_without_ai_rewrite
            ? "LOLOS"
            : "PERLU DIPERIKSA") + "\n" +
        "Urutan adegan: " +
          (validation.original_scene_order_preserved
            ? "DIPERTAHANKAN"
            : "PERLU DIPERIKSA") + "\n" +
        "Karakter: " + payload.characters.length +
          "/20 · Lokasi: " + payload.locations.length + "/10\n" +
        "Target: 3D sinematik realistis · 16:9 · 24 FPS\n" +
        "Video final: BELUM TERSEDIA pada edisi gratis. " +
        "Storyboard saja yang dibuat.",
        "good"
      );

      result.textContent = JSON.stringify(
        data.plan,
        null,
        2
      );

    } catch (error) {
      setStatus(
        status,
        "Permintaan belum berhasil: " + error.message +
        "\nNaskah dan Bank Karakter/Bank Latar tidak dihapus.",
        "bad"
      );

      result.textContent =
        "Tidak ada perubahan pada naskah atau bank data.";

    } finally {
      button.disabled = false;
      button.textContent = "MINTA DAVID BUAT STORYBOARD";
    }
  }

  createInterface();
})();
