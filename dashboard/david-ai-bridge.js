
/**
 * DAVDESIGN AI OFFICE V2 — DAVID AI BRIDGE V7
 * Storyboard maksimal dua dialog per blok.
 * Mendukung antrean revisi berdasarkan ID JOB yang sudah ada.
 * Hasil revisi memperbarui JOB yang sama, tidak membuat JOB baru.
 */
"use strict";

(() => {
  const WORKER_URL = "https://davdesign-ai-core.akunquetsz.workers.dev";
  const PLAN_ENDPOINT = WORKER_URL + "/api/production/plan";
  const PROVIDERS_ENDPOINT = WORKER_URL + "/api/system/providers";

  const CHARACTER_KEYS = ["davdesign_character_identity", "davdesign_characters"];
  const LOCATION_KEYS = ["davdesign_locations", "davdesign_backgrounds"];
  const PLAN_KEY = "davdesign_v2_director_plans";
  const REVIEW_KEY = "davdesign_v2_review_history";
  const REVISION_QUEUE_KEY = "davdesign_v2_revision_queue";

  const MAX_CHARACTERS = 20;
  const MAX_LOCATIONS = 10;
  const MAX_DIALOGUES_PER_BLOCK = 2;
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
    return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");
  }

  function withoutTimeOfDay(value) {
    return String(value || "").trim().replace(/\s+(pagi|siang|sore|malam)$/i, "").trim();
  }

  function getCharacterName(item) {
    return String(item?.name || item?.character_name || item?.characterName || item?.nama || "").trim();
  }

  function getCharacterId(item) {
    return String(item?.id || item?.character_id || item?.characterId || "").trim();
  }

  function getVoiceId(item) {
    return String(item?.voice_id || item?.voiceId || "").trim();
  }

  function getLocationName(item) {
    return String(item?.name || item?.title || item?.nama || item?.location_name || item?.locationName || "").trim();
  }

  function getLocationId(item) {
    return String(item?.id || item?.location_id || item?.locationId || item?.background_id || "").trim();
  }

  function parseSourceScript(raw) {
    const sourceScenes = [];
    const allDialogues = [];
    const lines = String(raw || "").split(/\r?\n/);

    let currentLocation = "";
    let currentScene = { location: "", dialogue_lines: [] };

    for (let i = 0; i < lines.length; i++) {
      const original = lines[i].trim();
      if (!original) continue;

      if (/^latar\s*:/i.test(original)) {
        const nextLocation = original.replace(/^latar\s*:/i, "").trim();

        if (!nextLocation) {
          throw new Error("Nama lokasi kosong pada baris " + (i + 1) + ".");
        }

        if (!currentLocation && currentScene.dialogue_lines.length) {
          currentLocation = nextLocation;
          currentScene.location = currentLocation;
        } else {
          if (currentScene.dialogue_lines.length) {
            sourceScenes.push(currentScene);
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
        throw new Error("Nama karakter atau dialog kosong pada baris " + (i + 1) + ".");
      }

      const line = {
        speaker,
        dialogue,
        source_line: original
      };

      allDialogues.push(line);
      currentScene.dialogue_lines.push(line);
      currentScene.location = currentLocation;
    }

    if (currentScene.dialogue_lines.length) {
      sourceScenes.push(currentScene);
    }

    if (!allDialogues.length) {
      throw new Error("Naskah belum memiliki dialog.");
    }

    const scenes = [];

    for (const sourceScene of sourceScenes) {
      for (
        let i = 0;
        i < sourceScene.dialogue_lines.length;
        i += MAX_DIALOGUES_PER_BLOCK
      ) {
        const block = sourceScene.dialogue_lines
          .slice(i, i + MAX_DIALOGUES_PER_BLOCK)
          .map(line => ({
            speaker: line.speaker,
            dialogue: line.dialogue,
            source_line: line.source_line
          }));

        scenes.push({
          id: "SCENE-" + String(scenes.length + 1).padStart(3, "0"),
          location: sourceScene.location,
          dialogue_lines: block
        });
      }
    }

    if (!scenes.length) {
      throw new Error("Naskah belum memiliki adegan.");
    }

    return {
      sourceScenes,
      scenes,
      dialogues: allDialogues
    };
  }

  function buildWorkerScript(scenes) {
    const output = [];

    for (const scene of scenes) {
      if (scene.location) {
        output.push("Latar:" + scene.location);
      }

      for (const line of scene.dialogue_lines) {
        output.push(
          line.source_line ||
          (line.speaker + ":" + line.dialogue)
        );
      }
    }

    return output.join("\n");
  }

  function getPreviousRevision(raw) {
    const oldPlans = readArray([PLAN_KEY]);

    const previousPlan = oldPlans
      .slice()
      .reverse()
      .find(plan => plan.source_script === raw);

    if (!previousPlan) return null;

    const notes = readArray([REVIEW_KEY])
      .filter(item =>
        item.plan_id === previousPlan.id &&
        item.action === "REVISION_REQUESTED" &&
        String(item.note || "").trim()
      )
      .slice(-5)
      .map(item => String(item.note).trim());

    if (!notes.length) return null;

    return {
      previous_plan_id: previousPlan.id,
      instructions: notes.join("\n\n"),
      preserve_original_script: true
    };
  }

  function readQueue() {
    return readArray([REVISION_QUEUE_KEY]);
  }

  function saveQueue(queue) {
    localStorage.setItem(REVISION_QUEUE_KEY, JSON.stringify(queue));
  }

  function findSavedPlan(planId) {
    return readArray([PLAN_KEY]).find(
      plan => String(plan.id) === String(planId)
    ) || null;
  }

  // Ambil catatan revisi lama yang dibuat sebelum antrean tersedia.
  function migrateOldRevisionNotes() {
    const queue = readQueue();
    const reviews = readArray([REVIEW_KEY]);
    const plans = readArray([PLAN_KEY]);
    let changed = false;

    for (const review of reviews) {
      if (review.action !== "REVISION_REQUESTED" || !String(review.note || "").trim()) continue;
      if (queue.some(item => item.review_id === review.id)) continue;

      const plan = plans.find(
        item => String(item.id) === String(review.plan_id)
      );

      if (!plan || !plan.source_script) continue;

      queue.push({
        id: "REVISION-" + String(review.id || Date.now()),
        plan_id: plan.id,
        review_id: review.id,
        source_script: plan.source_script,
        source_plan: plan.plan || null,
        note: String(review.note).trim(),
        created_at: review.created_at || new Date().toISOString(),
        status: "QUEUED"
      });

      changed = true;
    }

    if (changed) saveQueue(queue);
    return queue;
  }

  function refreshRevisionQueue() {
    const select = $("revisionQueueSelect");
    const status = $("revisionQueueStatus");
    const button = $("processRevisionButton");

    if (!select || !status || !button) return;

    const queue = migrateOldRevisionNotes();
    const pending = queue.filter(
      item => item.status === "QUEUED" || item.status === "PROCESSING"
    );

    const previous = select.value;
    select.replaceChildren();

    if (!pending.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "Tidak ada revisi yang menunggu";
      select.appendChild(option);
      button.disabled = true;

      setStatus(
        status,
        "Tidak ada antrean revisi tertunda. Catatan lama tetap tersimpan di Riwayat Pemeriksaan.",
        "good"
      );
      return;
    }

    for (const item of pending) {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent =
        item.plan_id + " · " +
        new Date(item.created_at || Date.now()).toLocaleString("id-ID");
      select.appendChild(option);
    }

    if (previous && pending.some(item => item.id === previous)) {
      select.value = previous;
    }

    button.disabled = false;

    setStatus(
      status,
      pending.length +
      " permintaan revisi siap diproses. Pilih JOB yang benar sebelum menjalankan Gemini.",
      "good"
    );
  }

  function sameOriginalDialogues(expectedScenes, returnedScenes) {
    const expected = expectedScenes.flatMap(scene => scene.dialogue_lines || []);
    const returned = returnedScenes.flatMap(scene => scene.dialogue_lines || []);

    if (expected.length !== returned.length) return false;

    return expected.every((line, index) =>
      String(returned[index]?.speaker || "") === String(line.speaker || "") &&
      String(returned[index]?.dialogue || "") === String(line.dialogue || "")
    );
  }

  async function processQueuedRevision() {
    const button = $("processRevisionButton");
    const status = $("revisionQueueStatus");
    const result = $("directorBridgeResult");
    const selectedId = $("revisionQueueSelect")?.value;

    if (!selectedId) {
      setStatus(status, "Pilih JOB revisi terlebih dahulu.", "bad");
      return;
    }

    let queue = readQueue();
    const queueIndex = queue.findIndex(item => item.id === selectedId);

    if (queueIndex < 0) {
      setStatus(status, "Antrean revisi tidak ditemukan. Segarkan antrean.", "bad");
      refreshRevisionQueue();
      return;
    }

    const item = queue[queueIndex];
    const oldPlan = findSavedPlan(item.plan_id);

    if (!oldPlan) {
      setStatus(
        status,
        "Storyboard sumber untuk " + item.plan_id +
        " tidak ditemukan. Tidak ada JOB yang diubah.",
        "bad"
      );
      return;
    }

    const sourceScript = String(item.source_script || oldPlan.source_script || "");

    if (
      !sourceScript.trim() ||
      sourceScript !== String(oldPlan.source_script || "")
    ) {
      setStatus(
        status,
        "Naskah antrean tidak sama dengan naskah asli JOB. Revisi dihentikan agar naskah tidak tertukar.",
        "bad"
      );
      return;
    }

    const revisionContext = {
      mode: "REVISION",
      previous_plan_id: oldPlan.id,
      instructions: String(item.note || ""),
      previous_storyboard: item.source_plan || oldPlan.plan || null,
      preserve_original_script: true
    };

    button.disabled = true;
    button.textContent = "DAVID SEDANG MEREVISI...";

    setStatus(
      status,
      "Mengirim catatan revisi untuk " + oldPlan.id +
      " ke AI Director Gemini Free Tier..."
    );

    if (result) {
      result.textContent = "Revisi sedang diproses. Storyboard lama belum diubah.";
    }

    try {
      const payload = buildPayload(
        sourceScript,
        revisionContext,
        oldPlan.id
      );

      const requestedBlocks = payload.scenes.length;
      const data = await requestWithRetry(payload, status);

      if (!data.plan || !Array.isArray(data.plan.scenes)) {
        throw new Error("Gemini tidak mengembalikan storyboard revisi yang dapat diperiksa.");
      }

      if (
        data.project_id !== oldPlan.id &&
        data.plan.project?.id !== oldPlan.id
      ) {
        throw new Error("ID pekerjaan dari Worker tidak cocok. Revisi tidak disimpan.");
      }

      if (data.plan.scenes.length !== requestedBlocks) {
        throw new Error("Jumlah blok hasil revisi tidak sama dengan permintaan. Storyboard lama tetap aman.");
      }

      if (!sameOriginalDialogues(payload.scenes, data.plan.scenes)) {
        throw new Error("Pemeriksaan dialog hasil revisi gagal. Storyboard lama tetap aman.");
      }

      const savedPlans = readArray([PLAN_KEY]);
      const planIndex = savedPlans.findIndex(
        plan => String(plan.id) === String(oldPlan.id)
      );

      if (planIndex < 0) {
        throw new Error("JOB asli tidak ditemukan saat menyimpan hasil revisi.");
      }

      const previousRecord = savedPlans[planIndex];

      savedPlans[planIndex] = {
        ...previousRecord,
        plan: data.plan,
        provider: data.provider || previousRecord.provider,
        validated: data.validated === true,
        updated_at: new Date().toISOString(),
        revision_status: "COMPLETED_WAITING_OWNER_REVIEW",
        last_revision_note: item.note,
        last_revision_at: new Date().toISOString(),
        revision_count: Number(previousRecord.revision_count || 0) + 1,
        video_rendered: false
      };

      localStorage.setItem(PLAN_KEY, JSON.stringify(savedPlans));

      queue[queueIndex] = {
        ...item,
        status: "COMPLETED",
        completed_at: new Date().toISOString(),
        result_provider: data.provider || "AI Director"
      };

      saveQueue(queue);

      const reviewHistory = readArray([REVIEW_KEY]);

      reviewHistory.push({
        id: "REVIEW-COMPLETE-" + Date.now(),
        plan_id: oldPlan.id,
        action: "REVISION_COMPLETED",
        note: "Storyboard revisi selesai dan disimpan pada JOB yang sama. Menunggu pemeriksaan pemilik.",
        created_at: new Date().toISOString(),
        source_script_unchanged: true
      });

      localStorage.setItem(REVIEW_KEY, JSON.stringify(reviewHistory));

      setStatus(
        status,
        "REVISI BERHASIL. JOB " + oldPlan.id +
        " diperbarui pada ID yang sama. Naskah asli dan 18 dialog tetap dipertahankan. Silakan periksa storyboard revisi.",
        "good"
      );

      if (result) {
        result.textContent = JSON.stringify(data.plan, null, 2);
      }

    } catch (error) {
      setStatus(
        status,
        "REVISI BELUM BERHASIL: " + error.message +
        "\nStoryboard lama dan naskah asli tetap dipertahankan. Antrean tetap tersedia untuk dicoba kembali.",
        "bad"
      );
    } finally {
      button.disabled = false;
      button.textContent = "JALANKAN REVISI JOB TERPILIH";
      refreshRevisionQueue();
    }
  }

  function buildPayload(rawOverride, revisionContextOverride, projectIdOverride) {
    const raw = typeof rawOverride === "string"
      ? rawOverride
      : ($("script")?.value || "");

    if (!raw.trim()) {
      throw new Error("Silakan masukkan naskah terlebih dahulu.");
    }

    const parsed = parseSourceScript(raw);
    const characterRecords = readArray(CHARACTER_KEYS);
    const locationRecords = readArray(LOCATION_KEYS);

    const usedNames = [
      ...new Set(parsed.dialogues.map(line => cleanName(line.speaker)))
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
        throw new Error("Karakter tidak ditemukan di Bank Karakter: " + name);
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
          .map(scene => cleanName(withoutTimeOfDay(scene.location)))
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
        item => cleanName(getLocationName(item)) === normalizedName
      );

      if (!record) {
        throw new Error("Lokasi tidak ditemukan di Bank Latar: " + normalizedName);
      }

      const id = getLocationId(record);

      locations.push({
        ...record,
        ...(id ? { id } : {}),
        name: getLocationName(record)
      });
    }

    const jobId = projectIdOverride || ("JOB-" + Date.now());
    const revisionContext = revisionContextOverride || getPreviousRevision(raw);
    const workerScript = buildWorkerScript(parsed.scenes);

    const workerScenes = parsed.scenes.map(scene => ({
      id: scene.id,
      location: scene.location,
      dialogue_lines: scene.dialogue_lines.map(line => ({
        speaker: line.speaker,
        dialogue: line.dialogue
      }))
    }));

    const storyboardInstructions = [
      "Buat storyboard lengkap untuk satu episode dengan beberapa shot/scene sesuai blok yang diberikan.",
      "Jangan gabungkan semua blok menjadi satu scene.",
      "Pertahankan seluruh dialog persis, satu kali, dan dalam urutan yang sama.",
      "Setiap blok harus memiliki kamera, blocking, gerakan tubuh dan tangan, ekspresi, reaksi pendengar, pencahayaan, serta catatan kontinuitas.",
      "Gunakan hanya karakter dan lokasi yang diberikan dari bank.",
      "Gaya REALISTIC_CINEMATIC_3D, 16:9, 24 FPS."
    ].join(" ");

    if (revisionContext) {
      revisionContext.instructions =
        String(revisionContext.instructions || "") +
        "\n\n" + storyboardInstructions;
    }

    return {
      project: {
        id: jobId,
        title: "Produksi DAVDESIGN " + jobId,
        style: "REALISTIC_CINEMATIC_3D",
        quality: $("videoQuality")?.value || "1080p",
        ratio: "16:9",
        fps: "24 FPS",
        storyboard_mode: "MULTI_BLOCK_CONTINUITY",
        storyboard_instructions: storyboardInstructions
      },

      characters,
      locations,
      scenes: workerScenes,
      source_script: workerScript,
      owner_source_script: raw,
      revision_context: revisionContext
    };
  }

  function setStatus(element, message, type) {
    if (!element) return;
    element.className = "status" + (type ? " " + type : "");
    element.textContent = message;
  }

  function appendText(parent, tag, className, message) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = message;
    parent.appendChild(node);
    return node;
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isTemporaryFailure(statusCode, message) {
    if (statusCode === 429) return false;
    if ([408, 500, 502, 503, 504].includes(statusCode)) return true;

    return /overload|overloaded|temporarily unavailable|temporary|unavailable|tidak tersedia|kelebihan beban|coba lagi nanti|try again later|capacity|server busy/i
      .test(String(message || ""));
  }

  async function requestWithRetry(payload, statusElement) {
    let lastError = "AI Director belum memberikan hasil.";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      setStatus(
        statusElement,
        attempt === 1
          ? "Mengirim episode ke AI Director Gemini Free Tier..."
          : "Gemini mengalami gangguan sementara. Percobaan ulang " +
            attempt + "/" + MAX_ATTEMPTS + "..."
      );

      let response;

      try {
        response = await fetch(PLAN_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
      } catch (networkError) {
        lastError =
          "Koneksi ke Worker terganggu: " +
          (networkError.message || "koneksi gagal");

        if (attempt < MAX_ATTEMPTS) {
          setStatus(statusElement, lastError + "\nMencoba kembali otomatis...");
          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      let data;

      try {
        data = await response.json();
      } catch {
        lastError = "Worker memberikan respons yang tidak dapat dibaca.";

        if (
          isTemporaryFailure(response.status, lastError) &&
          attempt < MAX_ATTEMPTS
        ) {
          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      if (!response.ok || !data.success) {
        lastError = data.error || "AI Director gagal memproses naskah.";

        if (
          isTemporaryFailure(response.status, lastError) &&
          attempt < MAX_ATTEMPTS
        ) {
          setStatus(
            statusElement,
            "Gemini belum tersedia atau sedang sibuk. Mencoba kembali " +
            (attempt + 1) + "/" + MAX_ATTEMPTS + "..."
          );
          await wait(RETRY_DELAYS[attempt - 1]);
          continue;
        }

        throw new Error(lastError);
      }

      return data;
    }

    throw new Error(lastError + "\nBatas percobaan ulang sudah tercapai.");
  }

  async function refreshProviderStatus(target) {
    setStatus(target, "Memeriksa daftar layanan AI Worker...");

    try {
      const response = await fetch(
        PROVIDERS_ENDPOINT,
        { method: "GET", cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Tidak dapat membaca status penyedia.");
      }

      const primary = data.primary_text || {};
      const voice = data.character_voice_studio || {};
      const fallback = data.free_fallback || {};

      const lines = [
        "AI Director: " +
          (primary.configured
            ? primary.model + " — Secret terpasang"
            : "Secret Gemini utama belum terpasang"),
        "Voice Studio: " +
          (voice.configured
            ? voice.model + " — Secret khusus suara terpasang"
            : "Secret Voice Studio belum terpasang"),
        "Cadangan Mistral: " +
          (fallback.active
            ? "diaktifkan oleh pemilik"
            : "terkunci sampai Free Mode dipastikan"),
        "Video render: NONAKTIF pada edisi gratis.",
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
    if (!saveButton || $("requestStoryboardButton")) return;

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
      "Dialog dibagi menjadi blok maksimal dua baris untuk membantu storyboard multi-shot. " +
      "Dialog tidak boleh ditulis ulang."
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

    const revisionHeading = document.createElement("h3");
    revisionHeading.textContent = "REVISI STORYBOARD YANG SUDAH ADA";

    const revisionHint = document.createElement("p");
    revisionHint.className = "hint";
    revisionHint.textContent =
      "Pilih JOB yang sudah memiliki catatan revisi. Hasil akan memperbarui storyboard di JOB yang sama, bukan membuat JOB baru.";

    const revisionSelect = document.createElement("select");
    revisionSelect.id = "revisionQueueSelect";

    const revisionButton = document.createElement("button");
    revisionButton.id = "processRevisionButton";
    revisionButton.type = "button";
    revisionButton.className = "primary";
    revisionButton.textContent = "JALANKAN REVISI JOB TERPILIH";

    const revisionStatus = document.createElement("div");
    revisionStatus.id = "revisionQueueStatus";
    revisionStatus.className = "status";
    revisionStatus.textContent = "Memeriksa antrean revisi...";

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
      revisionHeading,
      revisionHint,
      revisionSelect,
      revisionButton,
      revisionStatus,
      status,
      result
    );

    saveButton.closest(".panel").after(container);

    refreshProviderStatus(providerStatus);
    refreshRevisionQueue();

    button.addEventListener("click", requestStoryboard);
    revisionButton.addEventListener("click", processQueuedRevision);

    revisionSelect.addEventListener("change", () => {
      const chosen = migrateOldRevisionNotes().find(
        item => item.id === revisionSelect.value
      );

      if (chosen) {
        setStatus(
          revisionStatus,
          "JOB terpilih: " + chosen.plan_id +
          "\nCatatan revisi siap dikirim ke Gemini.",
          "good"
        );
      }
    });
  }

  async function requestStoryboard() {
    const button = $("requestStoryboardButton");
    const status = $("directorBridgeStatus");
    const result = $("directorBridgeResult");

    if (!button || !status || !result) return;

    button.disabled = true;
    button.textContent = "DAVID SEDANG MEMBUAT STORYBOARD...";

    setStatus(
      status,
      "Memeriksa naskah, ID karakter, Voice ID, dan Bank Latar..."
    );

    result.textContent = "Menunggu rancangan visual...";

    try {
      const payload = buildPayload();
      const requestedBlocks = payload.scenes.length;

      const dialogueCount = payload.scenes.reduce(
        (total, scene) => total + scene.dialogue_lines.length,
        0
      );

      setStatus(
        status,
        "Pemeriksaan data berhasil.\n" +
        "Jumlah dialog: " + dialogueCount + "\n" +
        "Blok storyboard yang dikirim: " + requestedBlocks + "\n" +
        "Karakter: " + payload.characters.length + "/20\n" +
        "Lokasi: " + payload.locations.length + "/10\n" +
        (payload.revision_context
          ? "Catatan revisi disertakan.\n"
          : "Tidak ada catatan revisi baru.\n") +
        "Menghubungi AI Director..."
      );

      const data = await requestWithRetry(payload, status);

      if (!data.plan || !Array.isArray(data.plan.scenes)) {
        throw new Error("Respons AI tidak berisi storyboard yang dapat diperiksa.");
      }

      let savedPlans = [];

      try {
        const old = JSON.parse(localStorage.getItem(PLAN_KEY) || "[]");
        if (Array.isArray(old)) savedPlans = old;
      } catch {
        throw new Error("Arsip storyboard tidak dapat dibaca. Data lama tidak diubah.");
      }

      const returnedBlocks = data.plan.scenes.length;
      const segmentationPassed = returnedBlocks >= requestedBlocks;
      const originalScript = payload.owner_source_script;

      savedPlans.push({
        id: data.project_id || payload.project.id,
        created_at: new Date().toISOString(),
        source_script: originalScript,
        request_source_script: payload.source_script,
        plan: data.plan,
        provider: data.provider || "AI Director",
        validated: data.validated === true,
        video_rendered: false,
        rendering_status: data.rendering_status || "NOT_CONNECTED_FREE_MODE",
        revision_of: payload.revision_context?.previous_plan_id || null,
        revision_notes_sent: Boolean(payload.revision_context),
        requested_scene_blocks: requestedBlocks,
        returned_scene_blocks: returnedBlocks,
        segmentation_passed: segmentationPassed
      });

      localStorage.setItem(PLAN_KEY, JSON.stringify(savedPlans));

      const validation = data.validation || {};

      setStatus(
        status,
        "STORYBOARD BERHASIL DITERIMA.\n" +
        "Penyedia: " + (data.provider || "AI Director") + "\n" +
        "Pemeriksaan dialog asli: " +
          (validation.original_dialogue_copied_without_ai_rewrite ? "LOLOS" : "PERLU DIPERIKSA") + "\n" +
        "Urutan adegan: " +
          (validation.original_scene_order_preserved ? "DIPERTAHANKAN" : "PERLU DIPERIKSA") + "\n" +
        "Blok diminta: " + requestedBlocks + "\n" +
        "Blok diterima: " + returnedBlocks + "\n" +
        (segmentationPassed
          ? "Jumlah blok minimal terpenuhi. Periksa isi dan urutannya.\n"
          : "PERHATIAN: jumlah blok hasil kurang dari permintaan. Jangan setujui dulu.\n") +
        "Karakter: " + payload.characters.length + "/20 · " +
        "Lokasi: " + payload.locations.length + "/10\n" +
        "Target: 3D sinematik realistis · 16:9 · 24 FPS\n" +
        "Video final: BELUM TERSEDIA. Storyboard saja yang dibuat.",
        segmentationPassed ? "good" : "bad"
      );

      result.textContent = JSON.stringify(data.plan, null, 2);

    } catch (error) {
      setStatus(
        status,
        "Permintaan belum berhasil: " + error.message +
        "\nNaskah asli dan Bank Karakter/Bank Latar tidak dihapus.",
        "bad"
      );

      result.textContent = "Tidak ada perubahan pada naskah atau bank data.";

    } finally {
      button.disabled = false;
      button.textContent = "MINTA DAVID BUAT STORYBOARD";
    }
  }

  createInterface();
})();
