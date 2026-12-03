
/**
 * DAVDESIGN AI OFFICE
 * DAVID AI BRIDGE V1
 *
 * Menghubungkan Ruang David ke Cloudflare Worker V1.4.0.
 * Fungsi: mengirim naskah dan data Bank Karakter/Bank Latar
 * untuk menghasilkan rancangan storyboard dari AI Director.
 *
 * Tidak membuat video.
 * Tidak mengubah naskah asli.
 * Tidak menghapus data lama.
 */

"use strict";

(() => {
  const WORKER_URL =
    "https://davdesign-ai-backend.akunquetsz.workers.dev";

  const PLAN_ENDPOINT =
    WORKER_URL + "/api/production/plan";

  const CHARACTER_KEYS = [
    "davdesign_character_identity",
    "davdesign_characters"
  ];

  const LOCATION_KEYS = [
    "davdesign_locations",
    "davdesign_backgrounds"
  ];

  const PLAN_KEY = "davdesign_v2_director_plans";

  const $ = id => document.getElementById(id);

  function readArray(keys) {
    for (const key of keys) {
      try {
        const data = JSON.parse(
          localStorage.getItem(key) || "[]"
        );

        if (Array.isArray(data) && data.length) {
          return data;
        }
      } catch (error) {
        console.warn("Data tidak dapat dibaca:", key);
      }
    }

    return [];
  }

  function cleanName(value) {
    return String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleLowerCase("id");
  }

  function getCharacterName(character) {
    return String(
      character.name ||
      character.character_name ||
      character.characterName ||
      character.nama ||
      ""
    ).trim();
  }

  function getLocationName(location) {
    return String(
      location.name ||
      location.title ||
      location.nama ||
      location.location_name ||
      location.locationName ||
      ""
    ).trim();
  }

  function getVoiceId(character) {
    return String(
      character.voice_id ||
      character.voiceId ||
      ""
    ).trim();
  }

  function getSettings() {
    return {
      style: $("animationStyle")?.value || "3D Kartun",
      quality: $("videoQuality")?.value || "1080p",
      ratio: $("videoRatio")?.value || "16:9",
      fps: $("frameRate")?.value || "24 FPS"
    };
  }

  function parseSourceScript(raw) {
    const lines = String(raw || "").split(/\r?\n/);

    const dialogues = [];
    const locationSegments = [];

    let currentLocation = "";
    let currentSegment = {
      location: "",
      dialogue_lines: []
    };

    for (let i = 0; i < lines.length; i++) {
      const original = lines[i].trim();

      if (!original) continue;

      if (/^latar\s*:/i.test(original)) {
        if (currentSegment.dialogue_lines.length) {
          locationSegments.push(currentSegment);
        }

        currentLocation = original
          .replace(/^latar\s*:/i, "")
          .trim();

        currentSegment = {
          location: currentLocation,
          dialogue_lines: []
        };

        continue;
      }

      const colon = original.indexOf(":");

      if (colon < 1) {
        throw new Error(
          "Format naskah tidak valid pada baris " + (i + 1)
        );
      }

      const speaker = original.slice(0, colon).trim();
      const dialogue = original.slice(colon + 1).trim();

      if (!speaker || !dialogue) {
        throw new Error(
          "Dialog kosong atau nama karakter tidak valid pada baris " +
          (i + 1)
        );
      }

      const line = {
        speaker,
        dialogue
      };

      dialogues.push(line);
      currentSegment.dialogue_lines.push(line);
      currentSegment.location = currentLocation;
    }

    if (currentSegment.dialogue_lines.length) {
      locationSegments.push(currentSegment);
    }

    if (!dialogues.length) {
      throw new Error("Naskah belum memiliki dialog.");
    }

    return {
      dialogues,
      scenes: locationSegments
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
      ...new Set(parsed.dialogues.map(line => cleanName(line.speaker)))
    ];

    const characters = [];

    for (const name of usedNames) {
      const record = characterRecords.find(item =>
        cleanName(getCharacterName(item)) === name
      );

      if (!record) {
        throw new Error(
          "Karakter tidak ditemukan di Bank Karakter: " + name
        );
      }

      const voiceId = getVoiceId(record);

      if (!voiceId) {
        throw new Error(
          "Karakter " + getCharacterName(record) +
          " belum memiliki Voice ID."
        );
      }

      characters.push({
        ...record,
        name: getCharacterName(record),
        voice_id: voiceId,
        identity_locked:
          record.identity_locked === true ||
          record.identityLocked === true
      });
    }

    /*
     * Worker V1.4.0 masih membatasi 15 karakter.
     * Batas ini tidak boleh disamarkan sebagai dukungan 20.
     */
    if (characters.length > 15) {
      throw new Error(
        "Worker V1.4.0 saat ini hanya menerima maksimal 15 karakter. " +
        "SOP DAVDESIGN mengizinkan 20 karakter, tetapi Worker perlu " +
        "diperbarui sebelum batas tersebut dapat digunakan."
      );
    }

    const usedLocations = [
      ...new Set(
        parsed.scenes
          .map(scene => cleanName(
            scene.location.replace(/\s+(siang|malam)$/i, "")
          ))
          .filter(Boolean)
      )
    ];

    const locations = [];

    for (const name of usedLocations) {
      const record = locationRecords.find(item =>
        cleanName(getLocationName(item)) === name
      );

      if (!record) {
        throw new Error(
          "Lokasi tidak ditemukan di Bank Latar: " + name
        );
      }

      locations.push({
        ...record,
        name: getLocationName(record)
      });
    }

    const settings = getSettings();
    const jobId = "JOB-" + Date.now();

    return {
      project: {
        id: jobId,
        title: "Produksi DAVDESIGN " + jobId,
        style: settings.style,
        quality: settings.quality,
        ratio: settings.ratio,
        fps: settings.fps
      },

      characters,
      locations,

      scenes: parsed.scenes,

      source_script: raw
    };
  }

  function createInterface() {
    if (!$("saveButton") || $("requestStoryboardButton")) {
      return;
    }

    const button = document.createElement("button");
    button.id = "requestStoryboardButton";
    button.type = "button";
    button.className = "primary";
    button.textContent = "MINTA DAVID BUAT STORYBOARD";

    const container = document.createElement("div");
    container.className = "panel";
    container.style.marginTop = "16px";

    const heading = document.createElement("h2");
    heading.textContent = "6. AI Director — Storyboard";

    const description = document.createElement("p");
    description.className = "hint";
    description.textContent =
      "David mengirim naskah dan data karakter/latar ke AI Director. " +
      "Hasilnya berupa rancangan adegan untuk diperiksa, bukan video jadi.";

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
      heading,
      description,
      button,
      status,
      result
    );

    $("saveButton").closest(".panel").after(container);

    button.addEventListener("click", requestStoryboard);
  }

  async function requestStoryboard() {
    const button = $("requestStoryboardButton");
    const status = $("directorBridgeStatus");
    const result = $("directorBridgeResult");

    if (!button || !status || !result) return;

    button.disabled = true;
    button.textContent = "DAVID SEDANG MENGHUBUNGI AI...";

    status.className = "status";
    status.textContent = "Memeriksa data dan mengirim naskah ke AI Director...";

    result.textContent = "Menunggu rancangan storyboard...";

    try {
      const payload = buildPayload();

      const response = await fetch(PLAN_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      let data;

      try {
        data = await response.json();
      } catch {
        throw new Error("Worker memberikan respons yang tidak dapat dibaca.");
      }

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "AI Director gagal memproses naskah."
        );
      }

      if (!data.plan) {
        throw new Error("Respons AI tidak berisi rancangan storyboard.");
      }

      const savedPlans = (() => {
        try {
          const old = JSON.parse(
            localStorage.getItem(PLAN_KEY) || "[]"
          );
          return Array.isArray(old) ? old : [];
        } catch {
          return [];
        }
      })();

      savedPlans.push({
        id: data.project_id || payload.project.id,
        created_at: new Date().toISOString(),
        source_script: payload.source_script,
        plan: data.plan,
        validated: data.validated === true,
        video_rendered: false
      });

      localStorage.setItem(
        PLAN_KEY,
        JSON.stringify(savedPlans)
      );

      status.className = "status good";
      status.textContent =
        "Storyboard berhasil diterima dan disimpan di perangkat ini. " +
        "Pemeriksaan dialog: " +
        (data.validated ? "LOLOS" : "BELUM TERKONFIRMASI") +
        ". Video belum dibuat.";

      result.textContent = JSON.stringify(data.plan, null, 2);

    } catch (error) {
      status.className = "status bad";
      status.textContent =
        "Permintaan belum berhasil: " + error.message;

      result.textContent =
        "Naskah asli tidak dihapus. Silakan periksa pesan kesalahan di atas.";
    } finally {
      button.disabled = false;
      button.textContent = "MINTA DAVID BUAT STORYBOARD";
    }
  }

  createInterface();

})();
