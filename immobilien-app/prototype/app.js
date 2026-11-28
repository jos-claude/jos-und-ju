// Prototyp Etappe 1 – reine Browser-App ohne Server.
// Daten: Beispieldaten, Änderungen bleiben nur in diesem Browser (localStorage).
(function () {
  "use strict";

  const STORAGE_KEY = "immo-prototype-v1";
  const app = document.getElementById("app");

  // ---------- Daten ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* Speicher nicht verfügbar – Beispieldaten verwenden */ }
    return JSON.parse(JSON.stringify(window.SAMPLE_DATA));
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignorieren */ }
  }
  let state = loadState();

  // ---------- Hilfen ----------
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function findProperty(id) { return state.properties.find(p => p.id === id); }
  function openCount(p) { return p.bookings.filter(x => x.status === "open").length; }

  function houseSvg(kind) {
    // Einfaches Haus-Symbol; Mehrfamilienhaus mit mehr Fenstern.
    const windows = kind === "multi_family"
      ? '<rect x="38" y="62" width="16" height="14"/><rect x="62" y="62" width="16" height="14"/><rect x="86" y="62" width="16" height="14"/><rect x="38" y="84" width="16" height="14"/><rect x="86" y="84" width="16" height="14"/>'
      : '<rect x="38" y="66" width="18" height="16"/><rect x="84" y="66" width="18" height="16"/>';
    return `<svg viewBox="0 0 140 120" aria-hidden="true">
      <polygon points="70,8 8,56 132,56" fill="var(--roof)"/>
      <rect x="22" y="54" width="96" height="58" fill="var(--wall)" stroke="var(--text)" stroke-width="2"/>
      <g fill="var(--primary)">${windows}</g>
      <rect x="62" y="84" width="16" height="28" fill="var(--roof)"/>
    </svg>`;
  }

  // ---------- Ansichten ----------
  function viewHome() {
    const cards = state.properties.map(p => {
      const open = openCount(p);
      return `<a class="house-card" href="#objekt-${esc(p.id)}">
        ${houseSvg(p.kind)}
        <p class="house-name">${esc(p.name)}</p>
        <p class="house-addr">${esc(p.street)}<br>${esc(p.zip)} ${esc(p.city)}</p>
        ${open ? `<span class="house-open">${open} ${open === 1 ? "Buchung" : "Buchungen"} offen</span>` : ""}
      </a>`;
    }).join("");
    return `
      <h1>Meine Häuser</h1>
      <p class="lead">Tippen Sie auf ein Haus, um Einnahmen und Ausgaben zu sehen.</p>
      <div class="house-grid">
        ${cards}
        <a class="house-card add" href="#neu">
          <span class="add-plus" aria-hidden="true">+</span>
          <p class="house-name">Objekt hinzufügen</p>
          <p class="house-addr">Der Assistent fragt Schritt für Schritt.</p>
        </a>
      </div>`;
  }

  function viewProperty(id) {
    const p = findProperty(id);
    if (!p) return viewNotFound();
    return `<a class="back" href="#start">← Zur Übersicht</a>
      <h1>${esc(p.name)}</h1>
      <p class="lead">${esc(p.street)}, ${esc(p.zip)} ${esc(p.city)}</p>
      <p>Die Objektansicht folgt in Schritt 2.</p>`;
  }

  function viewSetup() {
    return `<a class="back" href="#start">← Zur Übersicht</a>
      <h1>Objekt hinzufügen</h1>
      <p>Der Einrichtungs-Assistent folgt in Schritt 3.</p>`;
  }

  function viewNotFound() {
    return `<h1>Seite nicht gefunden</h1><p><a class="btn" href="#start">Zur Übersicht</a></p>`;
  }

  // ---------- Router ----------
  function route() {
    // Adressen: #start, #objekt-<id>, #neu (nur Buchstaben, Ziffern, Bindestriche)
    const h = location.hash.replace(/^#/, "");
    let html;
    if (!h || h === "start") html = viewHome();
    else if (h.startsWith("objekt-")) html = viewProperty(h.slice(7));
    else if (h === "neu") html = viewSetup();
    else html = viewNotFound();
    app.innerHTML = html;
    app.focus();
    window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", route);
  route();

  // Für spätere Schritte erreichbar machen
  window.ImmoApp = { get state() { return state; }, saveState, route };
})();
