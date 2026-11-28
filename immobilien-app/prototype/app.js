// Prototyp Etappe 1 – reine Browser-App ohne Server.
// Daten: Beispieldaten, Änderungen bleiben nur in diesem Browser (localStorage).
(function () {
  "use strict";

  const STORAGE_KEY = "immo-prototype-v1";
  const app = document.getElementById("app");

  // ---------- Kategorien ----------
  // type: income | expense. deductible=false: zählt nicht als Werbungskosten (z. B. Tilgung).
  const CATEGORIES = {
    rent:            { label: "Miete", type: "income" },
    operating_costs: { label: "Nebenkosten-Vorauszahlung (Umlagen)", type: "income" },
    loan_interest:   { label: "Schuldzinsen", type: "expense" },
    loan_repayment:  { label: "Tilgung", type: "expense", deductible: false,
                       note: "Tilgung ist nicht absetzbar. Nur die Zinsen zählen." },
    loan_rate:       { label: "Darlehensrate (noch aufteilen)", type: "expense", deductible: false,
                       note: "Beim Bestätigen wird die Rate in Zinsen (absetzbar) und Tilgung aufgeteilt." },
    repairs:         { label: "Reparaturen (Erhaltungsaufwand)", type: "expense" },
    maintenance:     { label: "Garten, Hausmeister, Reinigung", type: "expense" },
    utilities:       { label: "Strom, Wasser, Gas", type: "expense" },
    insurance:       { label: "Versicherungen", type: "expense" },
    property_tax:    { label: "Grundsteuer", type: "expense" },
    administration:  { label: "Hausgeld, Verwaltung", type: "expense" }
  };
  const LABELS = {
    kind: { apartment: "Wohnung", house: "Haus", multi_family: "Mehrfamilienhaus" },
    ownership: { sole: "Allein", joint: "Gemeinsam (Bruchteil)", gbr: "GbR" },
    acquisition: { purchase: "Kauf", inheritance: "Erbe", gift: "Schenkung" },
    buildingAge: { old: "Altbau", new: "Neubau" },
    usage: { rented: "Vollständig vermietet", partly_rented: "Teilweise vermietet" },
    landShareSource: { estimate: "Schätzung", appraisal: "Gutachten", contract: "Kaufvertrag" }
  };
  function cat(b) { return CATEGORIES[b.category] || { label: b.category, type: b.amount >= 0 ? "income" : "expense" }; }
  function isDeductible(b) { return cat(b).type === "expense" && cat(b).deductible !== false; }

  // ---------- Daten ----------
  function freshSample() { return JSON.parse(JSON.stringify(window.SAMPLE_DATA)); }
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* Speicher nicht verfügbar – Beispieldaten verwenden */ }
    return freshSample();
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignorieren */ }
  }
  // Zwei Betriebsarten: Server (window.IMMO_API, Daten in der Datenbank) oder Prototyp (Browser-Speicher)
  const API = !!window.IMMO_API;
  let loading = API;
  let loadError = "";
  let needLogin = false;
  let loginError = "";
  let currentUser = null;
  // Import-Seite: letztes Ergebnis und Liste der noch nicht zugeordneten Umsätze
  let importView = { busy: false, result: null, error: "", transactions: null, ignored: null, flash: "" };
  let rulesView = { rules: null, error: "", confirmDelete: null };
  let txView = { error: "", busy: false };
  let state = API ? { taxYear: 2025, properties: [], log: [] } : loadState();
  if (!state.log) state.log = [];

  async function api(method, url, body) {
    const res = await fetch(url, {
      method, headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined, credentials: "same-origin"
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== "/api/login") { needLogin = true; currentUser = null; }
    if (!res.ok) { const e = new Error(data.error || `Fehler ${res.status}`); e.status = res.status; throw e; }
    return data;
  }
  async function reload() {
    try {
      if (!currentUser) currentUser = (await api("GET", "/api/me")).user;
      state = await api("GET", "/api/state"); loadError = ""; needLogin = false;
    } catch (e) {
      if (e.status !== 401) loadError = "Die Daten konnten nicht geladen werden: " + e.message;
    }
    loading = false;
    updateChrome();
    route();
  }
  // Kopf- und Fußzeile an die Betriebsart anpassen
  function updateChrome() {
    const badge = document.getElementById("demo-badge");
    const logout = document.getElementById("logout-btn");
    const foot = document.getElementById("footnote");
    if (badge) badge.hidden = API;
    if (logout) logout.hidden = !(API && currentUser);
    if (foot && API) foot.textContent = "Keine Steuerberatung. Ergebnisse bitte vom Steuerberater prüfen lassen.";
  }
  // ---------- Bearbeiten / Löschen (Server oder Browser) ----------
  const INCOME_CATS = ["rent", "operating_costs"];
  function findBooking(id) {
    for (const p of state.properties) { const b = p.bookings.find(x => x.id === id); if (b) return { p, b }; }
    return null;
  }
  function localValidate(input) {
    if (!CATEGORIES[input.category] || input.category === "loan_rate") throw new Error("Bitte eine Art auswählen.");
    if (!Number.isInteger(input.amount) || input.amount <= 0) throw new Error("Bitte einen Betrag größer als 0 eingeben.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date || "")) throw new Error("Bitte ein gültiges Datum eingeben.");
    if (!String(input.text || "").trim()) throw new Error("Bitte eine kurze Beschreibung eingeben.");
    if (!["cash", "bank"].includes(input.payment)) throw new Error("Bitte angeben, ob bar oder per Überweisung bezahlt wurde.");
    return { ...input, source: input.payment === "cash" ? "Von Hand (bar)" : "Von Hand (Überweisung)", amount: INCOME_CATS.includes(input.category) ? input.amount : -input.amount, text: input.text.trim(), counterparty: (input.counterparty || "").trim() };
  }
  function localLog(propertyId, action, text) {
    state.log.push({ propertyId, action, text, amount: 0, when: new Date().toLocaleString("de-DE"), at: new Date().toISOString() });
  }
  async function updateProperty(p) {
    if (API) { await api("PUT", `/api/properties/${encodeURIComponent(p.id)}`, p); return reload(); }
    const old = findProperty(p.id);
    Object.assign(old, { ...p, bookings: old.bookings });
    localLog(p.id, "updated", "Objekt bearbeitet"); saveState();
  }
  async function deleteProperty(id) {
    if (API) { await api("DELETE", `/api/properties/${encodeURIComponent(id)}`); return reload(); }
    state.properties = state.properties.filter(p => p.id !== id);
    localLog(id, "deleted", "Objekt gelöscht"); saveState();
  }
  async function createBooking(propertyId, input) {
    if (API) { await api("POST", `/api/properties/${encodeURIComponent(propertyId)}/bookings`, input); return reload(); }
    const v = localValidate(input);
    findProperty(propertyId).bookings.push({ id: "b" + Date.now().toString(36), ...v, status: "confirmed" });
    localLog(propertyId, "created", "Buchung von Hand"); saveState();
  }
  async function updateBooking(id, input) {
    if (API) { await api("PUT", `/api/bookings/${encodeURIComponent(id)}`, input); return reload(); }
    const { p, b } = findBooking(id);
    const v = localValidate(input);
    if (!String(b.source || "").startsWith("Von Hand")) delete v.source; // Herkunft bleibt
    Object.assign(b, v);
    localLog(p.id, "updated", "Buchung bearbeitet"); saveState();
  }
  async function deleteBooking(id) {
    if (API) { await api("DELETE", `/api/bookings/${encodeURIComponent(id)}`); importView.transactions = null; return reload(); }
    const { p } = findBooking(id);
    p.bookings = p.bookings.filter(b => b.id !== id);
    localLog(p.id, "deleted", "Buchung gelöscht"); saveState();
  }

  // Neues Objekt speichern; gibt die ID zurück
  async function addProperty(p) {
    if (API) { const r = await api("POST", "/api/properties", p); await reload(); return r.id; }
    state.properties.push(p);
    saveState();
    return p.id;
  }

  // ---------- Hilfen ----------
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  const euroFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
  function euro(cents) { return euroFmt.format(cents / 100); }
  function dateDe(iso) { const [y, m, d] = String(iso).split("-"); return d && m && y ? esc(`${d}.${m}.${y}`) : esc(iso); }
  function findProperty(id) { return state.properties.find(p => p.id === id); }
  function inYear(b) { return String(b.date).startsWith(String(state.taxYear)); }
  function openBookings(p) { return p.bookings.filter(x => x.status === "open"); }
  function openCount(p) { return openBookings(p).length; }
  function sum(list) { return list.reduce((a, b) => a + b.amount, 0); }

  function totals(p) {
    const confirmed = p.bookings.filter(b => b.status === "confirmed" && inYear(b));
    const income = sum(confirmed.filter(b => cat(b).type === "income"));
    const expense = -sum(confirmed.filter(isDeductible)) || 0;
    return { income, expense, result: income - expense };
  }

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

  function backLink(href, text) { return `<a class="back" href="${href}">← ${text}</a>`; }

  // ---------- AfA-Anzeige (Rechenweg sichtbar, Unsicheres gelb) ----------
  function afaBox(p) {
    const r = window.Afa.calc(p, state.taxYear);
    const bought = p.acquisition === "purchase";
    const row = (k, v, cls) => `<dt>${k}</dt><dd class="${cls || ""}">${v}</dd>`;
    const missing = r.missing.length
      ? `<p class="wiz-error">Für die AfA fehlt noch: ${r.missing.map(esc).join(", ")}.</p>` : "";
    const checks = r.checks.length
      ? `<ul class="check-list">${r.checks.map(c => `<li><span class="check-tag">bitte prüfen</span> ${esc(c)}</li>`).join("")}</ul>` : "";
    return `<section class="afa-box">
      <h2>Abschreibung (AfA) ${esc(state.taxYear)}</h2>
      <dl class="calc">
        ${row(bought ? "Kaufpreis + Nebenkosten" : "Kosten des Vorbesitzers", euro(r.cost))}
        ${row(`− Grund und Boden (${esc(r.landShare)}&nbsp;%)`, euro(r.cost - r.basis))}
        ${row("= Wert des Gebäudes", euro(r.basis), "sum")}
        ${row("AfA-Satz", r.rate ? `${String(r.rate.percent).replace(".", ",")}&nbsp;%` : "–")}
        ${r.rate ? `<dd class="calc-why">${esc(r.rate.reason)}</dd>` : ""}
        ${row("AfA pro Jahr", euro(r.yearly))}
        ${row(`AfA ${esc(state.taxYear)}${r.months < 12 ? ` (${r.months} Monate)` : ""}`, euro(r.thisYear), "sum")}
        ${r.ownShare < 100 ? row(`Ihr Anteil (${esc(r.ownShare)}&nbsp;%)`, euro(r.thisYearOwn)) : ""}
      </dl>
      ${missing}${checks}
    </section>`;
  }

  function wizardCtx() {
    return { state, addProperty, updateProperty, route, esc, euro, dateDe, LABELS, afaBox,
             backLink: backLink("#start", "Zur Übersicht") };
  }

  // ---------- Startseite ----------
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
        ${(() => {
          const c = window.Checks.computeChecks(state, window.Afa);
          const red = c.filter(x => x.level === "red").length;
          return `<a class="house-card add check-card" href="#pruefliste">
            <span class="add-plus" aria-hidden="true">✓</span>
            <p class="house-name">Prüfliste</p>
            <p class="house-addr">${c.length ? `${c.length} ${c.length === 1 ? "Hinweis" : "Hinweise"}` : "Alles in Ordnung"}</p>
            ${red ? `<span class="house-open red">${red} bitte korrigieren</span>` : ""}
          </a>`;
        })()}
        ${API ? `<a class="house-card add" href="#import">
          <span class="add-plus" aria-hidden="true">⇩</span>
          <p class="house-name">Kontoauszug importieren</p>
          <p class="house-addr">Sparkasse: CSV oder CAMT</p>
        </a>` : ""}
        <a class="house-card add" href="#neu">
          <span class="add-plus" aria-hidden="true">+</span>
          <p class="house-name">Objekt hinzufügen</p>
          <p class="house-addr">Der Assistent fragt Schritt für Schritt.</p>
        </a>
      </div>
      ${API ? "" : `<div class="reset-box">
        <button class="btn secondary" data-action="ask-reset">Beispieldaten zurücksetzen</button>
      </div>`}`;
  }

  // ---------- Objekt: Übersicht ----------
  function viewProperty(p) {
    const t = totals(p);
    const r = window.Afa.calc(p, state.taxYear);
    const open = openCount(p);
    const id = esc(p.id);
    const afaUnsure = r.checks.length > 0 || !r.complete;
    const shareNote = p.ownershipShare < 100
      ? `<p class="hint">Beträge für das ganze Objekt. Ihr Anteil: ${esc(p.ownershipShare)}&nbsp;%.</p>` : "";
    return `${backLink("#start", "Zur Übersicht")}
      <h1>${esc(p.name)}</h1>
      <p class="lead">${esc(p.street)}, ${esc(p.zip)} ${esc(p.city)} · Jahr ${esc(state.taxYear)}</p>

      <div class="figures">
        <div class="figure"><span class="figure-label">Einnahmen</span><span class="figure-value income">${euro(t.income)}</span></div>
        <div class="figure"><span class="figure-label">Ausgaben (absetzbar)</span><span class="figure-value expense">${euro(t.expense)}</span></div>
        <div class="figure"><span class="figure-label">Abschreibung (AfA)${afaUnsure ? ` <span class="check-tag">bitte prüfen</span>` : ""}</span><span class="figure-value expense">${r.complete ? euro(r.thisYear) : "fehlt"}</span></div>
        <div class="figure"><span class="figure-label">Ergebnis nach AfA</span><span class="figure-value">${euro(t.result - (r.complete ? r.thisYear : 0))}</span></div>
      </div>
      <p class="hint">Es zählen nur bestätigte Buchungen. Rechenweg der AfA unter „Objektdaten“.</p>
      ${shareNote}

      ${open ? `<a class="open-banner" href="#objekt-${id}-offen">
          <strong>${open} ${open === 1 ? "Buchung ist" : "Buchungen sind"} noch offen</strong>
          <span>${open === 1 ? "Sie zählt" : "Sie zählen"} erst nach Ihrer Bestätigung. Jetzt prüfen →</span>
        </a>` : `<p class="all-done">✓ Alle Buchungen sind bestätigt.</p>`}

      <nav class="big-nav">
        <a class="nav-tile" href="#objekt-${id}-einnahmen"><span class="nav-icon income" aria-hidden="true">+</span>Einnahmen</a>
        <a class="nav-tile" href="#objekt-${id}-ausgaben"><span class="nav-icon expense" aria-hidden="true">−</span>Ausgaben</a>
        <a class="nav-tile" href="#objekt-${id}-buchen"><span class="nav-icon" aria-hidden="true">✎</span>Buchung eintragen</a>
        <a class="nav-tile" href="#objekt-${id}-daten"><span class="nav-icon" aria-hidden="true">i</span>Objektdaten</a>
      </nav>`;
  }

  // ---------- Objekt: Einnahmen / Ausgaben ----------
  function bookingRow(b) {
    const c = cat(b);
    const notDeductible = c.type === "expense" && c.deductible === false;
    return `<li><a class="booking tx-link${notDeductible ? " muted" : ""}" href="#buchung-${esc(b.id)}">
      <div class="booking-main">
        <span class="booking-text">${esc(b.text)}</span>
        <span class="booking-sub">${dateDe(b.date)} · ${esc(b.counterparty)}</span>
        ${notDeductible ? `<span class="tag">nicht absetzbar</span>` : ""}
      </div>
      <span class="booking-amount ${c.type}">${euro(Math.abs(b.amount))}</span>
    </a></li>`;
  }

  function viewList(p, type) {
    const list = p.bookings
      .filter(b => b.status === "confirmed" && inYear(b) && cat(b).type === type)
      .sort((a, b) => a.date.localeCompare(b.date));
    const groups = {};
    list.forEach(b => { (groups[b.category] = groups[b.category] || []).push(b); });
    const t = totals(p);
    const title = type === "income" ? "Einnahmen" : "Ausgaben";
    const total = type === "income" ? t.income : t.expense;
    const body = Object.keys(groups).map(k => {
      const items = groups[k];
      const c = cat(items[0]);
      return `<section class="group">
        <h2><span>${esc(c.label)}</span> <span class="group-sum">${euro(Math.abs(sum(items)))}</span></h2>
        ${c.note ? `<p class="hint">${esc(c.note)}</p>` : ""}
        <ul class="bookings">${items.map(bookingRow).join("")}</ul>
      </section>`;
    }).join("");
    const open = openBookings(p).filter(b => cat(b).type === type).length;
    return `${backLink(`#objekt-${esc(p.id)}`, esc(p.name))}
      <h1>${title} ${esc(state.taxYear)}</h1>
      <div class="total-line">Summe${type === "expense" ? " (absetzbar)" : ""}: <strong class="${type}">${euro(total)}</strong></div>
      ${body || `<p>Noch keine bestätigten ${title}.</p>`}
      ${open ? `<p class="hint">Dazu kommen ${open} offene ${open === 1 ? "Buchung" : "Buchungen"}, die noch nicht zählen. <a href="#objekt-${esc(p.id)}-offen">Jetzt prüfen</a></p>` : ""}`;
  }

  // ---------- Objekt: offene Buchungen bestätigen ----------
  function viewOpen(p) {
    const list = openBookings(p).sort((a, b) => a.date.localeCompare(b.date));
    const cards = list.map(b => {
      const c = cat(b);
      return `<li class="open-card">
        <div class="open-amount ${c.type}">${c.type === "income" ? "+" : "−"} ${euro(Math.abs(b.amount))}</div>
        <dl class="facts">
          <dt>Datum</dt><dd>${dateDe(b.date)}</dd>
          <dt>Text</dt><dd>${esc(b.text)}</dd>
          <dt>Von / An</dt><dd>${esc(b.counterparty)}</dd>
          <dt>Kategorie</dt><dd>${esc(c.label)}</dd>
          <dt>Herkunft</dt><dd>${esc(b.source)}</dd>
        </dl>
        ${b.category === "loan_rate" ? `<form class="split-form" data-id="${esc(b.id)}" novalidate>
            <label class="wiz-label" for="int-${esc(b.id)}">Davon Zinsen (aus dem Kontoauszug oder der Jahresbescheinigung der Bank)</label>
            <input class="wiz-input short" id="int-${esc(b.id)}" name="interest" inputmode="decimal" placeholder="z. B. 412,50">
            <p class="hint">Tilgung wird automatisch berechnet: Rate minus Zinsen.</p>
            <button type="submit" class="btn">✓ Stimmt, aufteilen</button>
          </form>`
          : `<button class="btn" data-action="confirm" data-id="${esc(b.id)}">✓ Stimmt</button>`}
        <a class="card-link" href="#buchung-${esc(b.id)}">Bearbeiten</a>
        ${API && b.transactionId ? `<button class="link-btn" data-action="unassign" data-id="${esc(b.id)}">Falsch zugeordnet – Zuordnung lösen</button>` : ""}
      </li>`;
    }).join("");
    const log = state.log.filter(e => e.propertyId === p.id && e.action === "confirmed").slice(-5).reverse();
    return `${backLink(`#objekt-${esc(p.id)}`, esc(p.name))}
      <h1>Offene Buchungen</h1>
      <p class="lead">Bitte jede Buchung prüfen. Erst nach „Stimmt“ zählt sie in den Summen.</p>
      ${cards ? `<ul class="open-list">${cards}</ul>` : `<p class="all-done">✓ Nichts mehr offen.</p>`}
      ${log.length ? `<section class="log"><h2>Zuletzt bestätigt</h2><ul>${log.map(e =>
        `<li>${esc(e.when)}: ${esc(e.text)} (${euro(Math.abs(e.amount))})</li>`).join("")}</ul></section>` : ""}`;
  }

  // ---------- Objekt: Stammdaten ----------
  function viewDetails(p) {
    const a = p.afa || {};
    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    const landCheck = a.landShareSource === "estimate" ? ` <span class="check-tag">bitte prüfen</span>` : "";
    const loans = (p.loans || []).length
      ? p.loans.map(l => `${esc(l.bank)}, Nr. ${esc(l.number)}${l.interestManual ? " (Zinsen manuell)" : ""}`).join("<br>")
      : "keine";
    const bought = p.acquisition === "purchase";
    return `${backLink(`#objekt-${esc(p.id)}`, esc(p.name))}
      <h1>Objektdaten</h1>
      <dl class="facts large">
        ${row("Art", esc(LABELS.kind[p.kind]))}
        ${row("Eigentum", `${esc(LABELS.ownership[p.ownership])}, Anteil ${esc(p.ownershipShare)}&nbsp;%`)}
        ${row("Erworben durch", esc(LABELS.acquisition[p.acquisition]))}
        ${row("Gebäude", `${esc(LABELS.buildingAge[p.buildingAge])}, Baujahr ${esc(a.buildYear)}`)}
        ${row("Nutzung", esc(LABELS.usage[p.usage]))}
        ${row(bought ? "Kaufdatum" : "Übergang am", dateDe(a.purchaseDate))}
        ${bought ? row("Kaufpreis", euro(a.purchasePrice)) + row("Kaufnebenkosten", euro(a.incidentalCosts)) : ""}
        ${row("Grund und Boden", `${esc(a.landSharePercent)}&nbsp;% (Quelle: ${esc(LABELS.landShareSource[a.landShareSource])})${landCheck}`)}
        ${row("Darlehen", loans)}
      </dl>
      ${afaBox(p)}
      <div class="wiz-actions">
        <a class="btn" href="#bearbeiten-${esc(p.id)}">Objekt bearbeiten</a>
      </div>
      <div class="danger-zone" id="danger-${esc(p.id)}">
        <button class="link-btn danger" data-action="ask-delete-property" data-id="${esc(p.id)}">Objekt löschen …</button>
      </div>`;
  }

  function viewSetup() { return window.Wizard.view(wizardCtx()); }
  function viewEditProperty(p) { return window.Wizard.view({ ...wizardCtx(), editProperty: p, backLink: backLink(`#objekt-${esc(p.id)}-daten`, "Zurück") }); }

  let bookingForm = { error: "", confirmDelete: false };
  function centsInput(c) { return c == null ? "" : (Math.abs(c) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function categoryOptions(selected, onlyType, allowRate) {
    const group = (type, label) => {
      const opts = Object.entries(CATEGORIES)
        .filter(([k, c]) => c.type === type && (k !== "loan_rate" || allowRate))
        .map(([k, c]) => `<option value="${k}" ${k === selected ? "selected" : ""}>${esc(c.label)}</option>`).join("");
      return `<optgroup label="${label}">${opts}</optgroup>`;
    };
    return `<option value="">Bitte wählen …</option>`
      + (onlyType !== "expense" ? group("income", "Einnahmen") : "")
      + (onlyType !== "income" ? group("expense", "Ausgaben") : "");
  }
  // b = vorhandene Buchung oder null (neu); p = Objekt
  function viewBookingForm(p, b) {
    const fromBank = !!(b && b.transactionId);
    const back = b ? (b.status === "open" ? `#objekt-${esc(p.id)}-offen` : `#objekt-${esc(p.id)}-${cat(b).type === "income" ? "einnahmen" : "ausgaben"}`) : `#objekt-${esc(p.id)}`;
    const lockType = fromBank ? (b.amount >= 0 ? "income" : "expense") : null;
    const f = bookingForm;
    return `${backLink(back, esc(p.name))}
      <h1>${b ? "Buchung bearbeiten" : "Buchung eintragen"}</h1>
      ${b ? `<p class="lead">${b.status === "confirmed" ? "Bestätigt" : "Offen"} · Herkunft: ${esc(b.source)}</p>`
          : `<p class="lead">Für ${esc(p.name)}. Von Hand eingetragene Buchungen gelten sofort als bestätigt.</p>`}
      <form id="booking-form" class="wiz-form" data-property="${esc(p.id)}" data-id="${b ? esc(b.id) : ""}" data-back="${back}" novalidate>
        <label class="wiz-label" for="bk-cat">Art</label>
        <select class="wiz-input" id="bk-cat" name="category">${categoryOptions(b ? b.category : "", lockType, b && b.category === "loan_rate")}</select>
        ${fromBank ? `<p class="hint">Datum und Betrag stammen aus dem Kontoauszug und können nicht geändert werden.</p>
          <dl class="facts"><dt>Datum</dt><dd>${dateDe(b.date)}</dd><dt>Betrag</dt><dd>${euro(b.amount)}</dd><dt>Von / An</dt><dd>${esc(b.counterparty)}</dd></dl>`
        : `<label class="wiz-label" for="bk-amount">Betrag in Euro (ohne Minus)</label>
          <input class="wiz-input short" id="bk-amount" name="amount" inputmode="decimal" value="${b ? centsInput(b.amount) : ""}" placeholder="z. B. 184,50">
          <label class="wiz-label" for="bk-date">Datum</label>
          <input class="wiz-input short" id="bk-date" name="date" type="date" value="${b ? esc(b.date) : ""}">
          <fieldset class="pay-choice"><legend class="wiz-label">Bezahlt per</legend>
            <label class="choice radio"><input type="radio" name="payment" value="cash" ${b && b.source === "Von Hand (bar)" ? "checked" : ""}>
              <span class="choice-label">Bar</span><span class="choice-sub">Kommt in keinem Kontoauszug vor</span></label>
            <label class="choice radio"><input type="radio" name="payment" value="bank" ${b && b.source === "Von Hand (Überweisung)" ? "checked" : ""}>
              <span class="choice-label">Überweisung</span><span class="choice-sub">oder Lastschrift. Den Umsatz dann nicht zusätzlich aus dem Kontoauszug zuordnen, sonst doppelt.</span></label>
          </fieldset>
          <label class="wiz-label" for="bk-cp">Von / An (optional)</label>
          <input class="wiz-input" id="bk-cp" name="counterparty" value="${b ? esc(b.counterparty) : ""}" placeholder="z. B. Mieter, Handwerker, Bank">`}
        <label class="wiz-label" for="bk-text">Beschreibung</label>
        <input class="wiz-input" id="bk-text" name="text" value="${b ? esc(b.text) : ""}" placeholder="z. B. Reparatur Heizung">
        <p class="wiz-error" role="alert" id="bk-error" ${f.error ? "" : "hidden"}>${esc(f.error)}</p>
        <div class="wiz-actions"><button type="submit" class="btn">Speichern</button><a class="btn secondary" href="${back}">Abbrechen</a></div>
      </form>
      ${b ? `<div class="danger-zone">${f.confirmDelete
          ? `<p>${fromBank ? "Die Buchung wird gelöscht. Der Kontoumsatz kommt zurück in „Noch nicht zugeordnet“." + (b.category === "loan_interest" || b.category === "loan_repayment" ? " Zins und Tilgung dieser Rate werden beide entfernt." : "") : "Die Buchung wird gelöscht. Im Protokoll bleibt sie nachvollziehbar."}</p>
             <div class="btn-row"><button class="btn danger" data-action="delete-booking" data-id="${esc(b.id)}" data-back="${back}">Ja, löschen</button>
             <button class="btn secondary" data-action="cancel-delete-booking">Nein</button></div>`
          : `<button class="link-btn danger" data-action="ask-delete-booking">Buchung löschen …</button>`}</div>` : ""}`;
  }
  async function submitBooking(form) {
    const pid = form.dataset.property, id = form.dataset.id;
    const el = form.elements;
    const input = { category: el.category.value, text: el.text.value };
    if (el.amount) {
      input.amount = window.Wizard.parseEuro(el.amount.value);
      input.date = el.date.value;
      input.counterparty = el.counterparty.value;
      input.payment = (form.querySelector("input[name=payment]:checked") || {}).value || "";
    }
    // Fehler im Formular anzeigen, ohne die Eingaben zu verlieren
    const showError = msg => {
      const box = document.getElementById("bk-error");
      box.textContent = msg; box.hidden = false;
      form.querySelector("button[type=submit]").disabled = false;
      box.scrollIntoView({ block: "center" });
    };
    if (el.amount && (input.amount == null || isNaN(input.amount))) { showError("Bitte einen Betrag eingeben, z. B. 184,50."); return; }
    form.querySelector("button[type=submit]").disabled = true;
    try {
      const back = form.dataset.back || "#objekt-" + pid;
      if (id) await updateBooking(id, input); else await createBooking(pid, input);
      bookingForm = { error: "", confirmDelete: false };
      if (location.hash === back) route(); else location.hash = back;
    } catch (e) { showError(e.message); }
  }

  // ---------- Anmeldung ----------
  function viewLogin() {
    return `<h1>Anmelden</h1>
      <p class="lead">Bitte melden Sie sich mit Ihrem Benutzernamen und Passwort an.</p>
      <form id="login-form" class="wiz-form" novalidate>
        <label class="wiz-label" for="login-user">Benutzername</label>
        <input class="wiz-input" id="login-user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false">
        <label class="wiz-label" for="login-pass">Passwort</label>
        <input class="wiz-input" id="login-pass" name="password" type="password" autocomplete="current-password">
        ${loginError ? `<p class="wiz-error" role="alert">${esc(loginError)}</p>` : ""}
        <div class="wiz-actions"><button type="submit" class="btn">Anmelden</button></div>
      </form>
      <p class="hint">Nach 5 falschen Versuchen wird die Anmeldung für 15 Minuten gesperrt.</p>`;
  }

  // ---------- Kontoauszug-Import ----------
  function viewImport() {
    const v = importView;
    if (v.transactions === null && !v.loadingTx) loadTransactions();
    const r = v.result;
    const resultBox = r ? `<section class="import-result" role="status">
        <h2>✓ Import erfolgreich</h2>
        <dl class="facts">
          <dt>Format</dt><dd>${esc(r.format)}</dd>
          <dt>Neue Umsätze</dt><dd><strong>${r.added}</strong></dd>
          ${r.duplicates ? `<dt>Schon vorhanden</dt><dd>${r.duplicates} (übersprungen)</dd>` : ""}
          ${r.pendingSkipped ? `<dt>Vorgemerkt</dt><dd>${r.pendingSkipped} (noch nicht gebucht, übersprungen)</dd>` : ""}
          <dt>Saldo-Prüfung</dt><dd>${r.balanceCheck === "ok" ? "✓ Anfangssaldo + Umsätze = Endsaldo" : "nicht möglich (CSV enthält keinen Saldo)"}</dd>
          ${r.autoAssigned ? `<dt>Über Regeln zugeordnet</dt><dd>${r.autoAssigned} (als „offen“ beim Haus)</dd>` : ""}
          ${r.ruleConflicts ? `<dt>Regeln widersprechen sich</dt><dd>${r.ruleConflicts} – bitte von Hand zuordnen</dd>` : ""}
        </dl>
      </section>` : "";
    const tx = v.transactions;
    const list = tx === null ? `<p class="hint">Umsätze werden geladen …</p>`
      : !tx.length ? `<p class="all-done">✓ Keine offenen Umsätze.</p>`
      : `<ul class="bookings">${tx.map(t => `<li><a class="booking tx-link" href="#umsatz-${esc(t.id)}">
          <div class="booking-main">
            <span class="booking-text">${esc(t.counterparty || t.bookingText || "–")}</span>
            <span class="booking-sub">${dateDe(t.bookingDate)} · ${esc(t.purpose || "")}</span>
          </div>
          <span class="booking-amount ${t.amount >= 0 ? "income" : "expense"}">${euro(t.amount)}</span>
        </a></li>`).join("")}</ul>`;
    const ign = v.ignored || [];
    const ignoredBox = ign.length ? `<details class="howto"><summary>Ignoriert (${ign.length}) – gehören zu keinem Haus</summary>
        <ul class="bookings">${ign.map(t => `<li class="booking">
          <div class="booking-main"><span class="booking-text">${esc(t.counterparty || "–")}</span>
            <span class="booking-sub">${dateDe(t.bookingDate)} · ${euro(t.amount)}</span></div>
          <button class="link-btn" data-action="restore-tx" data-id="${esc(t.id)}">Zurückholen</button>
        </li>`).join("")}</ul></details>` : "";
    return `${backLink("#start", "Zur Übersicht")}
      <h1>Kontoauszug importieren</h1>
      <p class="lead">Laden Sie die Umsätze aus dem Sparkassen-Online-Banking hoch.</p>
      <details class="howto"><summary>So exportieren Sie die Umsätze</summary>
        <ol>
          <li>Im Online-Banking der Sparkasse das Konto öffnen und „Umsätze“ wählen.</li>
          <li>Den Zeitraum einstellen, z. B. 01.01.2025 bis 31.12.2025.</li>
          <li>„Export“ wählen und als Format „CSV-CAMT V2“ oder „CAMT“ nehmen.</li>
          <li>Bei CAMT kommt oft eine ZIP-Datei: erst entpacken, dann die XML-Datei hier hochladen.</li>
        </ol>
      </details>
      <label class="btn upload-btn${v.busy ? " disabled" : ""}" for="import-file">
        ${v.busy ? "Wird geprüft …" : "Datei auswählen und hochladen"}
      </label>
      <input type="file" id="import-file" accept=".csv,.xml,text/csv,text/xml,application/xml" hidden ${v.busy ? "disabled" : ""}>
      ${v.error ? `<p class="wiz-error" role="alert">${esc(v.error)}</p>` : ""}
      ${v.flash ? `<p class="flash" role="status">${esc(v.flash)}</p>` : ""}
      ${resultBox}
      <section class="group">
        <h2><span>Noch nicht zugeordnet</span><span class="group-sum">${tx ? tx.length : ""}</span></h2>
        <p class="hint">Tippen Sie auf einen Umsatz, um ihn einem Haus zuzuordnen.</p>
        ${list}
      </section>
      ${ignoredBox}
      <p><a href="#regeln">Zuordnungsregeln ansehen</a></p>`;
  }
  async function loadTransactions() {
    importView.loadingTx = true;
    try {
      importView.transactions = await api("GET", "/api/transactions?status=unassigned");
      importView.ignored = await api("GET", "/api/transactions?status=ignored");
    } catch (e) { importView.transactions = []; importView.error = e.message; }
    importView.loadingTx = false;
    if (location.hash === "#import" || location.hash.startsWith("#umsatz-")) route();
  }

  // ---------- Einen Umsatz zuordnen ----------
  function viewTx(id) {
    const list = importView.transactions;
    if (list === null) { if (!importView.loadingTx) loadTransactions(); return `<p class="lead">Wird geladen …</p>`; }
    const t = list.find(x => x.id === id);
    if (!t) return `${backLink("#import", "Zum Import")}<p>Dieser Umsatz ist schon erledigt.</p>`;
    const isIn = t.amount >= 0;
    const cats = Object.entries(CATEGORIES).filter(([, c]) => (c.type === "income") === isIn);
    const houses = state.properties.map((p, i) => `<label class="choice radio">
        <input type="radio" name="propertyId" value="${esc(p.id)}" ${state.properties.length === 1 || i === -1 ? "checked" : ""}>
        <span class="choice-label">${esc(p.name)}</span><span class="choice-sub">${esc(p.street)}, ${esc(p.city)}</span>
      </label>`).join("");
    const defaultField = t.counterpartyIban ? "iban" : "name";
    return `${backLink("#import", "Zum Import")}
      <h1>Umsatz zuordnen</h1>
      <div class="open-card neutral">
        <div class="open-amount ${isIn ? "income" : "expense"}">${isIn ? "+" : "−"} ${euro(Math.abs(t.amount))}</div>
        <dl class="facts">
          <dt>Datum</dt><dd>${dateDe(t.bookingDate)}</dd>
          <dt>${isIn ? "Von" : "An"}</dt><dd>${esc(t.counterparty || "–")}</dd>
          ${t.counterpartyIban ? `<dt>IBAN</dt><dd>${esc(t.counterpartyIban)}</dd>` : ""}
          <dt>Zweck</dt><dd>${esc(t.purpose || "–")}</dd>
          <dt>Art</dt><dd>${esc(t.bookingText || "–")}</dd>
        </dl>
      </div>
      <form id="assign-form" class="assign-form" data-id="${esc(t.id)}" data-iban="${esc(t.counterpartyIban || "")}"
            data-name="${esc(t.counterparty || "")}" data-purpose="${esc(t.purpose || "")}" data-dir="${isIn ? "in" : "out"}" novalidate>
        <fieldset><legend>Zu welchem Haus gehört der Umsatz?</legend><div class="choices">${houses}</div></fieldset>
        <label class="wiz-label" for="assign-cat">Was ist es?</label>
        <select class="wiz-input" id="assign-cat" name="category">
          <option value="">Bitte wählen …</option>
          ${cats.map(([k, c]) => `<option value="${k}">${esc(c.label)}</option>`).join("")}
        </select>
        <label class="check-line"><input type="checkbox" name="remember" checked>
          Regel merken: künftige Umsätze automatisch genauso zuordnen</label>
        <div class="rule-box">
          <label class="wiz-label" for="rule-field">Woran erkennen?</label>
          <select class="wiz-input" id="rule-field" name="field">
            ${t.counterpartyIban ? `<option value="iban" ${defaultField === "iban" ? "selected" : ""}>Gleiche IBAN</option>` : ""}
            <option value="name" ${defaultField === "name" ? "selected" : ""}>Name enthält …</option>
            <option value="purpose">Verwendungszweck enthält …</option>
          </select>
          <label class="wiz-label" for="rule-pattern">Suchtext</label>
          <input class="wiz-input" id="rule-pattern" name="pattern" value="${esc(defaultField === "iban" ? t.counterpartyIban : t.counterparty)}">
          <p class="hint">Gilt nur für ${isIn ? "Eingänge" : "Ausgänge"}. Auch automatisch zugeordnete Umsätze müssen Sie beim Haus noch mit „Stimmt“ bestätigen.</p>
        </div>
        ${txView.error ? `<p class="wiz-error" role="alert">${esc(txView.error)}</p>` : ""}
        <div class="wiz-actions">
          <button type="submit" class="btn" ${txView.busy ? "disabled" : ""}>Zuordnen</button>
          <button type="button" class="btn secondary" data-action="ignore-tx" data-id="${esc(t.id)}">Gehört zu keinem Haus</button>
        </div>
      </form>`;
  }

  async function submitAssign(f) {
    const fd = new FormData(f);
    const propertyId = fd.get("propertyId"), category = fd.get("category");
    if (!propertyId || !category) { txView.error = "Bitte Haus und Art auswählen."; route(); return; }
    const body = { propertyId, category };
    if (fd.get("remember")) body.rule = { field: fd.get("field"), pattern: String(fd.get("pattern") || "").trim(), direction: f.dataset.dir };
    txView = { error: "", busy: true }; 
    try {
      const r = await api("POST", `/api/transactions/${encodeURIComponent(f.dataset.id)}/assign`, body);
      const house = (findProperty(propertyId) || {}).name || "";
      importView.transactions = null; importView.result = null;
      txView = { error: "", busy: false };
      await reload();
      importView.flash = `Zugeordnet zu „${house}“ (offen).` + (r.autoAssigned ? ` ${r.autoAssigned} weitere über die Regel zugeordnet.` : "");
      location.hash = "#import";
    } catch (e) { txView = { error: e.message, busy: false }; route(); }
  }

  // ---------- Regeln ----------
  function viewRules() {
    const v = rulesView;
    if (v.rules === null) { api("GET", "/api/rules").then(r => { v.rules = r; route(); }).catch(e => { v.rules = []; v.error = e.message; route(); }); return `<p class="lead">Wird geladen …</p>`; }
    const fieldLabel = { iban: "IBAN ist", name: "Name enthält", purpose: "Zweck enthält" };
    const dir = { in: "Eingang", out: "Ausgang", any: "Ein- und Ausgang" };
    const items = v.rules.map(r => `<li class="rule">
        <div><strong>${esc(fieldLabel[r.field])} „${esc(r.pattern)}“</strong>
          <span class="booking-sub">${esc(dir[r.direction])} → ${esc(r.propertyName)}, ${esc((CATEGORIES[r.category] || {}).label || r.category)}</span></div>
        ${v.confirmDelete === r.id
          ? `<span class="btn-row"><button class="btn" data-action="delete-rule" data-id="${r.id}">Ja, löschen</button><button class="btn secondary" data-action="cancel-delete-rule">Nein</button></span>`
          : `<button class="link-btn" data-action="ask-delete-rule" data-id="${r.id}">Löschen</button>`}
      </li>`).join("");
    return `${backLink("#import", "Zum Import")}
      <h1>Zuordnungsregeln</h1>
      <p class="lead">Neue Regeln entstehen beim Zuordnen eines Umsatzes. Gelöschte Regeln ändern bereits zugeordnete Buchungen nicht.</p>
      ${v.error ? `<p class="wiz-error" role="alert">${esc(v.error)}</p>` : ""}
      ${items ? `<ul class="rules">${items}</ul>` : `<p>Noch keine Regeln.</p>`}`;
  }
  async function uploadFile(file) {
    importView = { busy: true, result: null, error: "", transactions: importView.transactions };
    route();
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch("/api/import", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
        body: buf
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { needLogin = true; currentUser = null; }
      if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
      importView.result = data;
    } catch (e) {
      importView.error = e.message;
    }
    importView.busy = false;
    importView.transactions = null; // neu laden
    route();
  }

  // ---------- Prüfliste ----------
  function viewChecks() {
    const items = window.Checks.computeChecks(state, window.Afa);
    const block = (level, title) => {
      const list = items.filter(i => i.level === level);
      if (!list.length) return "";
      return `<section class="group">
        <h2><span>${title}</span><span class="group-sum">${list.length}</span></h2>
        <ul class="check-items">${list.map(i => `<li class="check-item ${level}">
          <a href="${esc(i.href)}"><strong>${esc(i.title)}</strong><span>${esc(i.detail)}</span></a>
        </li>`).join("")}</ul>
      </section>`;
    };
    return `${backLink("#start", "Zur Übersicht")}
      <h1>Prüfliste ${esc(state.taxYear)}</h1>
      <p class="lead">Alles, was vor der Anlage V noch angesehen werden sollte. Tippen führt direkt zur Stelle.</p>
      ${items.length ? block("red", "Bitte korrigieren") + block("yellow", "Bitte prüfen")
        : `<p class="all-done">✓ Keine Auffälligkeiten gefunden.</p>`}
      <p class="hint">Die Prüfliste ersetzt keine Kontrolle durch einen Steuerberater.</p>`;
  }

  function viewNotFound() {
    return `<h1>Seite nicht gefunden</h1><p><a class="btn" href="#start">Zur Übersicht</a></p>`;
  }

  // ---------- Aktionen ----------
  app.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (action.startsWith("wiz-")) { window.Wizard.onAction(el, wizardCtx()); return; }
    if (action === "confirm" && API) {
      el.disabled = true;
      api("POST", `/api/bookings/${encodeURIComponent(el.dataset.id)}/confirm`)
        .then(reload)
        .catch(err => { el.disabled = false; alert_(err.message); });
    } else if (action === "confirm") {
      for (const p of state.properties) {
        const b = p.bookings.find(x => x.id === el.dataset.id);
        if (b && b.status === "open") {
          b.status = "confirmed";
          const now = new Date();
          // Protokoll: jede Änderung wird festgehalten
          state.log.push({
            propertyId: p.id, bookingId: b.id, text: b.text, amount: b.amount,
            action: "confirmed", when: now.toLocaleString("de-DE"), at: now.toISOString()
          });
          saveState();
          route();
          break;
        }
      }
    } else if (action === "ask-reset") {
      el.parentElement.innerHTML = `<p>Alle Änderungen gehen verloren. Wirklich zurücksetzen?</p>
        <div class="btn-row">
          <button class="btn" data-action="reset">Ja, zurücksetzen</button>
          <button class="btn secondary" data-action="cancel-reset">Abbrechen</button>
        </div>`;
    } else if (action === "reset") {
      state = freshSample(); state.log = [];
      window.Wizard.reset();
      try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignorieren */ }
      route();
    } else if (action === "unassign") {
      el.disabled = true;
      api("POST", `/api/bookings/${encodeURIComponent(el.dataset.id)}/unassign`)
        .then(() => { importView.transactions = null; return reload(); })
        .catch(err => { el.disabled = false; alert_(err.message); });
    } else if (action === "ignore-tx" || action === "restore-tx") {
      el.disabled = true;
      api("POST", `/api/transactions/${encodeURIComponent(el.dataset.id)}/${action === "ignore-tx" ? "ignore" : "restore"}`)
        .then(() => { importView.transactions = null; return reload(); })
        .then(() => {
          importView.flash = action === "ignore-tx" ? "Als „gehört zu keinem Haus“ markiert." : "Zurückgeholt.";
          if (location.hash === "#import") route(); else location.hash = "#import";
        })
        .catch(err => { el.disabled = false; alert_(err.message); });
    } else if (action === "ask-delete-rule") {
      rulesView.confirmDelete = Number(el.dataset.id); route();
    } else if (action === "cancel-delete-rule") {
      rulesView.confirmDelete = null; route();
    } else if (action === "delete-rule") {
      api("DELETE", `/api/rules/${encodeURIComponent(el.dataset.id)}`)
        .then(() => { rulesView = { rules: null, error: "", confirmDelete: null }; return reload(); })
        .catch(err => { rulesView.error = err.message; route(); });
    } else if (action === "ask-delete-property") {
      const p = findProperty(el.dataset.id);
      el.parentElement.innerHTML = `<p><strong>„${esc(p.name)}“ wirklich löschen?</strong> Das Objekt und seine Buchungen werden ausgeblendet.
        ${API ? "Zugeordnete Kontoumsätze kommen zurück in „Noch nicht zugeordnet“, Regeln für dieses Objekt werden gelöscht. " : ""}Im Protokoll bleibt alles nachvollziehbar.</p>
        <div class="btn-row"><button class="btn danger" data-action="delete-property" data-id="${esc(p.id)}">Ja, löschen</button>
        <button class="btn secondary" data-action="cancel-delete">Nein</button></div>`;
    } else if (action === "cancel-delete") {
      route();
    } else if (action === "delete-property") {
      el.disabled = true;
      deleteProperty(el.dataset.id).then(() => { location.hash = "#start"; route(); }).catch(err => { el.disabled = false; alert_(err.message); });
    } else if (action === "ask-delete-booking") {
      bookingForm.confirmDelete = true; route();
    } else if (action === "cancel-delete-booking") {
      bookingForm.confirmDelete = false; route();
    } else if (action === "delete-booking") {
      el.disabled = true;
      const back = el.dataset.back;
      deleteBooking(el.dataset.id).then(() => { bookingForm = { error: "", confirmDelete: false }; location.hash = back; route(); })
        .catch(err => { el.disabled = false; alert_(err.message); });
    } else if (action === "retry") {
      loading = true; route(); reload();
    } else if (action === "cancel-reset") {
      route();
    }
  });

  app.addEventListener("submit", e => {
    if (e.target.id === "login-form") {
      e.preventDefault();
      const f = e.target;
      const btn = f.querySelector("button[type=submit]");
      btn.disabled = true;
      api("POST", "/api/login", { username: f.elements.username.value, password: f.elements.password.value })
        .then(r => { currentUser = r.user; loginError = ""; needLogin = false; loading = true; route(); return reload(); })
        .catch(err => { loginError = err.message; btn.disabled = false; route(); const p = document.getElementById("login-pass"); if (p) p.focus(); });
      return;
    }
    if (e.target.id === "assign-form") { e.preventDefault(); submitAssign(e.target); return; }
    if (e.target.id === "booking-form") { e.preventDefault(); submitBooking(e.target); return; }
    if (e.target.classList.contains("split-form")) {
      e.preventDefault();
      const f = e.target;
      const interest = window.Wizard.parseEuro(f.elements.interest.value);
      if (interest == null || isNaN(interest)) { alert_("Bitte den Zinsanteil als Betrag eingeben, z. B. 412,50 (0, wenn keine Zinsen)."); return; }
      f.querySelector("button").disabled = true;
      api("POST", `/api/bookings/${encodeURIComponent(f.dataset.id)}/confirm`, { interest })
        .then(reload)
        .catch(err => { f.querySelector("button").disabled = false; alert_(err.message); });
      return;
    }
    if (e.target.id !== "wiz-form") return;
    e.preventDefault();
    window.Wizard.onSubmit(e.target, wizardCtx());
  });

  app.addEventListener("change", e => {
    if (e.target.id === "rule-field") {
      const f = e.target.form;
      f.elements.pattern.value = f.dataset[e.target.value] || "";
    }
    if (e.target.id === "import-file" && e.target.files[0]) uploadFile(e.target.files[0]);
  });

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) logoutBtn.addEventListener("click", () => {
    api("POST", "/api/logout").catch(() => {}).then(() => {
      currentUser = null; needLogin = true; state = { taxYear: 2025, properties: [], log: [] };
      importView = { busy: false, result: null, error: "", transactions: null };
      updateChrome(); location.hash = "#start"; route();
    });
  });

  // Fehlermeldung oben im Inhalt anzeigen (alert() ist im Prototyp-Link gesperrt)
  function alert_(msg) {
    const box = document.createElement("p");
    box.className = "wiz-error"; box.setAttribute("role", "alert"); box.textContent = msg;
    app.prepend(box);
    window.scrollTo(0, 0);
  }

  // ---------- Router ----------
  // Adressen: #start, #neu, #objekt-<id>, #objekt-<id>-einnahmen|ausgaben|offen|daten
  function route() {
    const h = location.hash.replace(/^#/, "");
    let html;
    if (loading) html = `<p class="lead">Daten werden geladen …</p>`;
    else if (API && needLogin) html = viewLogin();
    else if (loadError) html = `<p class="wiz-error" role="alert">${esc(loadError)}</p><button class="btn" data-action="retry">Erneut versuchen</button>`;
    else if (!h || h === "start") html = viewHome();
    else if (h === "neu") html = viewSetup();
    else if (h === "pruefliste") html = viewChecks();
    else if (h.startsWith("bearbeiten-")) { const p = findProperty(h.slice(11)); html = p ? viewEditProperty(p) : viewNotFound(); }
    else if (h.startsWith("buchung-")) { const f = findBooking(h.slice(8)); html = f ? viewBookingForm(f.p, f.b) : viewNotFound(); }
    else if (h === "import" && API) html = viewImport();
    else if (h === "regeln" && API) html = viewRules();
    else if (h.startsWith("umsatz-") && API) html = viewTx(h.slice(7));
    else if (h.startsWith("objekt-")) {
      const [, id, sub] = h.split("-");
      const p = findProperty(id);
      if (!p) html = viewNotFound();
      else if (!sub) html = viewProperty(p);
      else if (sub === "einnahmen") html = viewList(p, "income");
      else if (sub === "ausgaben") html = viewList(p, "expense");
      else if (sub === "offen") html = viewOpen(p);
      else if (sub === "daten") html = viewDetails(p);
      else if (sub === "buchen") html = viewBookingForm(p, null);
      else html = viewNotFound();
    } else html = viewNotFound();
    app.innerHTML = html;
    if (h !== "import") importView.flash = "";
    if (!h.startsWith("umsatz-")) txView.error = "";
    if (h !== "regeln") rulesView = { rules: null, error: "", confirmDelete: null };
    if (!h.startsWith("buchung-") && !h.endsWith("-buchen")) bookingForm = { error: "", confirmDelete: false };
    app.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", route);
  updateChrome();
  route();
  if (API) reload();

  window.ImmoApp = { get state() { return state; }, route, CATEGORIES, LABELS, euro, dateDe };
})();
