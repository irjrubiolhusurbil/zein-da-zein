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

  function defaultState() {
    return {
      name: "",
      email: "",
      consent: false,
      answers: {},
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
  function selectParticipant(number) {
    state.answers[state.current] = Number(number);
    save();
    closeCombo();
    renderGame();
    const p = participantsByNumber.get(Number(number));
    toast(`Ficha ${state.current} → ${p ? p.name : number}`);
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
