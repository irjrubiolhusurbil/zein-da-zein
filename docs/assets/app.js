/* Zein da Zein? Zubietan — lógica del juego */
(function () {
  "use strict";

  const DATA = window.GAME_DATA;
  if (!DATA) {
    document.body.innerHTML = "<p style='padding:40px;font-family:sans-serif'>No se han encontrado los datos del juego. Ejecuta <code>python build.py</code>.</p>";
    return;
  }

  const LS_KEY = "zdz_state_v1";
  const DEADLINE = new Date(DATA.deadline);
  const TOTAL = DATA.cards.length;
  const CONFIG = window.SUPABASE_CONFIG || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const participantsByNumber = new Map(DATA.participants.map((p) => [p.number, p]));
  const cardsByNumber = new Map(DATA.cards.map((c) => [c.number, c]));

  let state = loadState();
  let reviewFilter = "all";
  let comboActive = -1;
  let comboItems = [];
  let boardFilters = {};
  let boardView = "grid";
  let boardSort = { key: "number", dir: "asc" };
  let filterBarReady = false;
  let matchCardNumber = null;
  let matchPersonNumber = null;
  let matchCompatibleOnly = true;
  let matchPeopleSearch = "";
  let peopleContextCard = null;
  let personDialogNumber = null;
  let cluesPersonNumber = null;
  let compareCardNumber = state.current || 1;
  let compareSearch = "";
  let compareOnlyWithClues = false;
  let compareSort = "match";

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
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      const merged = { ...base, ...parsed };
      merged.answers = parsed.answers && typeof parsed.answers === "object" ? parsed.answers : {};
      merged.peopleClues = parsed.peopleClues && typeof parsed.peopleClues === "object" ? parsed.peopleClues : {};
      merged.current = Math.min(Math.max(parseInt(merged.current, 10) || 1, 1), TOTAL);
      if (!merged.clientId) merged.clientId = makeId();
      return merged;
    } catch (e) {
      return defaultState();
    }
  }

  function save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch (e) {
      toast("No se ha podido guardar en este dispositivo.", "error");
    }
  }

  function answeredCount() {
    return Object.keys(state.answers).filter((n) => participantsByNumber.has(Number(state.answers[n]))).length;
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
    { key: "school", label: "Escuela", get: (c) => c.schoolBase, long: true },
    { key: "town", label: "Pueblo", get: (c) => c.schoolTown || "Sin pueblo", long: true },
    { key: "adult", label: "Mayoría", get: (c) => c.adult },
    { key: "shoe", label: "Talla", get: (c) => c.shoe },
    { key: "neska", label: "Neska", get: (c) => (c.shoeNote ? "Sí" : "No") },
    { key: "eyes", label: "Ojos", get: (c) => c.eyes },
    { key: "hobby", label: "Afición", get: (c) => c.hobby, long: true },
    { key: "building", label: "Edificio", get: (c) => c.building },
  ];

  const FILTER_DIMS = [
    ...CLUE_DIMS,
    {
      key: "status",
      label: "Estado",
      get: (c) => (state.answers[c.number] ? "respondida" : "sin responder"),
      fixed: ["respondida", "sin responder"],
    },
  ];

  function dimOptions(dim) {
    if (dim.fixed) return dim.fixed;
    return uniqueValues(DATA.cards.map(dim.get));
  }

  function cluesFromCard(card) {
    return {
      school: card.schoolBase,
      town: card.schoolTown || "Sin pueblo",
      adult: card.adult,
      shoe: card.shoe,
      neska: card.shoeNote ? "Sí" : "No",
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
        values[dim.key] = String(manual[dim.key] || "").trim();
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
    if (info.source === "manual") return "Pistas guardadas a mano";
    if (info.source === "card") {
      const extra = info.cards.length > 1 ? ` (+${info.cards.length - 1})` : "";
      return `Pistas de la ficha ${info.cards[0].number}${extra}`;
    }
    return "Sin pistas guardadas";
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
    const label = count > 0 && hasProfile ? `Continuar la partida (${count}/${TOTAL})` : "Empezar a jugar";
    $("#btnStartLabel").textContent = label;
    $("#btnStart2").textContent = count > 0 ? "Continuar jugando" : "Jugar ahora";
    const note = $("#deadlineNote");
    if (isClosed()) {
      note.textContent = "El plazo de participación ha terminado";
    } else {
      const days = Math.ceil((DEADLINE.getTime() - Date.now()) / 86400000);
      if (days <= 1) note.textContent = "¡Último día! El plazo cierra hoy a las 23:59";
      else if (days <= 3) note.textContent = `Quedan ${days} días para enviar tus respuestas`;
      else note.textContent = `Plazo abierto hasta el 17 de diciembre · quedan ${days} días`;
    }
  }

  function startGame() {
    if (!state.name || !state.email) {
      openPlayerDialog(false);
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
    img.alt = `Caricatura de la ficha ${card.number}, ${card.character}`;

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
      help.textContent = `Elegido: ${p.name}. Puedes cambiarlo cuando quieras.`;
      help.classList.add("selected");
    } else {
      help.textContent = "Escribe para filtrar entre los 73 participantes.";
      help.classList.remove("selected");
    }

    $("#btnPrev").disabled = card.number <= 1;
    $("#btnNext").innerHTML =
      card.number >= TOTAL
        ? 'Revisar respuestas <svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg>'
        : 'Siguiente <svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg>';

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
    img.alt = `Foto de ${p.name}`;
    $("#selectedPersonName").textContent = p.name;
    $("#selectedPersonNumber").textContent = `Nº ${p.number}`;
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
          <strong>Sin pistas todavía</strong>
          <span>Este nombre aún no tiene pistas guardadas.</span>
        </div>
        <button class="link-btn" type="button" data-add-clues="${p.number}">
          <svg class="icon" aria-hidden="true"><use href="#i-filter"></use></svg> Añadir sus pistas para comparar
        </button>`;
      return;
    }
    const cmp = comparePersonCard(p.number, card);
    const pct = Math.round((cmp.matches / cmp.total) * 100);
    box.className = "person-compare";
    box.innerHTML = `
      <div class="person-compare-head">
        <strong>${cmp.matches}/${cmp.total} coincidencias</strong>
        <span>${escapeHtml(clueSourceLabel(info))}</span>
      </div>
      <div class="person-compare-bar"><span style="width:${pct}%"></span></div>
      <div class="person-compare-foot">
        <span>${cmp.misses} fall${cmp.misses === 1 ? "o" : "os"} · ${cmp.empty} sin dato</span>
        <button class="link-btn" type="button" data-open-compare="${p.number}">Ver comparación</button>
      </div>`;
  }

  function cluesHtml(card) {
    const eye = card.eyes ? card.eyes.charAt(0) + card.eyes.slice(1).toLowerCase() : "—";
    const shoeBadge = card.shoeNote ? `<span class="clue-badge">${escapeHtml(card.shoeNote)}</span>` : "";
    return `
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-school"></use></svg></span>
        <div>
          <span class="clue-label">Escuela a los 8 años</span>
          <span class="clue-value">${escapeHtml(card.school)}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-cake"></use></svg></span>
        <div>
          <span class="clue-label">Mayoría de edad en el 25º aniversario</span>
          <span class="clue-value">${escapeHtml(card.adult)}</span>
          <span class="clue-sub">¿Era mayor de edad cuando el centro cumplió 25 años?</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-shoe"></use></svg></span>
        <div>
          <span class="clue-label">Talla de pie</span>
          <span class="clue-value">${escapeHtml(card.shoe)}${shoeBadge}</span>
          ${card.shoeNote ? '<span class="clue-sub">Talla &lt;40: chica (neska)</span>' : ""}
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-eye"></use></svg></span>
        <div>
          <span class="clue-label">Color de ojos</span>
          <span class="clue-value">${escapeHtml(eye)}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-star"></use></svg></span>
        <div>
          <span class="clue-label">Afición o habilidad secreta</span>
          <span class="clue-value">${escapeHtml(card.hobby)}</span>
        </div>
      </li>
      <li class="clue-row">
        <span class="clue-icon"><svg class="icon" aria-hidden="true"><use href="#i-building"></use></svg></span>
        <div>
          <span class="clue-label">Edificio donde pasaba más horas</span>
          <span class="clue-value">${escapeHtml(card.building)}</span>
          <span class="clue-sub">A, B, C, D o E · edificios del centro</span>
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
        toast(`Ficha ${n} · sin responder`);
        return;
      }
    }
    toast("¡Ya has respondido todas las fichas!");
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
      toast(`${p ? p.name : number} se ha movido desde la ficha ${movedFrom.join(", ")}`, "error");
    } else {
      toast(`Ficha ${state.current} → ${p ? p.name : number}`);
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
      list.innerHTML = '<div class="combo-empty">No hay ningún participante con ese nombre.</div>';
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
            data-card="${c.number}" aria-label="Ir a la ficha ${c.number}${done ? ", respondida" : ""}">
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
    $("#reviewName").textContent = state.name || "Tu nombre";
    $("#reviewEmail").textContent = state.email || "tu@email.com";
    $("#reviewAnswered").textContent = count;
    $("#reviewMissing").textContent = missing;
    $("#reviewCountLabel").textContent = `(${TOTAL})`;

    const note = $("#reviewNote");
    if (state.submittedAt) {
      note.textContent = `Enviado el ${formatDate(state.submittedAt)}. Puedes corregir y volver a enviar.`;
    } else if (count === TOTAL) {
      note.textContent = "¡Tienes las 73 fichas respondidas! Revisa y envía.";
    } else if (count === 0) {
      note.textContent = "Todavía no has respondido ninguna ficha.";
    } else {
      note.textContent = `Te quedan ${missing} fichas por responder. Puedes enviarlas igualmente o seguir jugando.`;
    }

    const submitBtn = $("#btnSubmit");
    submitBtn.disabled = isClosed() || count === 0;
    if (isClosed()) {
      submitBtn.textContent = "Plazo cerrado";
    } else {
      submitBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-send"></use></svg> Enviar respuestas';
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
              <span class="review-item-name">${escapeHtml(p ? p.name : "Sin responder")}</span>
              <span class="review-item-answer">${p ? "Elegida" : "Pendiente"}</span>
            </span>
          </button>`;
      })
      .join("");
  }

  function openSubmitDialog() {
    if (isClosed()) {
      toast("El plazo ha terminado. No se pueden enviar respuestas.", "error");
      return;
    }
    if (!state.name || !state.email) {
      openPlayerDialog(false);
      return;
    }
    const count = answeredCount();
    const missing = [];
    for (let i = 1; i <= TOTAL; i++) if (!state.answers[i]) missing.push(i);
    $("#submitLead").textContent = `Has respondido ${count} de ${TOTAL} fichas.`;
    const box = $("#submitMissingBox");
    if (missing.length) {
      box.hidden = false;
      const preview = missing.slice(0, 10).map(pad).join(", ");
      $("#submitMissingText").textContent =
        `Fichas ${preview}${missing.length > 10 ? "…" : ""}. Si las envías así, esas fichas quedarán sin respuesta.`;
    } else {
      box.hidden = true;
    }
    $("#submitDialog").showModal();
  }

  async function submitAnswers() {
    if (isClosed()) {
      toast("El plazo ha terminado.", "error");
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
        throw new Error("Supabase no está configurado todavía.");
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
        throw new Error(detail || `Error ${res.status}`);
      }
      state.submittedAt = new Date().toISOString();
      save();
      $("#submitDialog").close();
      showScreen("done");
      toast("Respuestas enviadas correctamente.");
    } catch (err) {
      console.error(err);
      toast("No se ha podido enviar: " + err.message, "error");
      $("#submitDialog").close();
      // En local o si falla la red, ofrecemos una copia para no perder el trabajo.
      if (!isConfigured()) {
        downloadBackup();
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Sí, enviar";
    }
  }

  function renderDone() {
    const count = answeredCount();
    $("#doneAnswered").textContent = count;
    $("#doneDate").textContent = state.submittedAt ? formatDateShort(state.submittedAt) : formatDateShort(new Date());
    $("#doneLead").textContent = isConfigured()
      ? "Tus respuestas han llegado a la organización. Ahora toca esperar al 18 de diciembre."
      : "Tus respuestas están guardadas en este dispositivo. La organización las revisará cuando esté configurado el envío.";
  }

  function formatDate(value) {
    const d = new Date(value);
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  }

  function formatDateShort(value) {
    const d = new Date(value);
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  }

  /* ------------------------------ jugador ------------------------------ */
  let editPlayerMode = false;

  function openPlayerDialog(edit) {
    editPlayerMode = Boolean(edit);
    $("#playerDialogTitle").textContent = edit ? "Tus datos" : "¿Cómo te llamas?";
    $("#playerName").value = state.name || "";
    $("#playerEmail").value = state.email || "";
    $("#playerConsent").checked = Boolean(state.consent);
    $("#btnPlayerSave").innerHTML = edit
      ? 'Guardar cambios <svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg>'
      : 'Guardar y empezar <svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg>';
    ["nameError", "emailError", "consentError"].forEach((id) => ($("#" + id).hidden = true));
    $("#playerName").classList.remove("invalid");
    $("#playerEmail").classList.remove("invalid");
    $("#playerDialog").showModal();
    setTimeout(() => $("#playerName").focus(), 50);
  }

  function savePlayer(e) {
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

    state.name = name;
    state.email = email;
    state.consent = consent;
    save();
    $("#playerDialog").close();
    if (editPlayerMode) {
      renderReview();
      toast("Datos guardados");
    } else {
      showScreen("game");
    }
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
    a.download = `zein-da-zein-respuestas-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Copia descargada");
  }

  function restoreBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || typeof data.answers !== "object") throw new Error("Archivo no válido");
        state.answers = data.answers;
        if (data.peopleClues && typeof data.peopleClues === "object") state.peopleClues = data.peopleClues;
        if (data.name) state.name = data.name;
        if (data.email) state.email = data.email;
        if (data.clientId) state.clientId = data.clientId;
        if (data.current) state.current = Math.min(Math.max(Number(data.current), 1), TOTAL);
        save();
        renderReview();
        toast("Copia cargada correctamente");
      } catch (e) {
        toast("No se ha podido leer el archivo.", "error");
      }
    };
    reader.readAsText(file);
  }

  /* ------------------------------ tablero ------------------------------ */
  let peopleSearch = "";

  function openPeople(contextCard) {
    peopleContextCard = contextCard ? Number(contextCard) : null;
    showScreen("people");
  }

  function filterOptionLabel(dim, value) {
    if (dim.key === "status") return value === "respondida" ? "Respondida" : "Sin responder";
    if (dim.key === "adult") return value === "BAI" ? "Bai" : value === "EZ" ? "Ez" : value;
    if (dim.key === "eyes") return value ? value.charAt(0) + value.slice(1).toLowerCase() : "";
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
            ${searchable ? `<input class="filter-search" type="search" placeholder="Buscar ${dim.label.toLowerCase()}…" data-search="${dim.key}">` : ""}
            <div class="filter-options">
              ${opts.map((value) => `
                <label class="filter-option" data-text="${escapeHtml(normalize(filterOptionLabel(dim, value)))}">
                  <input type="checkbox" data-filter-dim="${dim.key}" value="${escapeHtml(value)}">
                  <span>${escapeHtml(filterOptionLabel(dim, value))}</span>
                </label>`).join("")}
            </div>
            <button class="filter-clear" type="button" data-clear-dim="${dim.key}">Quitar selección</button>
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
    $("#btnViewGrid").classList.toggle("active", boardView === "grid");
    $("#btnViewTable").classList.toggle("active", boardView === "table");
    $("#btnViewMatch").classList.toggle("active", boardView === "match");
    renderBoardResults();
  }

  function renderBoardResults() {
    const cards = filteredCards();
    $("#boardCount").textContent = cards.length;
    $("#boardEmpty").hidden = cards.length > 0;
    $("#boardGrid").hidden = boardView !== "grid" || cards.length === 0;
    $("#boardTableWrap").hidden = boardView !== "table" || cards.length === 0;
    $("#matchBoard").hidden = boardView !== "match" || cards.length === 0;

    if (boardView === "grid") {
      $("#boardGrid").innerHTML = cards.map(boardCardHtml).join("");
    } else if (boardView === "table") {
      renderBoardTable(cards);
    } else {
      renderMatchBoard(cards);
    }

    const active = hasActiveFilters();
    $("#btnBoardReset").hidden = !active;
    $("#btnClearFilters").disabled = !active;
    $("#boardFilterSummary").textContent = active
      ? `${activeFilterCount()} filtro${activeFilterCount() === 1 ? "" : "s"} activo${activeFilterCount() === 1 ? "" : "s"}`
      : "Sin filtros: se ven las 73 fichas.";
    renderActiveFilters();
    updateFilterCounts();
  }

  function boardCardHtml(card) {
    const person = state.answers[card.number]
      ? participantsByNumber.get(Number(state.answers[card.number]))
      : null;
    const eye = card.eyes ? card.eyes.charAt(0) + card.eyes.slice(1).toLowerCase() : "";
    const tags = [
      card.schoolTown || "Sin pueblo",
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
          <span class="board-card-school">${escapeHtml(card.schoolBase)}</span>
          <div class="board-card-tags">${tags.slice(0, 4).map((t) => `<span>${escapeHtml(t)}</span>`).join("")}</div>
          <div class="board-card-answer">
            ${person
              ? `<img src="${person.photo}" alt=""><span>${escapeHtml(person.name)}</span>`
              : `<span class="muted">Sin responder</span>`}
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
    if (key === "neska") return card.shoeNote ? "Sí" : "No";
    return card[key] || "";
  }

  function renderBoardTable(cards) {
    const cols = [
      { key: "number", label: "Ficha" },
      { key: "schoolBase", label: "Escuela" },
      { key: "schoolTown", label: "Pueblo" },
      { key: "adult", label: "Mayoría" },
      { key: "shoe", label: "Talla" },
      { key: "neska", label: "Neska" },
      { key: "eyes", label: "Ojos" },
      { key: "hobby", label: "Afición" },
      { key: "building", label: "Edificio" },
      { key: "answer", label: "Respuesta" },
      { key: "status", label: "Estado" },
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
            <td>${escapeHtml(card.schoolBase)}</td>
            <td>${escapeHtml(card.schoolTown || "Sin pueblo")}</td>
            <td>${card.adult === "BAI" ? "Bai" : "Ez"}</td>
            <td>${escapeHtml(card.shoe)}${card.shoeNote ? ' <span class="mini-tag">neska</span>' : ""}</td>
            <td>${card.shoeNote ? "Sí" : "No"}</td>
            <td>${escapeHtml(eye)}</td>
            <td class="td-long">${escapeHtml(card.hobby)}</td>
            <td>${escapeHtml(card.building)}</td>
            <td>${person ? `<span class="table-person"><img src="${person.photo}" alt="">${escapeHtml(person.name)}</span>` : '<span class="muted">—</span>'}</td>
            <td><span class="status-pill${person ? " done" : ""}">${person ? "Respondida" : "Sin responder"}</span></td>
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

  function renderMatchBoard(cards) {
    if (matchCardNumber && !cards.some((c) => c.number === matchCardNumber)) {
      matchCardNumber = null;
      matchPersonNumber = null;
    }
    const selectedCard = matchCardNumber ? cardsByNumber.get(matchCardNumber) : null;

    $("#matchCardsCount").textContent = cards.length;
    $("#matchCardsGrid").innerHTML = cards
      .map((card) => {
        const person = state.answers[card.number]
          ? participantsByNumber.get(Number(state.answers[card.number]))
          : null;
        const selected = matchCardNumber === card.number;
        return `
          <button type="button" class="match-card${selected ? " selected" : ""}${person ? " answered" : ""}" data-match-card="${card.number}">
            <img src="${card.avatar}" alt="" loading="lazy">
            <span class="match-card-num">${pad(card.number)}</span>
            <strong>${escapeHtml(card.character)}</strong>
            <span>${escapeHtml(card.schoolBase)}${card.schoolTown ? " · " + escapeHtml(card.schoolTown) : ""}</span>
            <div class="match-card-answer">
              ${person ? `<img src="${person.photo}" alt=""><span>${escapeHtml(person.name)}</span>` : '<span class="empty">Sin emparejar</span>'}
            </div>
          </button>`;
      })
      .join("");

    const searchInput = $("#matchPeopleSearch");
    if (document.activeElement !== searchInput) searchInput.value = matchPeopleSearch;
    $("#matchCompatibleOnly").checked = matchCompatibleOnly;

    let faces = DATA.participants.map((p) => ({
      p,
      info: personClues(p.number),
      cmp: selectedCard ? comparePersonCard(p.number, selectedCard) : null,
      compatible: faceCompatible(p.number),
      assigned: cardsForPerson(p.number),
    }));

    const q = normalize(matchPeopleSearch);
    if (q) faces = faces.filter((x) => normalize(x.p.name).includes(q) || String(x.p.number).includes(q));
    if (matchCompatibleOnly && hasActiveFilters()) faces = faces.filter((x) => x.compatible);

    if (selectedCard) {
      faces.sort(
        (a, b) =>
          b.cmp.matches - a.cmp.matches ||
          b.cmp.known - a.cmp.known ||
          a.p.number - b.p.number
      );
    } else {
      faces.sort((a, b) => Number(b.compatible) - Number(a.compatible) || a.p.number - b.p.number);
    }

    if (matchPersonNumber && !faces.some((x) => x.p.number === matchPersonNumber)) {
      matchPersonNumber = null;
    }

    $("#matchFacesCount").textContent = faces.length;
    $("#matchFacesGrid").innerHTML = faces
      .map((x) => {
        const selected = matchPersonNumber === x.p.number;
        const assigned = x.assigned.length
          ? `Ficha ${x.assigned.map((c) => c.number).join(", ")}`
          : x.info.source === "manual"
            ? "Con pistas"
            : selectedCard
              ? ""
              : "Sin pistas";
        const score = x.cmp
          ? x.cmp.known
            ? `<span class="match-face-score ${matchScoreClass(x.cmp)}">${x.cmp.matches}/${x.cmp.total}</span>`
            : '<span class="match-face-score none">sin pistas</span>'
          : "";
        return `
          <button type="button" class="match-face${selected ? " selected" : ""}${x.compatible ? "" : " conflict"}" data-match-person="${x.p.number}">
            <img src="${x.p.photo}" alt="Foto de ${escapeHtml(x.p.name)}" loading="lazy">
            <span class="match-face-num">${pad(x.p.number)}</span>
            <strong>${escapeHtml(x.p.name)}</strong>
            <small>${escapeHtml(assigned)}</small>
            ${score}
          </button>`;
      })
      .join("");

    $("#matchContext").textContent = selectedCard
      ? `Ficha ${pad(selectedCard.number)} · ${selectedCard.character}: elige una cara. ${faces.length} caras visibles.`
      : "Elige una ficha de la izquierda para empezar.";
    renderMatchBar(selectedCard);
  }

  function renderMatchBar(card) {
    const bar = $("#matchPairBar");
    if (!matchPersonNumber) {
      bar.hidden = true;
      return;
    }
    const person = participantsByNumber.get(matchPersonNumber);
    if (!person) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const pairButton = $("#btnPair");
    pairButton.disabled = !card;
    if (!card) {
      $("#matchPairInfo").innerHTML = `
        <span>Cara: ${escapeHtml(person.name)}</span>
        <small>Elige una ficha para emparejar o edita sus pistas.</small>`;
      return;
    }
    const cmp = comparePersonCard(person.number, card);
    const detail = cmp.known
      ? `${cmp.matches}/${cmp.total} pistas coinciden · ${cmp.known} con dato`
      : "Sin pistas guardadas para comparar";
    $("#matchPairInfo").innerHTML = `
      <span>Ficha ${pad(card.number)} · ${escapeHtml(card.character)} <b class="pair-arrow">↔</b> ${escapeHtml(person.name)}</span>
      <small>${detail}</small>`;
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

  /* ------------------------------ caras ------------------------------ */
  function renderPeople() {
    const q = normalize(peopleSearch);
    const input = $("#peopleSearch");
    if (document.activeElement !== input) input.value = peopleSearch;

    const list = DATA.participants.filter(
      (p) => !q || normalize(p.name).includes(q) || String(p.number).includes(q)
    );
    $("#peopleEmpty").hidden = list.length > 0;
    $("#peopleContext").hidden = !peopleContextCard;
    if (peopleContextCard) {
      const card = cardsByNumber.get(peopleContextCard);
      $("#peopleContextText").textContent = `Eligiendo cara para la ficha ${card.number} · ${card.character}`;
    }

    $("#peopleGrid").innerHTML = list
      .map((p) => {
        const cards = cardsForPerson(p.number);
        const manual =
          state.peopleClues[p.number] &&
          Object.values(state.peopleClues[p.number]).some((v) => String(v || "").trim());
        const badges = [];
        if (cards.length) badges.push(cards.length === 1 ? `Ficha ${cards[0].number}` : `${cards.length} fichas`);
        if (manual) badges.push("Pistas");
        return `
          <button type="button" class="person-card${Number(state.answers[state.current]) === p.number ? " selected" : ""}" data-person="${p.number}">
            <div class="person-photo">
              <img src="${p.photo}" alt="Foto de ${escapeHtml(p.name)}" loading="lazy">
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
    $("#personDialogPhoto").alt = `Foto de ${person.name}`;
    $("#personDialogNumber").textContent = `Nº ${person.number}`;
    $("#personDialogName").textContent = person.name;

    const info = personClues(person.number);
    const extra = info.cards.length > 1 ? ` · ${info.cards.length} fichas asignadas` : "";
    $("#personDialogMeta").textContent = `${clueSourceLabel(info)}${extra}. Foto facilitada por la organización.`;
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
      assign.textContent = `Asignar a la ficha ${card.number} · ${card.character}`;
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
      toast(`${person.name} se ha movido desde la ficha ${movedFrom.join(", ")}`, "error");
    } else {
      toast(`Ficha ${cardNumber} → ${person.name}`);
    }
  }

  /* ------------------------------ comparar ------------------------------ */
  function cardClueDisplay(card, dim) {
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

    $("#compareCardSummary").innerHTML = `
      <div class="compare-target">
        <img src="${card.avatar}" alt="">
        <div class="compare-target-title"><span>Ficha ${pad(card.number)}</span><strong>${escapeHtml(card.character)}</strong></div>
        <div class="compare-target-clues">
          ${CLUE_DIMS.map((dim) => `<span><b>${dim.label}</b>${escapeHtml(cardClueDisplay(card, dim))}</span>`).join("")}
        </div>
      </div>`;

    $("#compareTableHead").innerHTML = `<tr><th>Participante</th>${CLUE_DIMS.map(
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
            <td class="cmp-score"><strong>${cmp.matches}/${cmp.total}</strong><small>${cmp.known} con dato</small></td>
            <td class="cmp-actions">
              <button class="btn-mini" type="button" data-edit-clues="${p.number}">Pistas</button>
              <button class="btn-mini primary" type="button" data-assign-to="${p.number}">Asignar</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  /* ------------------------------ pistas manuales ------------------------------ */
  function fillClueSelect(id, values, current, emptyLabel) {
    const select = document.getElementById(id);
    select.innerHTML =
      `<option value="">${emptyLabel}</option>` +
      values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
    select.value = current || "";
  }

  function openCluesDialog(number) {
    const person = participantsByNumber.get(Number(number));
    if (!person) return;
    cluesPersonNumber = Number(number);
    const info = personClues(person.number);

    $("#cluesPersonHead").innerHTML = `
      <img src="${person.photo}" alt="">
      <div><strong>${escapeHtml(person.name)}</strong><span>Nº ${person.number} · ${escapeHtml(
        clueSourceLabel(info)
      )}</span></div>`;

    fillClueSelect("clueSchool", dimOptions(CLUE_DIMS[0]), info.values.school, "— Sin dato —");
    fillClueSelect("clueTown", dimOptions(CLUE_DIMS[1]), info.values.town, "— Sin dato —");
    fillClueSelect("clueAdult", ["BAI", "EZ"], info.values.adult, "— Sin dato —");
    fillClueSelect("clueShoe", ["<40", "41-43", ">43"], info.values.shoe, "— Sin dato —");
    fillClueSelect("clueNeska", ["Sí", "No"], info.values.neska, "— Sin dato —");
    fillClueSelect("clueEyes", dimOptions(CLUE_DIMS[5]), info.values.eyes, "— Sin dato —");
    fillClueSelect("clueBuilding", dimOptions(CLUE_DIMS[7]), info.values.building, "— Sin dato —");

    $("#clueHobby").value = info.values.hobby || "";
    $("#hobbyOptions").innerHTML = uniqueValues(DATA.cards.map((c) => c.hobby))
      .map((h) => `<option value="${escapeHtml(h)}"></option>`)
      .join("");

    const copy = $("#btnCopyCardClues");
    copy.hidden = !info.cards.length;
    copy.textContent = info.cards.length ? `Copiar de la ficha ${info.cards[0].number}` : "Copiar de su ficha";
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
    toast(hasAny ? "Pistas guardadas" : "Pistas borradas");
  }

  function deleteClues() {
    if (!cluesPersonNumber) return;
    delete state.peopleClues[cluesPersonNumber];
    save();
    $("#cluesDialog").close();
    refreshAfterCluesChange();
    toast("Pistas borradas");
  }

  function copyCardClues() {
    if (!cluesPersonNumber) return;
    const info = personClues(cluesPersonNumber);
    if (!info.cards.length) return;
    const values = cluesFromCard(info.cards[0]);
    fillClueSelect("clueSchool", dimOptions(CLUE_DIMS[0]), values.school, "— Sin dato —");
    fillClueSelect("clueTown", dimOptions(CLUE_DIMS[1]), values.town, "— Sin dato —");
    fillClueSelect("clueAdult", ["BAI", "EZ"], values.adult, "— Sin dato —");
    fillClueSelect("clueShoe", ["<40", "41-43", ">43"], values.shoe, "— Sin dato —");
    fillClueSelect("clueNeska", ["Sí", "No"], values.neska, "— Sin dato —");
    fillClueSelect("clueEyes", dimOptions(CLUE_DIMS[5]), values.eyes, "— Sin dato —");
    fillClueSelect("clueBuilding", dimOptions(CLUE_DIMS[7]), values.building, "— Sin dato —");
    $("#clueHobby").value = values.hobby || "";
    toast("Pistas copiadas. Pulsa «Guardar pistas».");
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
    $("#btnClearFilters").addEventListener("click", clearBoardFilters);
    $("#btnBoardReset").addEventListener("click", clearBoardFilters);
    $("#btnEmptyClear").addEventListener("click", clearBoardFilters);

    $("#filterBar").addEventListener("change", (e) => {
      const cb = e.target.closest("input[data-filter-dim]");
      if (cb) setFilter(cb.dataset.filterDim, cb.value, cb.checked);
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
        delete boardFilters[clear.dataset.clearDim];
        renderBoardResults();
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
    $("#matchCardsGrid").addEventListener("click", (e) => {
      const card = e.target.closest("[data-match-card]");
      if (!card) return;
      matchCardNumber = Number(card.dataset.matchCard);
      renderMatchBoard(filteredCards());
    });
    $("#matchFacesGrid").addEventListener("click", (e) => {
      const face = e.target.closest("[data-match-person]");
      if (!face) return;
      matchPersonNumber = Number(face.dataset.matchPerson);
      renderMatchBoard(filteredCards());
    });
    $("#matchCompatibleOnly").addEventListener("change", (e) => {
      matchCompatibleOnly = e.target.checked;
      renderMatchBoard(filteredCards());
    });
    $("#matchPeopleSearch").addEventListener("input", (e) => {
      matchPeopleSearch = e.target.value;
      renderMatchBoard(filteredCards());
    });
    $("#btnPair").addEventListener("click", () => {
      if (!matchCardNumber || !matchPersonNumber) return;
      assignPerson(matchPersonNumber, matchCardNumber, true);
      matchCardNumber = null;
      matchPersonNumber = null;
      renderBoardResults();
    });
    $("#btnPairClues").addEventListener("click", () => {
      if (matchPersonNumber) openCluesDialog(matchPersonNumber);
    });
    $("#btnPairCancel").addEventListener("click", () => {
      matchCardNumber = null;
      matchPersonNumber = null;
      renderBoardResults();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".filter")) $$("#filterBar details").forEach((d) => (d.open = false));
    });

    // Caras
    $("#peopleSearch").addEventListener("input", (e) => {
      peopleSearch = e.target.value;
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
      $("#clueNeska").value = e.target.value === "<40" ? "Sí" : e.target.value ? "No" : "";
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

  function init() {
    bind();
    renderHome();
    if (location.hash === "#jugar" && state.name) {
      showScreen("game");
    } else if (location.hash === "#respuestas" && state.name) {
      showScreen("review");
    } else {
      showScreen("home");
    }
  }

  init();
})();
