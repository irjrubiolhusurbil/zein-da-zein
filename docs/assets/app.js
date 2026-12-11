/* Zein da Zein? Zubietan — lógica del juego */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  if (!DATA) {
    document.body.innerHTML = "<p style='padding:40px;font-family:sans-serif'>Jolasaren datuak ez dira aurkitu. Exekutatu <code>python build.py</code>.</p>";
    return;
  }

  const SESSION_KEY = "zdz_session_v1";
  const LEGACY_LOCAL_KEY = "zdz_state_v1";
  const DEADLINE = new Date(DATA.deadline);
  const TOTAL = DATA.cards.length;
  const CONFIG = window.SUPABASE_CONFIG || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const participantsByNumber = new Map(DATA.participants.map((p) => [p.number, p]));
  const cardsByNumber = new Map(DATA.cards.map((c) => [c.number, c]));

  const LEGACY_STATE = takeLegacyLocalState();
  let state = loadState();
  let legacyPending = false;
  if (LEGACY_STATE) {
    const sameAccount =
      !state.email ||
      !LEGACY_STATE.email ||
      String(state.email).toLowerCase() === String(LEGACY_STATE.email).toLowerCase();
    if (sameAccount) {
      if (!state.name && LEGACY_STATE.name) state.name = String(LEGACY_STATE.name);
      if (!state.email && LEGACY_STATE.email) state.email = String(LEGACY_STATE.email);
      if (!state.consent && LEGACY_STATE.consent) state.consent = true;
      if (LEGACY_STATE.clientId) state.clientId = String(LEGACY_STATE.clientId);
      if (LEGACY_STATE.answers && typeof LEGACY_STATE.answers === "object") {
        state.answers = LEGACY_STATE.answers;
        legacyPending = true;
      }
      if (LEGACY_STATE.peopleClues && typeof LEGACY_STATE.peopleClues === "object") {
        state.peopleClues = LEGACY_STATE.peopleClues;
        legacyPending = true;
      }
      if (LEGACY_STATE.current) {
        state.current = Math.min(Math.max(Number(LEGACY_STATE.current) || 1, 1), TOTAL);
      }
      saveSession();
    }
  }
  let cloudLoadFailed = false;
  let cloudSyncing = false;
  let reviewFilter = "all";
  let comboActive = -1;
  let comboItems = [];
  let boardFilters = {};
  let boardView = "grid";
  let boardSort = { key: "number", dir: "asc" };
  let filterBarReady = false;
  let matchCardNumber = null;
  let matchCompatibleOnly = true;
  let matchHideAssignedCards = true;
  let matchHideAssignedFaces = true;
  let chartIncludeUnassigned = false;
  let matchPeopleSearch = "";
  let peopleContextCard = null;
  let personDialogNumber = null;
  let cluesPersonNumber = null;
  let compareCardNumber = state.current || 1;
  let compareSearch = "";
  let compareOnlyWithClues = false;
  let compareSort = "match";
  let cloudSaveTimer = null;

  function defaultState() {
    return {
      name: "",
      email: "",
      consent: false,
      answers: {},
      peopleClues: {},
      current: 1,
      clientId: makeId(),
      submittedAt: null,
      createdAt: Date.now(),
    };
  }

  function makeId() {
    try {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) {}
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (parsed.name) base.name = String(parsed.name);
        if (parsed.email) base.email = String(parsed.email);
        if (parsed.consent) base.consent = true;
        if (parsed.clientId) base.clientId = String(parsed.clientId);
      }
    } catch (e) {}
    return base;
  }

  function saveSession() {
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          name: state.name,
          email: state.email,
          consent: state.consent,
          clientId: state.clientId,
        })
      );
    } catch (e) {}
  }

  function takeLegacyLocalState() {
    try {
      const raw = localStorage.getItem(LEGACY_LOCAL_KEY);
      if (!raw) return null;
      localStorage.removeItem(LEGACY_LOCAL_KEY);
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) {
      try {
        localStorage.removeItem(LEGACY_LOCAL_KEY);
      } catch (e2) {}
      return null;
    }
  }

  function save() {
    saveSession();
    queueCloudSave();
  }

  function setSyncStatus(status, message) {
    const text = message || {
      local: "Hodeira konektatu gabe",
      saving: "Hodeira gordetzen…",
      cloud: "Hodeian gordeta",
      loaded: "Hodeitik kargatuta",
      error: "Ezin izan da hodeian gorde",
    }[status] || "Hodeira konektatu gabe";
    const el = $("#saveStatusText");
    if (el) el.textContent = text;
    const box = $("#saveStatus");
    if (box) box.dataset.status = status;
    const boardEl = $("#boardSyncStatus");
    if (boardEl) {
      boardEl.textContent = text;
      boardEl.dataset.status = status;
    }
  }

  function queueCloudSave() {
    if (!isConfigured() || !state.email) {
      setSyncStatus("local");
      return;
    }
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(() => {
      saveProgressNow();
    }, 700);
  }

  function isValidClientId(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));
  }

  async function saveProgressNow() {
    if (!isConfigured() || !state.email) return false;
    if (!isValidClientId(state.clientId)) state.clientId = makeId();
    setSyncStatus("saving");
    const payload = {
      p_email: state.email,
      p_name: state.name || "",
      p_answers: state.answers,
      p_people_clues: state.peopleClues,
      p_current: state.current,
      p_client_id: state.clientId,
    };
    try {
      const res = await fetch(`${CONFIG.url.replace(/\/$/, "")}/rest/v1/rpc/save_progress`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CONFIG.anonKey,
          Authorization: `Bearer ${CONFIG.anonKey}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let detail = "";
        try {
          const j = await res.json();
          detail = j.message || j.error || "";
        } catch (e) {}
        throw new Error(detail || `Errorea ${res.status}`);
      }
      legacyPending = false;
      saveSession();
      setSyncStatus("cloud");
      return true;
    } catch (err) {
      console.warn("No se pudo guardar el progreso en la nube:", err);
      setSyncStatus("error");
      return false;
    }
  }

  async function loadProgress(email) {
    if (!isConfigured() || !email) return null;
    cloudLoadFailed = false;
    try {
      const res = await fetch(`${CONFIG.url.replace(/\/$/, "")}/rest/v1/rpc/load_progress`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CONFIG.anonKey,
          Authorization: `Bearer ${CONFIG.anonKey}`,
        },
        body: JSON.stringify({ p_email: email }),
      });
      if (!res.ok) {
        cloudLoadFailed = true;
        return null;
      }
      const data = await res.json();
      return data && typeof data === "object" ? data : null;
    } catch (err) {
      cloudLoadFailed = true;
      console.warn("No se pudo cargar el progreso de la nube:", err);
      return null;
    }
  }

  function mergeLegacyIntoCloud(data) {
    const cloudAnswers = data.answers && typeof data.answers === "object" ? data.answers : {};
    const cloudClues = data.peopleClues && typeof data.peopleClues === "object" ? data.peopleClues : {};
    const mergedAnswers = { ...state.answers, ...cloudAnswers };
    const mergedClues = { ...state.peopleClues };
    Object.keys(cloudClues).forEach((number) => {
      const incoming = cloudClues[number] && typeof cloudClues[number] === "object" ? cloudClues[number] : {};
      mergedClues[number] = { ...(mergedClues[number] || {}), ...incoming };
    });
    return {
      ...data,
      answers: mergedAnswers,
      peopleClues: mergedClues,
    };
  }

  function applyCloudProgress(data, includeLegacy = false) {
    if (!data) return false;
    const source = includeLegacy && legacyPending ? mergeLegacyIntoCloud(data) : data;
    if (source.name) state.name = String(source.name).trim();
    if (source.answers && typeof source.answers === "object") state.answers = source.answers;
    if (source.peopleClues && typeof source.peopleClues === "object") state.peopleClues = source.peopleClues;
    if (source.current) state.current = Math.min(Math.max(Number(source.current) || 1, 1), TOTAL);
    if (source.clientId) state.clientId = source.clientId;
    saveSession();
    setSyncStatus("loaded");
    return true;
  }

  async function syncFromCloud() {
    if (!state.email || !isConfigured()) return false;
    cloudSyncing = true;
    try {
      const data = await loadProgress(state.email);
      if (cloudLoadFailed) {
        setSyncStatus("error", "Ezin izan da hodeiko datuak kargatu");
        return false;
      }
      if (!data) {
        if (legacyPending) {
          return await saveProgressNow();
        }
        return false;
      }
      const hadLegacy = legacyPending;
      const hasCloudProgress =
        (data.answers && Object.keys(data.answers).length > 0) ||
        (data.peopleClues && Object.keys(data.peopleClues).length > 0);
      applyCloudProgress(data, hadLegacy);
      if (hadLegacy) {
        const saved = await saveProgressNow();
        if (!saved) return true;
      }
      if (hasCloudProgress || hadLegacy) {
        toast("Aurrerapena hodeitik kargatu da");
        return true;
      }
      return false;
    } finally {
      cloudSyncing = false;
    }
  }

  function answeredCount() {
    return Object.keys(state.answers).filter((n) => participantsByNumber.has(Number(state.answers[n]))).length;
  }

  function isAnsweredCard(card) {
    return Boolean(state.answers[card.number] && participantsByNumber.has(Number(state.answers[card.number])));
  }

  function isClosed() {
    return Date.now() > DEADLINE.getTime();
  }

  function isConfigured() {
    return Boolean(
      CONFIG.url &&
        CONFIG.anonKey &&
        !CONFIG.url.includes("TU-PROYECTO") &&
        !CONFIG.anonKey.includes("TU-ANON-KEY")
    );
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function participantLabel(p) {
    return `${p.number} · ${p.name}`;
  }

  function selectedParticipant() {
    const n = state.answers[state.current];
    return n ? participantsByNumber.get(Number(n)) : null;
  }

  function uniqueValues(list) {
    return Array.from(new Set(list.map((v) => String(v || "").trim()).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "es")
    );
  }

  const CLUE_DIMS = [
    { key: "school", label: "Ikastetxea", get: (c) => c.schoolBase, long: true },
    { key: "town", label: "Herria", get: (c) => c.schoolTown || "Herri gabea", long: true },
    { key: "adult", label: "Adinez nagusia", get: (c) => c.adult },
    { key: "shoe", label: "Oinetakoa", get: (c) => c.shoe },
    { key: "neska", label: "Neska", get: (c) => (c.shoeNote ? "Bai" : "Ez") },
    { key: "eyes", label: "Begiak", get: (c) => c.eyes },
    { key: "hobby", label: "Zaletasuna", get: (c) => c.hobby, long: true },
    { key: "building", label: "Eraikina", get: (c) => c.building },
  ];

  const FILTER_DIMS = [
    ...CLUE_DIMS,
    {
      key: "uppercase",
      label: "Maiuskulak",
      get: (c) => (hasUppercaseClues(c) ? "Bai" : "Ez"),
      fixed: ["Bai", "Ez"],
    },
    {
      key: "status",
      label: "Egoera",
      get: (c) => (state.answers[c.number] ? "respondida" : "sin responder"),
      fixed: ["respondida", "sin responder"],
    },
  ];

  function isAllCaps(value) {
    const letters = String(value || "").replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
    return letters.length > 0 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  }

  function hasUppercaseClues(card) {
    return isAllCaps(card.schoolRaw) || isAllCaps(card.hobby);
  }

  const schoolRawByBase = new Map();
  DATA.cards.forEach((card) => {
    const base = card.schoolBase;
    const raw = card.schoolRaw || card.schoolBase;
    const current = schoolRawByBase.get(base);
    if (!current || (isAllCaps(raw) && !isAllCaps(current))) schoolRawByBase.set(base, raw);
  });

  function schoolLabel(value) {
    return schoolRawByBase.get(value) || value;
  }

  function cardSchoolText(card, withTown) {
    const label = schoolLabel(card.schoolBase);
    return withTown && card.schoolTown ? `${label} (${card.schoolTown})` : label;
  }

  function dimOptions(dim) {
    if (dim.fixed) return dim.fixed;
    return uniqueValues(DATA.cards.map(dim.get));
  }

  function normalizeClueValue(key, value) {
    const v = String(value || "").trim();
    if (key === "town" && v === "Sin pueblo") return "Herri gabea";
    if (key === "neska") {
      if (v === "Sí" || v === "Si") return "Bai";
      if (v === "No") return "Ez";
    }
    return v;
  }

  function cluesFromCard(card) {
    return {
      school: card.schoolBase,
      town: card.schoolTown || "Herri gabea",
      adult: card.adult,
      shoe: card.shoe,
      neska: card.shoeNote ? "Bai" : "Ez",
      eyes: card.eyes,
      hobby: card.hobby,
      building: card.building,
    };
  }

  function cardsForPerson(number) {
    return DATA.cards
      .filter((c) => Number(state.answers[c.number]) === Number(number))
      .sort((a, b) => a.number - b.number);
  }

  function personClues(number) {
    const manual = state.peopleClues[number];
    const hasManual =
      manual && Object.keys(manual).some((key) => String(manual[key] || "").trim() !== "");
    const cards = cardsForPerson(number);
    if (hasManual) {
      const values = {};
      CLUE_DIMS.forEach((dim) => {
        values[dim.key] = normalizeClueValue(dim.key, manual[dim.key]);
      });
      return { values, source: "manual", cards };
    }
    if (cards.length) {
      return { values: cluesFromCard(cards[0]), source: "card", cards };
    }
    return { values: {}, source: "none", cards: [] };
  }

  function comparePersonCard(personNumber, card) {
    const info = personClues(personNumber);
    const target = cluesFromCard(card);
    const cells = {};
    let matches = 0;
    let misses = 0;
    let empty = 0;
    CLUE_DIMS.forEach((dim) => {
      const personValue = String(info.values[dim.key] || "").trim();
      const cardValue = String(target[dim.key] || "").trim();
      if (!personValue) {
        cells[dim.key] = "empty";
        empty += 1;
      } else if (normalize(personValue) === normalize(cardValue)) {
        cells[dim.key] = "match";
        matches += 1;
      } else {
        cells[dim.key] = "miss";
        misses += 1;
      }
    });
    return { ...info, cells, matches, misses, empty, known: matches + misses, total: CLUE_DIMS.length };
  }

  function clueSourceLabel(info) {
    if (info.source === "manual") return "Eskuz gordetako pistak";
    if (info.source === "card") {
      const extra = info.cards.length > 1 ? ` (+${info.cards.length - 1})` : "";
      return `${info.cards[0].number}. fitxaren pistak${extra}`;
    }
    return "Ez dago gordetako pistarik";
  }

  function toast(message, type) {
    const el = $("#toast");
    el.textContent = message;
    el.className = "toast show" + (type === "error" ? " error" : "");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.className = "toast";
    }, 2800);
  }

  /* ------------------------------ navegación ------------------------------ */
  function showScreen(name) {
    $$(".screen").forEach((s) => (s.hidden = true));
    const target = $("#screen-" + name);
    if (target) target.hidden = false;
    $("#cardsDrawer").hidden = true;
    document.body.classList.remove("no-scroll");
    updateChrome(name);
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    if (name === "game") renderGame();
    if (name === "review") renderReview();
    if (name === "done") renderDone();
    if (name === "board") renderBoard();
    if (name === "people") renderPeople();
    if (name === "compare") renderCompare();
  }

  function updateChrome(name) {
    const inGame = name === "game" || name === "review";
    $("#btnCards").hidden = !inGame;
    $("#btnReview").hidden = !inGame;
    $("#miniProgress").hidden = !inGame;
    if (inGame) updateProgress();
  }

  function updateProgress() {
    const count = answeredCount();
    const pct = Math.round((count / TOTAL) * 100);
    $("#progressCount").textContent = `${count}/${TOTAL}`;
    $("#progressFill").style.width = pct + "%";
    const bar = $("#progressBar");
    if (bar) bar.setAttribute("aria-valuenow", String(count));
    $("#miniProgressFill").style.width = pct + "%";
    $("#miniProgressText").textContent = `${count}/${TOTAL}`;
  }

  /* ------------------------------ inicio ------------------------------ */
  function renderHome() {
    const count = answeredCount();
    const hasProfile = Boolean(state.name && state.email);
    const label = count > 0 && hasProfile ? `Jarraitu jolasten (${count}/${TOTAL})` : "Hasi jolasten";
    $("#btnStartLabel").textContent = label;
    $("#btnStart2").textContent = count > 0 ? "Jarraitu jolasten" : "Jolastu orain";
    const note = $("#deadlineNote");
    if (isClosed()) {
      note.textContent = "Parte-hartze epea amaitu da";
    } else {
      const days = Math.ceil((DEADLINE.getTime() - Date.now()) / 86400000);
      if (days <= 1) note.textContent = "Azken eguna! Epea gaur 23:59an ixten da";
      else if (days <= 3) note.textContent = `${days} egun geratzen dira erantzunak bidaltzeko`;
      else note.textContent = `Epea abenduaren 17ra arte · ${days} egun geratzen dira`;
    }
  }

  function startGame() {
    if (!state.name || !state.email) {
      openPlayerDialog(false);
      return;
    }
    if (cloudSyncing) {
      toast("Hodeiko datuak kargatzen…");
      return;
    }
    showScreen("game");
  }

  /* ------------------------------ juego ------------------------------ */
  function renderGame() {
    const card = cardsByNumber.get(state.current);
    if (!card) return;

    $("#gameCardNumber").textContent = card.number;
    $("#gameCharacter").textContent = card.character;
    $("#cardNumberBadge").textContent = pad(card.number);
    $("#cardCaptionNumber").textContent = pad(card.number);
    $("#cardCaptionCharacter").textContent = card.character;
    const img = $("#cardImage");
    img.src = card.avatar;
    img.alt = `${card.number}. fitxaren karikatura, ${card.character}`;

    $("#clueList").innerHTML = cluesHtml(card);

    const p = selectedParticipant();
    const input = $("#participantSearch");
    input.value = p ? participantLabel(p) : "";
    $("#combo").classList.toggle("has-value", Boolean(p));
    $("#btnClearAnswer").hidden = !p;
    renderSelectedPerson(p);
    renderPersonCompare(p, card);
    const help = $("#answerHelp");
    if (p) {
      help.textContent = `Aukeratua: ${p.name}. Noiznahi alda dezakezu.`;
      help.classList.add("selected");
    } else {
      help.textContent = "Idatzi 73 parte-hartzaileen artean iragazteko.";
      help.classList.remove("selected");
    }

    $("#btnPrev").disabled = card.number <= 1;
    $("#btnNext").innerHTML =
      card.number >= TOTAL
        ? 'Berrikusi erantzunak <svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg>'
        : 'Hurrengoa <svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg>';

    updateProgress();
    renderGrid();
  }

  function renderSelectedPerson(p) {
    const box = $("#selectedPerson");
    if (!p) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const img = $("#selectedPersonPhoto");
    img.src = p.photo;
    img.alt = `Argazkia: ${p.name}`;
    $("#selectedPersonName").textContent = p.name;
    $("#selectedPersonNumber").textContent = `Zk. ${p.number}`;
  }

  function renderPersonCompare(p, card) {
    const box = $("#personCompare");
    if (!p) {
      box.hidden = true;
      return;
    }
    const info = personClues(p.number);
    box.hidden = false;
    if (info.source === "none") {
      box.className = "person-compare empty";
      box.innerHTML = `
        <div class="person-compare-head">
          <strong>Oraindik pistarik gabe</strong>
          <span>Izen honek ez du oraindik gordetako pistarik.</span>
        </div>
        <button class="link-btn" type="button" data-add-clues="${p.number}">
          <svg class="icon" aria-hidden="true"><use href="#i-filter"></use></svg> Gehitu bere pistak alderatzeko
        </button>`;
      return;
    }
    const cmp = comparePersonCard(p.number, card);
    const pct = Math.round((cmp.matches / cmp.total) * 100);
    box.className = "person-compare";
    box.innerHTML = `
      <div class="person-compare-head">
        <strong>${cmp.matches}/${cmp.total} bat-etortze</strong>
        <span>${escapeHtml(clueSourceLabel(info))}</span>
      </div>
      <div class="person-compare-bar"><span style="width:${pct}%"></span></div>
      <div class="person-compare-foot">
        <span>${cmp.misses} hutsegite · ${cmp.empty} daturik gabe</span>
        <button class="link-btn" type="button" data-open-compare="${p.number}">Ikusi alderaketa</button>
      </div>`;
  }

  function cluesHtml(card) {
    const eye = card.eyes ? card.eyes.charAt(0) + card.eyes.slice(1).toLowerCase() : "—";
    const shoeBadge = card.shoeNote ? `<span class="clue-badge">${escapeHtml(card.shoeNote)}</span>` : "";
    return `
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-school"></use></svg></span>
        <div>
          <span class="clue-label">Ikastetxea 8 urterekin</span>
          <span class="clue-value">${escapeHtml(cardSchoolText(card, true))}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-cake"></use></svg></span>
        <div>
          <span class="clue-label">Adinez nagusia 25. urteurrenean</span>
          <span class="clue-value">${escapeHtml(card.adult)}</span>
          <span class="clue-sub">Adinez nagusia zen ikastetxeak 25 urte bete zituenean?</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-shoe"></use></svg></span>
        <div>
          <span class="clue-label">Oinetako zenbakia</span>
          <span class="clue-value">${escapeHtml(card.shoe)}${shoeBadge}</span>
          ${card.shoeNote ? '<span class="clue-sub">&lt;40 neurria: neska</span>' : ""}
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-eye"></use></svg></span>
        <div>
          <span class="clue-label">Begien kolorea</span>
          <span class="clue-value">${escapeHtml(eye)}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-star"></use></svg></span>
        <div>
          <span class="clue-label">Zaletasun edo abilezia sekretua</span>
          <span class="clue-value">${escapeHtml(card.hobby)}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-building"></use></svg></span>
        <div>
          <span class="clue-label">Ordu gehiago pasatzen zituen eraikina</span>
          <span class="clue-value">${escapeHtml(card.building)}</span>
          <span class="clue-sub">A, B, C, D edo E · ikastetxeko eraikinak</span>
        </div>
      </li>`;
  }

  function goToCard(number) {
    const n = Math.min(Math.max(Number(number), 1), TOTAL);
    state.current = n;
    save();
    showScreen("game");
    closeDrawer();
  }

  function nextCard() {
    if (state.current >= TOTAL) {
      showScreen("review");
      return;
    }
    state.current += 1;
    save();
    renderGame();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function prevCard() {
    if (state.current <= 1) return;
    state.current -= 1;
    save();
    renderGame();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function jumpUnanswered() {
    for (let i = 1; i <= TOTAL; i++) {
      const n = ((state.current - 1 + i) % TOTAL) + 1;
      if (!state.answers[n]) {
        goToCard(n);
        toast(`${n}. fitxa · erantzun gabe`);
        return;
      }
    }
    toast("Dagoeneko fitxa guztiak erantzun dituzu!");
    showScreen("review");
  }

  /* ------------------------------ respuestas ------------------------------ */
  function setAnswer(cardNumber, personNumber) {
    const movedFrom = [];
    Object.keys(state.answers).forEach((card) => {
      if (Number(state.answers[card]) === Number(personNumber) && Number(card) !== Number(cardNumber)) {
        movedFrom.push(Number(card));
        delete state.answers[card];
      }
    });
    state.answers[cardNumber] = Number(personNumber);
    return movedFrom;
  }

  function selectParticipant(number) {
    const movedFrom = setAnswer(state.current, number);
    save();
    closeCombo();
    renderGame();
    const p = participantsByNumber.get(Number(number));
    if (movedFrom.length) {
      toast(`${p ? p.name : number} fitxatik mugitu da: ${movedFrom.join(", ")}`, "error");
    } else {
      toast(`${state.current}. fitxa → ${p ? p.name : number}`);
    }
  }

  function clearAnswer() {
    delete state.answers[state.current];
    save();
    closeCombo();
    renderGame();
    toast("Respuesta borrada");
  }

  /* ------------------------------ combobox ------------------------------ */
  function openCombo(filter) {
    const q = normalize(filter || "");
    comboItems = DATA.participants.filter((p) => {
      if (!q) return true;
      return normalize(p.name).includes(q) || String(p.number).includes(q);
    });
    const list = $("#participantList");
    if (!comboItems.length) {
      list.innerHTML = '<div class="combo-empty">Ez dago izen horrekin bat datorren parte-hartzailerik.</div>';
    } else {
      list.innerHTML = comboItems
        .map(
          (p, i) => `
          <button type="button" role="option" data-number="${p.number}" data-index="${i}"
            aria-selected="${Number(state.answers[state.current]) === p.number}">
            <span class="combo-num">${pad(p.number)}</span>
            <span class="combo-name">${escapeHtml(p.name)}</span>
          </button>`
        )
        .join("");
    }
    list.hidden = false;
    $("#participantSearch").setAttribute("aria-expanded", "true");
    comboActive = comboItems.length ? 0 : -1;
    highlightCombo();
  }

  function closeCombo() {
    $("#participantList").hidden = true;
    $("#participantSearch").setAttribute("aria-expanded", "false");
    comboActive = -1;
  }

  function highlightCombo() {
    const buttons = $$("#participantList button");
    buttons.forEach((b, i) => b.classList.toggle("active", i === comboActive));
    const active = buttons[comboActive];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  function comboKeydown(e) {
    const listOpen = !$("#participantList").hidden;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!listOpen) openCombo($("#participantSearch").value);
      else {
        comboActive = Math.min(comboActive + 1, comboItems.length - 1);
        highlightCombo();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!listOpen) openCombo($("#participantSearch").value);
      else {
        comboActive = Math.max(comboActive - 1, 0);
        highlightCombo();
      }
    } else if (e.key === "Enter") {
      if (listOpen && comboItems[comboActive]) {
        e.preventDefault();
        selectParticipant(comboItems[comboActive].number);
      }
    } else if (e.key === "Escape") {
      closeCombo();
      restoreComboValue();
    }
  }

  function restoreComboValue() {
    const p = selectedParticipant();
    $("#participantSearch").value = p ? participantLabel(p) : "";
  }

  /* ------------------------------ mapa de fichas ------------------------------ */
  function renderGrid() {
    const grid = $("#cardsGrid");
    if (!grid) return;
    grid.innerHTML = DATA.cards
      .map((c) => {
        const done = Boolean(state.answers[c.number]);
        const current = c.number === state.current;
        return `
          <button type="button" class="drawer-card${done ? " done" : ""}${current ? " current" : ""}"
            data-card="${c.number}" aria-label="${c.number}. fitxara joan${done ? ", erantzunda" : ""}">
            <span class="n">${pad(c.number)}</span>
            <img src="${c.avatar}" alt="" loading="lazy">
          </button>`;
      })
      .join("");
  }

  function openDrawer() {
    renderGrid();
    $("#cardsDrawer").hidden = false;
    document.body.classList.add("no-scroll");
    const current = $("#cardsGrid .current");
    if (current) current.scrollIntoView({ block: "center" });
  }

  function closeDrawer() {
    $("#cardsDrawer").hidden = true;
    document.body.classList.remove("no-scroll");
  }

  /* ------------------------------ revisión ------------------------------ */
  function renderReview() {
    const count = answeredCount();
    const missing = TOTAL - count;
    $("#reviewInitial").textContent = (state.name || "?").trim().charAt(0).toUpperCase();
    $("#reviewName").textContent = state.name || "Zure izena";
    $("#reviewEmail").textContent = state.email || "tu@email.com";
    $("#reviewAnswered").textContent = count;
    $("#reviewMissing").textContent = missing;
    $("#reviewCountLabel").textContent = `(${TOTAL})`;

    const note = $("#reviewNote");
    if (state.submittedAt) {
      note.textContent = `Bidalita: ${formatDate(state.submittedAt)}. Zuzendu eta berriro bidali dezakezu.`;
    } else if (count === TOTAL) {
      note.textContent = "73 fitxak erantzunda dituzu! Berrikusi eta bidali.";
    } else if (count === 0) {
      note.textContent = "Oraindik ez duzu fitxarik erantzun.";
    } else {
      note.textContent = `${missing} fitxa geratzen zaizkizu erantzuteko. Berdin bidal ditzakezu edo jolasten jarraitu.`;
    }

    const submitBtn = $("#btnSubmit");
    submitBtn.disabled = isClosed() || count === 0;
    if (isClosed()) {
      submitBtn.textContent = "Epea itxita";
    } else {
      submitBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-send"></use></svg> Bidali erantzunak';
    }

    renderReviewGrid();
  }

  function renderReviewGrid() {
    const grid = $("#reviewGrid");
    const items = DATA.cards.filter((c) => {
      const done = Boolean(state.answers[c.number]);
      if (reviewFilter === "missing") return !done;
      if (reviewFilter === "done") return done;
      return true;
    });
    $("#reviewEmpty").hidden = items.length > 0;
    grid.innerHTML = items
      .map((c) => {
        const p = state.answers[c.number] ? participantsByNumber.get(Number(state.answers[c.number])) : null;
        return `
          <button type="button" class="review-item${p ? "" : " missing"}" data-card="${c.number}">
            <img src="${c.avatar}" alt="" loading="lazy">
            <span class="review-item-info">
              <span class="review-item-num">FICHA ${pad(c.number)}</span>
              <span class="review-item-name">${escapeHtml(p ? p.name : "Erantzun gabe")}</span>
              <span class="review-item-answer">${p ? "Aukeratua" : "Egiteke"}</span>
            </span>
          </button>`;
      })
      .join("");
  }

  function openSubmitDialog() {
    if (isClosed()) {
      toast("Epea amaitu da. Ezin dira erantzunak bidali.", "error");
      return;
    }
    if (!state.name || !state.email) {
      openPlayerDialog(false);
      return;
    }
    const count = answeredCount();
    const missing = [];
    for (let i = 1; i <= TOTAL; i++) if (!state.answers[i]) missing.push(i);
    $("#submitLead").textContent = `73 fitxatik ${count} erantzun dituzu.`;
    const box = $("#submitMissingBox");
    if (missing.length) {
      box.hidden = false;
      const preview = missing.slice(0, 10).map(pad).join(", ");
      $("#submitMissingText").textContent =
        `Fitxak: ${preview}${missing.length > 10 ? "…" : ""}. Horrela bidaliz gero, fitxa horiek erantzun gabe geratuko dira.`;
    } else {
      box.hidden = true;
    }
    $("#submitDialog").showModal();
  }

  async function submitAnswers() {
    if (isClosed()) {
      toast("Epea amaitu da.", "error");
      return;
    }
    const btn = $("#btnConfirmSubmit");
    btn.disabled = true;
    btn.textContent = "Enviando…";

    const payload = {
      p_client_id: state.clientId,
      p_name: state.name,
      p_email: state.email,
      p_answers: state.answers,
    };

    try {
      if (!isConfigured()) {
        throw new Error("Supabase ez dago oraindik konfiguratuta.");
      }
      const res = await fetch(`${CONFIG.url.replace(/\/$/, "")}/rest/v1/rpc/submit_game`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: CONFIG.anonKey,
          Authorization: `Bearer ${CONFIG.anonKey}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let detail = "";
        try {
          const j = await res.json();
          detail = j.message || j.error || "";
        } catch (e) {}
        throw new Error(detail || `Errorea ${res.status}`);
      }
      state.submittedAt = new Date().toISOString();
      save();
      $("#submitDialog").close();
      showScreen("done");
      toast("Erantzunak behar bezala bidali dira.");
    } catch (err) {
      console.error(err);
      toast("Ezin izan da bidali: " + err.message, "error");
      $("#submitDialog").close();
      // En local o si falla la red, ofrecemos una copia para no perder el trabajo.
      if (!isConfigured()) {
        downloadBackup();
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Bai, bidali";
    }
  }

  function renderDone() {
    const count = answeredCount();
    $("#doneAnswered").textContent = count;
    $("#doneDate").textContent = state.submittedAt ? formatDateShort(state.submittedAt) : formatDateShort(new Date());
    $("#doneLead").textContent = isConfigured()
      ? "Zure erantzunak antolakuntzara iritsi dira. Orain abenduaren 18aren zain."
      : "Zure erantzunak gailu honetan gordeta daude. Antolakuntzak berrikusiko ditu bidalketa konfiguratuta dagoenean.";
  }

  function formatDate(value) {
    const d = new Date(value);
    return d.toLocaleDateString("eu-ES", { day: "numeric", month: "long", year: "numeric" });
  }

  function formatDateShort(value) {
    const d = new Date(value);
    return d.toLocaleDateString("eu-ES", { day: "numeric", month: "short" });
  }

  /* ------------------------------ jugador ------------------------------ */
  let editPlayerMode = false;

  function openPlayerDialog(edit) {
    editPlayerMode = Boolean(edit);
    $("#playerDialogTitle").textContent = edit ? "Zure datuak" : "Nola duzu izena?";
    $("#playerName").value = state.name || "";
    $("#playerEmail").value = state.email || "";
    $("#playerConsent").checked = Boolean(state.consent);
    $("#btnPlayerSave").innerHTML = edit
      ? 'Gorde aldaketak <svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg>'
      : 'Gorde eta hasi <svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg>';
    ["nameError", "emailError", "consentError"].forEach((id) => ($("#" + id).hidden = true));
    $("#playerName").classList.remove("invalid");
    $("#playerEmail").classList.remove("invalid");
    $("#playerDialog").showModal();
    setTimeout(() => $("#playerName").focus(), 50);
  }

  async function savePlayer(e) {
    e.preventDefault();
    const name = $("#playerName").value.trim();
    const email = $("#playerEmail").value.trim();
    const consent = $("#playerConsent").checked;
    let ok = true;
    $("#nameError").hidden = true;
    $("#emailError").hidden = true;
    $("#consentError").hidden = true;
    $("#playerName").classList.remove("invalid");
    $("#playerEmail").classList.remove("invalid");

    if (name.length < 2) {
      $("#nameError").hidden = false;
      $("#playerName").classList.add("invalid");
      ok = false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      $("#emailError").hidden = false;
      $("#playerEmail").classList.add("invalid");
      ok = false;
    }
    if (!consent) {
      $("#consentError").hidden = false;
      ok = false;
    }
    if (!ok) return;

    const previousEmail = state.email;
    const emailChanged =
      Boolean(previousEmail) && previousEmail.toLowerCase() !== email.toLowerCase();
    if (emailChanged) {
      state.answers = {};
      state.peopleClues = {};
      state.current = 1;
      legacyPending = false;
    }
    state.name = name;
    state.email = email;
    state.consent = consent;
    saveSession();

    const button = $("#btnPlayerSave");
    const originalButton = button.innerHTML;
    const status = $("#playerStatus");
    let loaded = false;

    if (isConfigured()) {
      button.disabled = true;
      button.textContent = "Kargatzen…";
      status.hidden = false;
      status.classList.remove("ok");
      status.textContent = "Email honekin gordetako erantzunak bilatzen…";

      const cloud = await loadProgress(email);
      if (cloudLoadFailed) {
        button.disabled = false;
        button.innerHTML = originalButton;
        status.classList.remove("ok");
        status.textContent = "Ezin izan da hodeiko datuak kargatu. Egiaztatu konexioa eta saiatu berriro.";
        toast("Ezin izan da hodeiko datuak kargatu", "error");
        return;
      }
      if (cloud) {
        if (!emailChanged && name) cloud.name = name;
        applyCloudProgress(cloud, legacyPending);
        loaded = true;
        status.textContent = "Aurrerapena hodeitik kargatu da. Utzi zenuen tokian jarrai dezakezu.";
        status.classList.add("ok");
      } else {
        status.textContent = "Ez dago erantzunik gordeta email honekin; hutsetik hasiko zara.";
      }

      button.disabled = false;
      button.innerHTML = originalButton;
    }

    if (isConfigured() && (!loaded || legacyPending || editPlayerMode)) {
      const saved = await saveProgressNow();
      if (!saved) toast("Ezin izan da hodeian gorde", "error");
    }
    $("#playerDialog").close();
    if (editPlayerMode) {
      renderReview();
      if (!loaded) toast("Datuak gorde dira");
    } else {
      showScreen("game");
    }
    if (loaded) toast("Aurrerapena kargatu da");
  }

  /* ------------------------------ copia de seguridad ------------------------------ */
  function downloadBackup() {
    const payload = {
      app: "zein-da-zein",
      version: 1,
      exportedAt: new Date().toISOString(),
      name: state.name,
      email: state.email,
      clientId: state.clientId,
      answers: state.answers,
      peopleClues: state.peopleClues,
      current: state.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `zein-da-zein-erantzunak-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Kopia deskargatu da");
  }

  function restoreBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data.answers !== "object") throw new Error("Fitxategia ez da baliozkoa");
        state.answers = data.answers;
        if (data.peopleClues && typeof data.peopleClues === "object") state.peopleClues = data.peopleClues;
        if (data.name) state.name = data.name;
        if (data.email) state.email = data.email;
        if (data.clientId) state.clientId = data.clientId;
        if (data.current) state.current = Math.min(Math.max(Number(data.current), 1), TOTAL);
        save();
        renderReview();
        toast("Kopia behar bezala kargatu da");
      } catch (e) {
        toast("Ezin izan da fitxategia irakurri.", "error");
      }
    };
    reader.readAsText(file);
  }

  /* ------------------------------ tablero ------------------------------ */
  let peopleSearch = "";
  let uppercaseNamesOnly = false;

  function openPeople(contextCard) {
    peopleContextCard = contextCard ? Number(contextCard) : null;
    showScreen("people");
  }

  function filterOptionLabel(dim, value) {
    if (dim.key === "status") return value === "respondida" ? "Erantzunda" : "Erantzun gabe";
    if (dim.key === "school") return schoolLabel(value);
    if (dim.key === "adult") return value === "BAI" ? "Bai" : value === "EZ" ? "Ez" : value;
    if (dim.key === "eyes") return value ? value.charAt(0) + value.slice(1).toLowerCase() : "";
    if (dim.key === "town" && value === "Sin pueblo") return "Herri gabea";
    if (dim.key === "neska" && value === "Sí") return "Bai";
    if (dim.key === "neska" && value === "No") return "Ez";
    return value;
  }

  function renderFilterBar() {
    if (filterBarReady) return;
    $("#filterBar").innerHTML = FILTER_DIMS.map((dim) => {
      const opts = dimOptions(dim);
      const searchable = dim.long || opts.length > 9;
      return `
        <details class="filter" data-dim="${dim.key}">
          <summary>
            <span>${dim.label}</span>
            <b class="filter-count" data-count="${dim.key}" hidden></b>
            <svg class="icon" aria-hidden="true"><use href="#i-chevron"></use></svg>
          </summary>
          <div class="filter-menu">
            ${searchable ? `<input class="filter-search" type="search" placeholder="Bilatu ${dim.label.toLowerCase()}…" data-search="${dim.key}">` : ""}
            <div class="filter-options">
              ${opts.map((value) => `
                <label class="filter-option" data-text="${escapeHtml(normalize(filterOptionLabel(dim, value)))}">
                  <input type="checkbox" data-filter-dim="${dim.key}" value="${escapeHtml(value)}">
                  <span>${escapeHtml(filterOptionLabel(dim, value))}</span>
                </label>`).join("")}
            </div>
            <button class="filter-clear" type="button" data-clear-dim="${dim.key}">Kendu hautaketa</button>
          </div>
        </details>`;
    }).join("");
    filterBarReady = true;
  }

  function hasActiveFilters() {
    return Object.values(boardFilters).some((set) => set && set.size);
  }

  function activeFilterCount() {
    return Object.values(boardFilters).reduce((sum, set) => sum + (set ? set.size : 0), 0);
  }

  function filteredCards() {
    return DATA.cards.filter((card) =>
      FILTER_DIMS.every((dim) => {
        const set = boardFilters[dim.key];
        if (!set || !set.size) return true;
        return set.has(dim.get(card));
      })
    );
  }

  function setFilter(dim, value, checked) {
    if (!boardFilters[dim]) boardFilters[dim] = new Set();
    if (checked) boardFilters[dim].add(value);
    else boardFilters[dim].delete(value);
    if (!boardFilters[dim].size) delete boardFilters[dim];
    renderBoardResults();
  }

  function clearBoardFilters() {
    boardFilters = {};
    renderBoardResults();
  }

  function renderBoard() {
    renderFilterBar();
    $$("#filterBar details").forEach((d) => (d.open = false));
    $("#btnViewGrid").classList.toggle("active", boardView === "grid");
    $("#btnViewTable").classList.toggle("active", boardView === "table");
    $("#btnViewMatch").classList.toggle("active", boardView === "match");
    $("#btnViewCharts").classList.toggle("active", boardView === "charts");
    renderBoardResults();
  }

  function renderBoardResults() {
    const cards = filteredCards();
    const chartsView = boardView === "charts";
    $("#boardCount").textContent = cards.length;
    $("#boardEmpty").hidden = cards.length > 0 || chartsView;
    $("#boardGrid").hidden = boardView !== "grid" || cards.length === 0;
    $("#boardTableWrap").hidden = boardView !== "table" || cards.length === 0;
    $("#matchBoard").hidden = boardView !== "match" || cards.length === 0;
    $("#chartsBoard").hidden = !chartsView;

    if (boardView === "grid") {
      $("#boardGrid").innerHTML = cards.map(boardCardHtml).join("");
    } else if (boardView === "table") {
      renderBoardTable(cards);
    } else if (boardView === "match") {
      renderMatchTable(cards);
    } else {
      renderCharts();
    }

    const active = hasActiveFilters();
    $("#btnBoardReset").hidden = !active;
    $("#btnClearFilters").disabled = !active;
    $("#boardFilterSummary").textContent = active
      ? `${activeFilterCount()} iragazki aktibo`
      : "Iragazkirik gabe: 73 fitxak ikusten dira.";
    renderActiveFilters();
    updateFilterCounts();
  }

  function boardCardHtml(card) {
    const person = state.answers[card.number]
      ? participantsByNumber.get(Number(state.answers[card.number]))
      : null;
    const eye = card.eyes ? card.eyes.charAt(0) + card.eyes.slice(1).toLowerCase() : "";
    const tags = [
      card.schoolTown || "Herri gabea",
      card.adult === "BAI" ? "Bai" : "Ez",
      card.shoe + (card.shoeNote ? " · neska" : ""),
      eye,
      card.building,
    ].filter(Boolean);
    return `
      <button type="button" class="board-card${person ? " answered" : ""}" data-card="${card.number}">
        <div class="board-card-photo">
          <img src="${card.avatar}" alt="" loading="lazy">
          <span class="board-card-num">${pad(card.number)}</span>
        </div>
        <div class="board-card-body">
          <strong>${escapeHtml(card.character)}</strong>
          <span class="board-card-school">${escapeHtml(cardSchoolText(card, false))}</span>
          <div class="board-card-tags">${tags.slice(0, 4).map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</div>
          <div class="board-card-answer">
            ${person
              ? `<img src="${person.photo}" alt=""><span>${escapeHtml(person.name)}</span>`
              : `<span class="muted">Erantzun gabe</span>`}
          </div>
        </div>
      </button>`;
  }

  function boardSortValue(card, key) {
    if (key === "number") return card.number;
    if (key === "answer") {
      const p = state.answers[card.number]
        ? participantsByNumber.get(Number(state.answers[card.number]))
        : null;
      return p ? p.name : "zzzz";
    }
    if (key === "status") return state.answers[card.number] ? 0 : 1;
    if (key === "neska") return card.shoeNote ? "Bai" : "Ez";
    return card[key] || "";
  }

  function renderBoardTable(cards) {
    const cols = [
      { key: "number", label: "Fitxa" },
      { key: "schoolBase", label: "Ikastetxea" },
      { key: "schoolTown", label: "Herria" },
      { key: "adult", label: "Adinez nagusia" },
      { key: "shoe", label: "Oinetakoa" },
      { key: "neska", label: "Neska" },
      { key: "eyes", label: "Begiak" },
      { key: "hobby", label: "Zaletasuna" },
      { key: "building", label: "Eraikina" },
      { key: "answer", label: "Erantzuna" },
      { key: "status", label: "Egoera" },
    ];

    $("#boardTableHead").innerHTML = `<tr>${cols
      .map(
        (col) => `<th><button class="th-sort" type="button" data-sort="${col.key}">${col.label}${
          boardSort.key === col.key
            ? `<svg class="icon sort-icon ${boardSort.dir}" aria-hidden="true"><use href="#i-chevron"></use></svg>`
            : ""
        }</button></th>`
      )
      .join("")}</tr>`;

    const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
    const sorted = cards.slice().sort((a, b) => {
      const av = boardSortValue(a, boardSort.key);
      const bv = boardSortValue(b, boardSort.key);
      let cmp;
      if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
      else cmp = collator.compare(String(av), String(bv));
      return boardSort.dir === "asc" ? cmp : -cmp;
    });

    $("#boardTableBody").innerHTML = sorted
      .map((card) => {
        const person = state.answers[card.number]
          ? participantsByNumber.get(Number(state.answers[card.number]))
          : null;
        const eye = card.eyes ? card.eyes.charAt(0) + card.eyes.slice(1).toLowerCase() : "—";
        return `
          <tr data-card="${card.number}" tabindex="0">
            <td>
              <span class="table-card">
                <img src="${card.avatar}" alt="" loading="lazy">
                <span><b>${pad(card.number)}</b>${escapeHtml(card.character)}</span>
              </span>
            </td>
            <td>${escapeHtml(cardSchoolText(card, false))}</td>
            <td>${escapeHtml(card.schoolTown || "Herri gabea")}</td>
            <td>${card.adult === "BAI" ? "Bai" : "Ez"}</td>
            <td>${escapeHtml(card.shoe)}${card.shoeNote ? ' <span class="mini-tag">neska</span>' : ""}</td>
            <td>${card.shoeNote ? "Bai" : "Ez"}</td>
            <td>${escapeHtml(eye)}</td>
            <td class="td-long">${escapeHtml(card.hobby)}</td>
            <td>${escapeHtml(card.building)}</td>
            <td>${person ? `<span class="table-person"><img src="${person.photo}" alt="">${escapeHtml(person.name)}</span>` : '<span class="muted">—</span>'}</td>
            <td><span class="status-pill${person ? " done" : ""}">${person ? "Erantzunda" : "Erantzun gabe"}</span></td>
          </tr>`;
      })
      .join("");
  }

  function faceCompatible(number) {
    const info = personClues(number);
    return FILTER_DIMS.every((dim) => {
      if (dim.key === "status") return true;
      const set = boardFilters[dim.key];
      if (!set || !set.size) return true;
      const value = info.values[dim.key];
      if (!value) return true; // sin dato: no se descarta
      return set.has(value);
    });
  }

  function matchScoreClass(cmp) {
    if (!cmp.known) return "none";
    if (cmp.matches >= 6) return "good";
    if (cmp.matches >= 3) return "mid";
    return "low";
  }

  function compareSummaryHtml(card) {
    return `
      <div class="compare-target">
        <img src="${card.avatar}" alt="">
        <div class="compare-target-title"><span>Fitxa ${pad(card.number)}</span><strong>${escapeHtml(card.character)}</strong></div>
        <div class="compare-target-clues">
          ${CLUE_DIMS.map((dim) => `<span><b>${dim.label}</b>${escapeHtml(cardClueDisplay(card, dim))}</span>`).join("")}
        </div>
      </div>`;
  }

  function renderMatchTable(cards) {
    let visibleCards = cards;
    if (matchHideAssignedCards) visibleCards = cards.filter((c) => !state.answers[c.number]);
    if (!matchCardNumber || !visibleCards.some((c) => c.number === matchCardNumber)) {
      matchCardNumber = visibleCards.length ? visibleCards[0].number : null;
    }
    const card = matchCardNumber ? cardsByNumber.get(matchCardNumber) : null;

    $("#matchCardsCount").textContent = visibleCards.length;
    $("#matchHideAssignedCards").checked = matchHideAssignedCards;
    $("#matchHideAssignedFaces").checked = matchHideAssignedFaces;
    $("#matchFichaStrip").innerHTML = visibleCards
      .map((c) => {
        const assigned = state.answers[c.number]
          ? participantsByNumber.get(Number(state.answers[c.number]))
          : null;
        return `
          <button type="button" class="match-ficha-chip${c.number === matchCardNumber ? " selected" : ""}" data-match-card="${c.number}">
            <img src="${c.avatar}" alt="">
            <span class="n">${pad(c.number)}</span>
            <strong>${escapeHtml(c.character)}</strong>
            <small>${escapeHtml(c.schoolTown || "—")}</small>
            ${assigned ? `<img class="assigned" src="${assigned.photo}" alt="">` : ""}
          </button>`;
      })
      .join("");

    $("#matchSelectedSummary").innerHTML = card ? compareSummaryHtml(card) : "";

    const searchInput = $("#matchPeopleSearch");
    if (document.activeElement !== searchInput) searchInput.value = matchPeopleSearch;
    $("#matchCompatibleOnly").checked = matchCompatibleOnly;
    $("#matchUppercaseNames").checked = uppercaseNamesOnly;

    let faces = DATA.participants.map((p) => ({
      p,
      info: personClues(p.number),
      cmp: card ? comparePersonCard(p.number, card) : null,
      compatible: faceCompatible(p.number),
    }));

    if (matchHideAssignedFaces) faces = faces.filter((x) => cardsForPerson(x.p.number).length === 0);

    const q = normalize(matchPeopleSearch);
    if (q) faces = faces.filter((x) => normalize(x.p.name).includes(q) || String(x.p.number).includes(q));
    if (uppercaseNamesOnly) faces = faces.filter((x) => isAllCaps(x.p.name));
    if (matchCompatibleOnly && hasActiveFilters()) faces = faces.filter((x) => x.compatible);

    faces.sort((a, b) => {
      if (card && a.cmp && b.cmp) {
        if (b.cmp.matches !== a.cmp.matches) return b.cmp.matches - a.cmp.matches;
        if (b.cmp.known !== a.cmp.known) return b.cmp.known - a.cmp.known;
      }
      return a.p.number - b.p.number;
    });

    const noCard = !card;
    const noFaces = faces.length === 0;
    const blocked = noCard || noFaces;
    $("#matchEmpty").hidden = !blocked;
    $("#matchTableWrap").hidden = blocked;
    if (noCard) {
      $("#matchEmptyTitle").textContent = "Fitxa guztiak esleituta daude.";
      $("#matchEmptyText").textContent = "Kendu «Ezkutatu esleitutako fitxak» aukera fitxa gehiago ikusteko.";
    } else if (noFaces) {
      $("#matchEmptyTitle").textContent = "Ez dago aurpegirik irizpide horiekin.";
      $("#matchEmptyText").textContent =
        "Kendu «Ezkutatu esleitutako aurpegiak», «Izenak maiuskulaz soilik» edo «Ezkutatu iragazkiarekin bat ez datozen aurpegiak» aukeraren bat.";
    }

    if (blocked) {
      $("#matchTableHead").innerHTML = "";
      $("#matchTableBody").innerHTML = "";
      return;
    }

    $("#matchTableHead").innerHTML = `<tr><th>Parte-hartzailea</th>${CLUE_DIMS.map(
      (dim) => `<th>${dim.label}</th>`
    ).join("")}<th>Datoz</th><th>Ekintzak</th></tr>`;

    $("#matchTableBody").innerHTML = faces
      .map(({ p, cmp, info }) => {
        const cells = CLUE_DIMS.map((dim) => {
          const status = cmp.cells[dim.key];
          const value = cmp.values[dim.key] || "";
          const display = value ? filterOptionLabel(dim, value) : "—";
          const icon = status === "match" ? "✓" : status === "miss" ? "✕" : "·";
          return `<td class="cmp-cell ${status}" title="${dim.label}: ${escapeHtml(display)}"><span>${escapeHtml(
            display
          )}</span><b>${icon}</b></td>`;
        }).join("");
        return `
          <tr data-person="${p.number}">
            <td class="cmp-person">
              <img src="${p.photo}" alt="" loading="lazy">
              <div><b>${pad(p.number)}</b><span>${escapeHtml(p.name)}</span><small>${escapeHtml(
                clueSourceLabel(cmp || info)
              )}</small></div>
            </td>
            ${cells}
            <td class="cmp-score"><strong>${cmp.matches}/${cmp.total}</strong><small>${cmp.known} daturekin</small></td>
            <td class="cmp-actions">
              <button class="btn-mini" type="button" data-edit-clues="${p.number}">Pistak</button>
              <button class="btn-mini primary" type="button" data-pair-person="${p.number}">Parekatu</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  function renderActiveFilters() {
    const chips = [];
    FILTER_DIMS.forEach((dim) => {
      const set = boardFilters[dim.key];
      if (!set) return;
      set.forEach((value) => {
        chips.push(`
          <button type="button" class="active-chip" data-remove-dim="${dim.key}" data-remove-value="${escapeHtml(value)}">
            ${dim.label}: ${escapeHtml(filterOptionLabel(dim, value))}
            <svg class="icon" aria-hidden="true"><use href="#i-x"></use></svg>
          </button>`);
      });
    });
    const wrap = $("#boardActive");
    wrap.hidden = chips.length === 0;
    wrap.innerHTML = chips.join("");
  }

  function updateFilterCounts() {
    $$("#filterBar [data-count]").forEach((badge) => {
      const set = boardFilters[badge.dataset.count];
      const count = set ? set.size : 0;
      badge.hidden = !count;
      badge.textContent = count;
    });
    $$("#filterBar input[type=checkbox]").forEach((cb) => {
      const set = boardFilters[cb.dataset.filterDim];
      cb.checked = Boolean(set && set.has(cb.value));
    });
  }

  /* ------------------------------ gráficos ------------------------------ */
  function chartScope(excludeKey) {
    const cards = DATA.cards.filter((card) =>
      FILTER_DIMS.every((dim) => {
        if (dim.key === excludeKey) return true;
        const set = boardFilters[dim.key];
        if (!set || !set.size) return true;
        return set.has(dim.get(card));
      })
    );
    const faces = DATA.participants.filter((p) => {
      const info = personClues(p.number);
      return FILTER_DIMS.every((dim) => {
        if (dim.key === excludeKey || dim.key === "status") return true;
        const set = boardFilters[dim.key];
        if (!set || !set.size) return true;
        const value = info.values[dim.key];
        if (!value) return true;
        return set.has(normalizeClueValue(dim.key, value));
      });
    });
    return { cards, faces };
  }

  function chartRows(dim) {
    const { cards, faces } = chartScope(dim.key);
    const buckets = new Map();
    const bucket = (value) => {
      const key = String(value || "").trim();
      if (!key) return null;
      if (!buckets.has(key)) buckets.set(key, { value: key, cards: 0, faces: 0, assigned: 0 });
      return buckets.get(key);
    };
    dimOptions(dim).forEach(bucket);
    const unassigned = { value: "", cards: 0, faces: 0, assigned: 0, unassigned: true };
    cards.forEach((card) => {
      const row = bucket(dim.get(card));
      if (row) {
        row.cards += 1;
        if (isAnsweredCard(card)) row.assigned += 1;
      } else {
        unassigned.cards += 1;
        if (isAnsweredCard(card)) unassigned.assigned += 1;
      }
    });
    faces.forEach((p) => {
      const value = normalizeClueValue(dim.key, personClues(p.number).values[dim.key]);
      const row = bucket(value);
      if (row) row.faces += 1;
      else unassigned.faces += 1;
    });
    const rows = Array.from(buckets.values())
      .filter((r) => r.cards || r.faces)
      .sort((a, b) => b.cards - a.cards || b.faces - a.faces || a.value.localeCompare(b.value, "es"));
    return {
      rows,
      unassigned,
      cardTotal: cards.length,
      faceTotal: faces.length,
      assignedTotal: cards.filter(isAnsweredCard).length,
    };
  }

  function renderCharts() {
    $("#chartIncludeUnassigned").checked = chartIncludeUnassigned;
    $("#chartGrid").innerHTML = CLUE_DIMS.map((dim) => {
      const { rows, unassigned, cardTotal, faceTotal, assignedTotal } = chartRows(dim);
      const shown =
        chartIncludeUnassigned && (unassigned.cards || unassigned.faces) ? rows.concat(unassigned) : rows;
      const max = Math.max(1, ...shown.map((r) => Math.max(r.cards, r.faces, r.assigned)));
      const bars = shown
        .map((row) => {
          const label = row.unassigned ? "Sin asignar" : filterOptionLabel(dim, row.value);
          return `
            <div class="chart-row${row.unassigned ? " unassigned" : ""}">
              <span class="chart-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
              <span class="chart-lanes">
                <span class="chart-lane"><span class="chart-bar cards" style="width:${(row.cards / max) * 100}%"></span></span>
                <span class="chart-lane"><span class="chart-bar faces" style="width:${(row.faces / max) * 100}%"></span></span>
                <span class="chart-lane"><span class="chart-bar assigned" style="width:${(row.assigned / max) * 100}%"></span></span>
              </span>
              <span class="chart-nums"><b class="cards">${row.cards}</b><b class="faces">${row.faces}</b><b class="assigned">${row.assigned}</b></span>
            </div>`;
        })
        .join("");
      return `
        <article class="chart-card" aria-label="${escapeHtml(dim.label)}. ${cardTotal} fitxa, ${faceTotal} aurpegi eta ${assignedTotal} esleituta.">
          <header>
            <h3>${dim.label}</h3>
            <span class="chart-total">${cardTotal} fitxa · ${faceTotal} aurpegi · ${assignedTotal} esleituta</span>
          </header>
          <div class="chart-rows">${bars || '<p class="chart-none">Ez dago daturik.</p>'}</div>
        </article>`;
    }).join("");
  }

  /* ------------------------------ caras ------------------------------ */
  function renderPeople() {
    const q = normalize(peopleSearch);
    const input = $("#peopleSearch");
    if (document.activeElement !== input) input.value = peopleSearch;
    $("#peopleUppercaseNames").checked = uppercaseNamesOnly;

    const list = DATA.participants.filter(
      (p) =>
        (!q || normalize(p.name).includes(q) || String(p.number).includes(q)) &&
        (!uppercaseNamesOnly || isAllCaps(p.name))
    );
    $("#peopleEmpty").hidden = list.length > 0;
    $("#peopleContext").hidden = !peopleContextCard;
    if (peopleContextCard) {
      const card = cardsByNumber.get(peopleContextCard);
      $("#peopleContextText").textContent = `${card.number}. fitxaren aurpegia aukeratzen · ${card.character}`;
    }

    $("#peopleGrid").innerHTML = list
      .map((p) => {
        const cards = cardsForPerson(p.number);
        const manual =
          state.peopleClues[p.number] &&
          Object.values(state.peopleClues[p.number]).some((v) => String(v || "").trim());
        const badges = [];
        if (cards.length) badges.push(cards.length === 1 ? `${cards[0].number}. fitxa` : `${cards.length} fitxa`);
        if (manual) badges.push("Pistak");
        return `
          <button type="button" class="person-card${Number(state.answers[state.current]) === p.number ? " selected" : ""}" data-person="${p.number}">
            <div class="person-photo">
              <img src="${p.photo}" alt="Argazkia: ${escapeHtml(p.name)}" loading="lazy">
              <span class="person-num">${pad(p.number)}</span>
            </div>
            <strong>${escapeHtml(p.name)}</strong>
            ${badges.length ? `<span class="person-badges">${badges.map((b) => `<i>${escapeHtml(b)}</i>`).join("")}</span>` : ""}
          </button>`;
      })
      .join("");
  }

  function openPersonDialog(number, contextCard) {
    const person = participantsByNumber.get(Number(number));
    if (!person) return;
    personDialogNumber = Number(number);
    peopleContextCard = contextCard ? Number(contextCard) : null;
    $("#personDialogPhoto").src = person.photo;
    $("#personDialogPhoto").alt = `Argazkia: ${person.name}`;
    $("#personDialogNumber").textContent = `Zk. ${person.number}`;
    $("#personDialogName").textContent = person.name;

    const info = personClues(person.number);
    const extra = info.cards.length > 1 ? ` · ${info.cards.length} fitxa esleituta` : "";
    $("#personDialogMeta").textContent = `${clueSourceLabel(info)}${extra}. Antolakuntzak emandako argazkia.`;
    $("#personDialogClues").innerHTML = CLUE_DIMS.map((dim) => {
      const value = info.values[dim.key] || "";
      return `<span class="person-clue${value ? "" : " empty"}"><b>${dim.label}</b>${escapeHtml(
        value ? filterOptionLabel(dim, value) : "—"
      )}</span>`;
    }).join("");

    const assign = $("#btnAssignPerson");
    if (peopleContextCard) {
      const card = cardsByNumber.get(peopleContextCard);
      assign.hidden = false;
      assign.textContent = `Esleitu ${card.number}. fitxari · ${card.character}`;
    } else {
      assign.hidden = true;
    }
    $("#personDialog").showModal();
  }

  function assignPerson(personNumber, cardNumber, stay) {
    const person = participantsByNumber.get(Number(personNumber));
    if (!person) return;
    const movedFrom = setAnswer(cardNumber, personNumber);
    state.current = Number(cardNumber);
    save();
    $("#personDialog").close();
    peopleContextCard = null;
    if (stay) {
      refreshAfterCluesChange();
    } else {
      showScreen("game");
      renderGame();
    }
    if (movedFrom.length) {
      toast(`${person.name} fitxatik mugitu da: ${movedFrom.join(", ")}`, "error");
    } else {
      toast(`${cardNumber}. fitxa → ${person.name}`);
    }
  }

  /* ------------------------------ comparar ------------------------------ */
  function cardClueDisplay(card, dim) {
    if (dim.key === "school") return cardSchoolText(card, true);
    const value = cluesFromCard(card)[dim.key] || "";
    return value ? filterOptionLabel(dim, value) : "—";
  }

  function openCompare(personNumber) {
    compareCardNumber = state.current;
    if (personNumber) {
      const p = participantsByNumber.get(Number(personNumber));
      compareSearch = p ? p.name : "";
    }
    $("#compareSearch").value = compareSearch;
    $("#compareOnlyWithClues").checked = compareOnlyWithClues;
    $("#compareSort").value = compareSort;
    showScreen("compare");
  }

  function renderCompare() {
    const select = $("#compareCardSelect");
    if (!select.options.length) {
      select.innerHTML = DATA.cards
        .map((c) => `<option value="${c.number}">${pad(c.number)} · ${escapeHtml(c.character)}</option>`)
        .join("");
    }
    compareCardNumber = Math.min(Math.max(Number(compareCardNumber) || 1, 1), TOTAL);
    select.value = String(compareCardNumber);
    const card = cardsByNumber.get(compareCardNumber);

    $("#compareCardSummary").innerHTML = compareSummaryHtml(card);

    $("#compareTableHead").innerHTML = `<tr><th>Parte-hartzailea</th>${CLUE_DIMS.map(
      (dim) => `<th>${dim.label}</th>`
    ).join("")}<th>Coinciden</th><th>Acciones</th></tr>`;

    const q = normalize(compareSearch);
    let list = DATA.participants.filter(
      (p) => !q || normalize(p.name).includes(q) || String(p.number).includes(q)
    );
    if (compareOnlyWithClues) list = list.filter((p) => personClues(p.number).source !== "none");

    const rows = list.map((p) => ({ p, cmp: comparePersonCard(p.number, card) }));
    rows.sort((a, b) => {
      if (compareSort === "name") return a.p.name.localeCompare(b.p.name, "es");
      if (compareSort === "number") return a.p.number - b.p.number;
      if (b.cmp.matches !== a.cmp.matches) return b.cmp.matches - a.cmp.matches;
      if (b.cmp.known !== a.cmp.known) return b.cmp.known - a.cmp.known;
      return a.p.number - b.p.number;
    });

    $("#compareEmpty").hidden = rows.length > 0;
    $("#compareTableBody").innerHTML = rows
      .map(({ p, cmp }) => {
        const cells = CLUE_DIMS.map((dim) => {
          const status = cmp.cells[dim.key];
          const value = cmp.values[dim.key] || "";
          const display = value ? filterOptionLabel(dim, value) : "—";
          const icon = status === "match" ? "✓" : status === "miss" ? "✕" : "·";
          return `<td class="cmp-cell ${status}" title="${dim.label}: ${escapeHtml(
            display
          )}"><span>${escapeHtml(display)}</span><b>${icon}</b></td>`;
        }).join("");
        return `
          <tr data-person="${p.number}">
            <td class="cmp-person">
              <img src="${p.photo}" alt="" loading="lazy">
              <div><b>${pad(p.number)}</b><span>${escapeHtml(p.name)}</span><small>${escapeHtml(
                clueSourceLabel(cmp)
              )}</small></div>
            </td>
            ${cells}
            <td class="cmp-score"><strong>${cmp.matches}/${cmp.total}</strong><small>${cmp.known} daturekin</small></td>
            <td class="cmp-actions">
              <button class="btn-mini" type="button" data-edit-clues="${p.number}">Pistak</button>
              <button class="btn-mini primary" type="button" data-assign-to="${p.number}">Esleitu</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  /* ------------------------------ pistas manuales ------------------------------ */
  function fillClueSelect(id, values, current, emptyLabel, labelFn) {
    const select = document.getElementById(id);
    select.innerHTML =
      `<option value="">${emptyLabel}</option>` +
      values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(labelFn ? labelFn(value) : value)}</option>`).join("");
    select.value = current || "";
  }

  function openCluesDialog(number) {
    const person = participantsByNumber.get(Number(number));
    if (!person) return;
    cluesPersonNumber = Number(number);
    const info = personClues(person.number);

    $("#cluesPersonHead").innerHTML = `
      <img src="${person.photo}" alt="">
      <div><strong>${escapeHtml(person.name)}</strong><span>Zk. ${person.number} · ${escapeHtml(
        clueSourceLabel(info)
      )}</span></div>`;

    fillClueSelect("clueSchool", dimOptions(CLUE_DIMS[0]), info.values.school, "— Daturik gabe —", schoolLabel);
    fillClueSelect("clueTown", dimOptions(CLUE_DIMS[1]), info.values.town, "— Daturik gabe —");
    fillClueSelect("clueAdult", ["BAI", "EZ"], info.values.adult, "— Daturik gabe —");
    fillClueSelect("clueShoe", ["<40", "41-43", ">43"], info.values.shoe, "— Daturik gabe —");
    fillClueSelect("clueNeska", ["Bai", "Ez"], info.values.neska, "— Daturik gabe —");
    fillClueSelect("clueEyes", dimOptions(CLUE_DIMS[5]), info.values.eyes, "— Daturik gabe —");
    fillClueSelect("clueBuilding", dimOptions(CLUE_DIMS[7]), info.values.building, "— Daturik gabe —");

    $("#clueHobby").value = info.values.hobby || "";
    $("#hobbyOptions").innerHTML = uniqueValues(DATA.cards.map((c) => c.hobby))
      .map((h) => `<option value="${escapeHtml(h)}"></option>`)
      .join("");

    const copy = $("#btnCopyCardClues");
    copy.hidden = !info.cards.length;
    copy.textContent = info.cards.length ? `Kopiatu ${info.cards[0].number}. fitxatik` : "Kopiatu bere fitxatik";
    $("#btnDeleteClues").hidden = info.source !== "manual";
    $("#cluesDialog").showModal();
  }

  function saveClues(event) {
    event.preventDefault();
    if (!cluesPersonNumber) return;
    const values = {};
    CLUE_DIMS.forEach((dim) => {
      const el = document.getElementById("clue" + dim.key.charAt(0).toUpperCase() + dim.key.slice(1));
      values[dim.key] = el ? el.value.trim() : "";
    });
    const hasAny = Object.values(values).some((v) => v);
    if (hasAny) state.peopleClues[cluesPersonNumber] = values;
    else delete state.peopleClues[cluesPersonNumber];
    save();
    $("#cluesDialog").close();
    refreshAfterCluesChange();
    const synced = isConfigured() && state.email;
    toast(
      hasAny
        ? synced
          ? "Pistak gorde dira"
          : "Pistak gailuan soilik gorde dira. Jarri izena eta emaila hodeian gordetzeko."
        : synced
        ? "Pistak ezabatu dira"
        : "Pistak ezabatu dira gailutik"
    );
  }

  function deleteClues() {
    if (!cluesPersonNumber) return;
    delete state.peopleClues[cluesPersonNumber];
    save();
    $("#cluesDialog").close();
    refreshAfterCluesChange();
    toast("Pistak ezabatu dira");
  }

  function copyCardClues() {
    if (!cluesPersonNumber) return;
    const info = personClues(cluesPersonNumber);
    if (!info.cards.length) return;
    const values = cluesFromCard(info.cards[0]);
    fillClueSelect("clueSchool", dimOptions(CLUE_DIMS[0]), values.school, "— Daturik gabe —", schoolLabel);
    fillClueSelect("clueTown", dimOptions(CLUE_DIMS[1]), values.town, "— Daturik gabe —");
    fillClueSelect("clueAdult", ["BAI", "EZ"], values.adult, "— Daturik gabe —");
    fillClueSelect("clueShoe", ["<40", "41-43", ">43"], values.shoe, "— Daturik gabe —");
    fillClueSelect("clueNeska", ["Bai", "Ez"], values.neska, "— Daturik gabe —");
    fillClueSelect("clueEyes", dimOptions(CLUE_DIMS[5]), values.eyes, "— Daturik gabe —");
    fillClueSelect("clueBuilding", dimOptions(CLUE_DIMS[7]), values.building, "— Daturik gabe —");
    $("#clueHobby").value = values.hobby || "";
    toast("Pistak kopiatu dira. Sakatu «Gorde pistak».");
  }

  function refreshAfterCluesChange() {
    if (!$("#screen-compare").hidden) renderCompare();
    if (!$("#screen-people").hidden) renderPeople();
    if (!$("#screen-game").hidden) renderGame();
    if (!$("#screen-board").hidden) renderBoardResults();
  }

  /* ------------------------------ eventos ------------------------------ */
  function bind() {
    $("#btnStart").addEventListener("click", startGame);
    $("#btnStart2").addEventListener("click", startGame);
    $("#btnHow").addEventListener("click", () => $("#helpDialog").showModal());
    $("#btnHelp").addEventListener("click", () => $("#helpDialog").showModal());
    $("#btnFooterHelp").addEventListener("click", () => $("#helpDialog").showModal());
    $("#btnFooterPrivacy").addEventListener("click", () => $("#privacyDialog").showModal());
    $("#btnHelpOk").addEventListener("click", () => $("#helpDialog").close());
    $("#btnCloseHelp").addEventListener("click", () => $("#helpDialog").close());
    $("#btnPrivacyOk").addEventListener("click", () => $("#privacyDialog").close());
    $("#btnClosePrivacy").addEventListener("click", () => $("#privacyDialog").close());

    $("#btnCards").addEventListener("click", openDrawer);
    $("#btnReview").addEventListener("click", () => showScreen("review"));
    $("#btnPrev").addEventListener("click", prevCard);
    $("#btnNext").addEventListener("click", nextCard);
    $("#btnJumpUnanswered").addEventListener("click", jumpUnanswered);
    $("#btnClearAnswer").addEventListener("click", clearAnswer);

    // Navegación general
    $$("[data-nav='home']").forEach((el) =>
      el.addEventListener("click", (e) => {
        e.preventDefault();
        renderHome();
        showScreen("home");
      })
    );
    $("#btnBoard").addEventListener("click", () => showScreen("board"));
    $("#btnPeople").addEventListener("click", () => {
      const inGame = !$("#screen-game").hidden;
      openPeople(inGame ? state.current : null);
    });
    $("#btnHomeBoard").addEventListener("click", () => showScreen("board"));
    $("#btnHomePeople").addEventListener("click", () => openPeople(null));
    $("#btnExploreBoard").addEventListener("click", () => showScreen("board"));
    $("#btnExplorePeople").addEventListener("click", () => openPeople(null));
    $("#btnBoardPeople").addEventListener("click", () => openPeople(null));
    $("#btnPeopleBoard").addEventListener("click", () => showScreen("board"));
    $("#btnBoardCompare").addEventListener("click", () => openCompare());
    $("#btnPeopleCompare").addEventListener("click", () => openCompare());
    $("#btnComparePeople").addEventListener("click", () => openPeople(null));
    $("#btnCompareBoard").addEventListener("click", () => showScreen("board"));

    // Tablero
    $("#btnViewGrid").addEventListener("click", () => {
      boardView = "grid";
      renderBoard();
    });
    $("#btnViewTable").addEventListener("click", () => {
      boardView = "table";
      renderBoard();
    });
    $("#btnViewMatch").addEventListener("click", () => {
      boardView = "match";
      renderBoard();
    });
    $("#btnViewCharts").addEventListener("click", () => {
      boardView = "charts";
      renderBoard();
    });
    $("#chartIncludeUnassigned").addEventListener("change", (e) => {
      chartIncludeUnassigned = e.target.checked;
      renderCharts();
    });
    $("#btnClearFilters").addEventListener("click", clearBoardFilters);
    $("#btnBoardReset").addEventListener("click", clearBoardFilters);
    $("#btnEmptyClear").addEventListener("click", clearBoardFilters);

    $("#filterBar").addEventListener("change", (e) => {
      const cb = e.target.closest("input[data-filter-dim]");
      if (!cb) return;
      const details = cb.closest("details");
      setFilter(cb.dataset.filterDim, cb.value, cb.checked);
      if (details) details.open = false;
    });
    document.addEventListener("click", (e) => {
      if ($("#filterBar").contains(e.target)) return;
      $$("#filterBar details[open]").forEach((details) => (details.open = false));
    });
    $("#filterBar").addEventListener("input", (e) => {
      if (!e.target.matches(".filter-search")) return;
      const details = e.target.closest("details");
      const q = normalize(e.target.value);
      $$(".filter-option", details).forEach((label) => {
        label.hidden = q && !label.dataset.text.includes(q);
      });
    });
    $("#filterBar").addEventListener("click", (e) => {
      const clear = e.target.closest("[data-clear-dim]");
      if (clear) {
        const details = clear.closest("details");
        delete boardFilters[clear.dataset.clearDim];
        renderBoardResults();
        if (details) details.open = false;
      }
    });
    $("#boardActive").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-remove-dim]");
      if (chip) setFilter(chip.dataset.removeDim, chip.dataset.removeValue, false);
    });
    $("#boardGrid").addEventListener("click", (e) => {
      const card = e.target.closest("[data-card]");
      if (card) goToCard(card.dataset.card);
    });
    $("#boardTableWrap").addEventListener("click", (e) => {
      const sort = e.target.closest("[data-sort]");
      if (sort) {
        const key = sort.dataset.sort;
        if (boardSort.key === key) boardSort.dir = boardSort.dir === "asc" ? "desc" : "asc";
        else {
          boardSort.key = key;
          boardSort.dir = "asc";
        }
        renderBoardTable(filteredCards());
        return;
      }
      const row = e.target.closest("tr[data-card]");
      if (row) goToCard(row.dataset.card);
    });
    $("#boardTableWrap").addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const row = e.target.closest("tr[data-card]");
      if (row) goToCard(row.dataset.card);
    });

    // Emparejar
    $("#matchFichaStrip").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-match-card]");
      if (!chip) return;
      matchCardNumber = Number(chip.dataset.matchCard);
      renderMatchTable(filteredCards());
    });
    $("#matchTableBody").addEventListener("click", (e) => {
      const edit = e.target.closest("[data-edit-clues]");
      if (edit) {
        openCluesDialog(Number(edit.dataset.editClues));
        return;
      }
      const pair = e.target.closest("[data-pair-person]");
      if (pair && matchCardNumber) {
        assignPerson(Number(pair.dataset.pairPerson), matchCardNumber, true);
        renderMatchTable(filteredCards());
      }
    });
    $("#matchCompatibleOnly").addEventListener("change", (e) => {
      matchCompatibleOnly = e.target.checked;
      renderMatchTable(filteredCards());
    });
    $("#matchUppercaseNames").addEventListener("change", (e) => {
      uppercaseNamesOnly = e.target.checked;
      renderMatchTable(filteredCards());
    });
    $("#matchHideAssignedCards").addEventListener("change", (e) => {
      matchHideAssignedCards = e.target.checked;
      renderMatchTable(filteredCards());
    });
    $("#matchHideAssignedFaces").addEventListener("change", (e) => {
      matchHideAssignedFaces = e.target.checked;
      renderMatchTable(filteredCards());
    });
    $("#matchPeopleSearch").addEventListener("input", (e) => {
      matchPeopleSearch = e.target.value;
      renderMatchTable(filteredCards());
    });

    // Caras
    $("#peopleSearch").addEventListener("input", (e) => {
      peopleSearch = e.target.value;
      renderPeople();
    });
    $("#peopleUppercaseNames").addEventListener("change", (e) => {
      uppercaseNamesOnly = e.target.checked;
      renderPeople();
    });
    $("#peopleGrid").addEventListener("click", (e) => {
      const card = e.target.closest("[data-person]");
      if (card) openPersonDialog(card.dataset.person, peopleContextCard);
    });
    $("#btnPeopleCancel").addEventListener("click", () => {
      const fromGame = Boolean(peopleContextCard);
      peopleContextCard = null;
      if (fromGame) showScreen("game");
      else renderPeople();
    });
    $("#btnAnswerPeople").addEventListener("click", () => openPeople(state.current));
    $("#btnClearAnswer2").addEventListener("click", clearAnswer);
    $("#btnClosePerson").addEventListener("click", () => $("#personDialog").close());
    $("#btnClosePerson2").addEventListener("click", () => $("#personDialog").close());
    $("#btnAssignPerson").addEventListener("click", () => {
      if (personDialogNumber && peopleContextCard) assignPerson(personDialogNumber, peopleContextCard, false);
    });
    $("#btnEditPersonClues").addEventListener("click", () => {
      const number = personDialogNumber;
      $("#personDialog").close();
      if (number) openCluesDialog(number);
    });
    $("#personCompare").addEventListener("click", (e) => {
      const add = e.target.closest("[data-add-clues]");
      if (add) {
        openCluesDialog(Number(add.dataset.addClues));
        return;
      }
      const compare = e.target.closest("[data-open-compare]");
      if (compare) openCompare(Number(compare.dataset.openCompare));
    });

    // Comparar
    $("#compareCardSelect").addEventListener("change", (e) => {
      compareCardNumber = Number(e.target.value);
      renderCompare();
    });
    $("#btnCompareCurrent").addEventListener("click", () => {
      compareCardNumber = state.current;
      renderCompare();
    });
    $("#compareSearch").addEventListener("input", (e) => {
      compareSearch = e.target.value;
      renderCompare();
    });
    $("#compareOnlyWithClues").addEventListener("change", (e) => {
      compareOnlyWithClues = e.target.checked;
      renderCompare();
    });
    $("#compareSort").addEventListener("change", (e) => {
      compareSort = e.target.value;
      renderCompare();
    });
    $("#compareTableBody").addEventListener("click", (e) => {
      const edit = e.target.closest("[data-edit-clues]");
      if (edit) {
        openCluesDialog(Number(edit.dataset.editClues));
        return;
      }
      const assign = e.target.closest("[data-assign-to]");
      if (assign) assignPerson(Number(assign.dataset.assignTo), compareCardNumber, true);
    });

    // Pistas manuales
    $("#cluesForm").addEventListener("submit", saveClues);
    $("#btnCloseClues").addEventListener("click", () => $("#cluesDialog").close());
    $("#btnDeleteClues").addEventListener("click", deleteClues);
    $("#btnCopyCardClues").addEventListener("click", copyCardClues);
    $("#clueShoe").addEventListener("change", (e) => {
      if ($("#clueNeska").value) return;
      $("#clueNeska").value = e.target.value === "<40" ? "Bai" : e.target.value ? "Ez" : "";
    });

    $("#cardsGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-card]");
      if (btn) goToCard(btn.dataset.card);
    });
    $$("[data-close-drawer]").forEach((el) => el.addEventListener("click", closeDrawer));

    // Combobox
    const input = $("#participantSearch");
    input.addEventListener("focus", () => {
      openCombo(input.value === participantLabel(selectedParticipant() || {}) ? "" : input.value);
    });
    input.addEventListener("input", () => openCombo(input.value));
    input.addEventListener("keydown", comboKeydown);
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (document.activeElement !== input) {
          closeCombo();
          restoreComboValue();
        }
      }, 160);
    });
    $("#participantList").addEventListener("mousedown", (e) => e.preventDefault());
    $("#participantList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-number]");
      if (btn) selectParticipant(btn.dataset.number);
    });

    // Revisión
    $("#btnContinue").addEventListener("click", () => showScreen("game"));
    $("#btnSubmit").addEventListener("click", openSubmitDialog);
    $("#btnCancelSubmit").addEventListener("click", () => $("#submitDialog").close());
    $("#btnCloseSubmit").addEventListener("click", () => $("#submitDialog").close());
    $("#btnConfirmSubmit").addEventListener("click", submitAnswers);
    $("#btnEditPlayer").addEventListener("click", () => openPlayerDialog(true));
    $("#btnDownload").addEventListener("click", downloadBackup);
    $("#btnSyncNow").addEventListener("click", async () => {
      if (!state.email) {
        toast("Idatzi lehenengo zure emaila.", "error");
        return;
      }
      const ok = await syncFromCloud();
      toast(
        ok ? "Hodeiko datuak kargatu dira" : "Ez dago datu berririk edo ezin izan da kargatu",
        ok ? "" : "error"
      );
    });
    $("#fileRestore").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) restoreBackup(file);
      e.target.value = "";
    });

    $("#reviewGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-card]");
      if (btn) {
        state.current = Number(btn.dataset.card);
        save();
        showScreen("game");
      }
    });
    $$(".filter-pills .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        reviewFilter = pill.dataset.filter;
        $$(".filter-pills .pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderReviewGrid();
      });
    });

    // Jugador
    $("#playerForm").addEventListener("submit", savePlayer);
    $("#btnClosePlayer").addEventListener("click", () => $("#playerDialog").close());

    // Enviado
    $("#btnDoneReview").addEventListener("click", () => showScreen("review"));
    $("#btnDoneHome").addEventListener("click", () => {
      renderHome();
      showScreen("home");
    });

    // Cerrar diálogos al hacer clic fuera
    $$("dialog").forEach((dialog) => {
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog) dialog.close();
      });
    });

    // Teclado global
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#cardsDrawer").hidden) closeDrawer();
      if ($("#screen-game").hidden) return;
      if (e.target.matches("input, textarea, select")) return;
      if (e.key === "ArrowRight") nextCard();
      if (e.key === "ArrowLeft") prevCard();
    });

    // Botones atrás/adelante del navegador
    window.addEventListener("hashchange", () => {
      if (location.hash === "#jugar" && state.name) showScreen("game");
    });
  }

  async function init() {
    bind();
    renderHome();
    showScreen("home");
    if (state.email) {
      await syncFromCloud();
      renderHome();
    }
    const active = $$(".screen").find((s) => !s.hidden)?.id;
    if (!active || active === "screen-home") {
      if (location.hash === "#jugar" && state.name) {
        showScreen("game");
      } else if (location.hash === "#respuestas" && state.name) {
        showScreen("review");
      } else {
        showScreen("home");
      }
    } else {
      if (active === "screen-game") renderGame();
      if (active === "screen-review") renderReview();
      if (active === "screen-board") renderBoard();
      if (active === "screen-people") renderPeople();
      if (active === "screen-compare") renderCompare();
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && state.email) saveProgressNow();
    });
  }

  init();
})();
