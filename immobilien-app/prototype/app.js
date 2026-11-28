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
  let state = API ? { taxYear: 2025, properties: [], log: [] } : loadState();
  if (!state.log) state.log = [];

  async function api(method, url, body) {
    const res = await fetch(url, {
      method, headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined, credentials: "same-origin"
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
    return data;
  }
  async function reload() {
    try { state = await api("GET", "/api/state"); loadError = ""; }
    catch (e) { loadError = "Die Daten konnten nicht geladen werden: " + e.message; }
    loading = false;
    route();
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
    return { state, addProperty, route, esc, euro, dateDe, LABELS, afaBox,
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
        <a class="nav-tile" href="#objekt-${id}-daten"><span class="nav-icon" aria-hidden="true">i</span>Objektdaten</a>
      </nav>`;
  }

  // ---------- Objekt: Einnahmen / Ausgaben ----------
  function bookingRow(b) {
    const c = cat(b);
    const notDeductible = c.type === "expense" && c.deductible === false;
    return `<li class="booking${notDeductible ? " muted" : ""}">
      <div class="booking-main">
        <span class="booking-text">${esc(b.text)}</span>
        <span class="booking-sub">${dateDe(b.date)} · ${esc(b.counterparty)}</span>
        ${notDeductible ? `<span class="tag">nicht absetzbar</span>` : ""}
      </div>
      <span class="booking-amount ${c.type}">${euro(Math.abs(b.amount))}</span>
    </li>`;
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
        <button class="btn" data-action="confirm" data-id="${esc(b.id)}">✓ Stimmt</button>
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
      ${afaBox(p)}`;
  }

  function viewSetup() { return window.Wizard.view(wizardCtx()); }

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
    } else if (action === "retry") {
      loading = true; route(); reload();
    } else if (action === "cancel-reset") {
      route();
    }
  });

  app.addEventListener("submit", e => {
    if (e.target.id !== "wiz-form") return;
    e.preventDefault();
    window.Wizard.onSubmit(e.target, wizardCtx());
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
    else if (loadError) html = `<p class="wiz-error" role="alert">${esc(loadError)}</p><button class="btn" data-action="retry">Erneut versuchen</button>`;
    else if (!h || h === "start") html = viewHome();
    else if (h === "neu") html = viewSetup();
    else if (h.startsWith("objekt-")) {
      const [, id, sub] = h.split("-");
      const p = findProperty(id);
      if (!p) html = viewNotFound();
      else if (!sub) html = viewProperty(p);
      else if (sub === "einnahmen") html = viewList(p, "income");
      else if (sub === "ausgaben") html = viewList(p, "expense");
      else if (sub === "offen") html = viewOpen(p);
      else if (sub === "daten") html = viewDetails(p);
      else html = viewNotFound();
    } else html = viewNotFound();
    app.innerHTML = html;
    app.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", route);
  route();
  if (API) reload();

  window.ImmoApp = { get state() { return state; }, route, CATEGORIES, LABELS, euro, dateDe };
})();
