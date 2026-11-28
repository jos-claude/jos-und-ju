// Einrichtungs-Assistent: eine Frage pro Bildschirm, mit kurzem Erklärtext.
// Der Entwurf bleibt im Browser gespeichert, bis das Objekt gespeichert oder verworfen wird.
(function () {
  "use strict";

  const DRAFT_KEY = "immo-prototype-draft-v1";
  const THIS_YEAR = new Date().getFullYear();

  function emptyDraft() {
    return {
      step: 0,
      data: {
        name: "", street: "", zip: "", city: "",
        kind: "", ownership: "", ownershipShare: 100, acquisition: "",
        buildingAge: "", usage: "",
        purchaseDate: "", purchasePrice: null, incidentalCosts: null, buildYear: null,
        landSharePercent: null, landShareSource: "",
        hasLoan: "", loanBank: "", loanNumber: "", interestManual: ""
      }
    };
  }
  let draft = loadDraft();          // Entwurf für ein neues Objekt (bleibt im Browser gespeichert)
  let editDraft = null;             // Bearbeiten eines bestehenden Objekts (nur im Speicher)
  let active = draft;
  let error = "";

  function loadDraft() {
    try { const raw = localStorage.getItem(DRAFT_KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignorieren */ }
    return emptyDraft();
  }
  function saveDraft() {
    if (active !== draft) return;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (e) { /* ignorieren */ }
  }
  function clearDraft() {
    const wasActive = active === draft;
    draft = emptyDraft();
    if (wasActive) active = draft;
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignorieren */ }
  }

  // Bestehendes Objekt → Antworten des Assistenten
  function fromProperty(p) {
    const a = p.afa || {};
    const l = (p.loans || [])[0];
    return {
      name: p.name, street: p.street, zip: p.zip, city: p.city,
      kind: p.kind, ownership: p.ownership, ownershipShare: p.ownershipShare, acquisition: p.acquisition,
      buildingAge: p.buildingAge, usage: p.usage,
      purchaseDate: a.purchaseDate || "", purchasePrice: a.purchasePrice ?? null, incidentalCosts: a.incidentalCosts ?? null,
      buildYear: a.buildYear ?? null, landSharePercent: a.landSharePercent ?? null, landShareSource: a.landShareSource || "",
      hasLoan: l ? "yes" : "no", loanBank: l ? l.bank : "", loanNumber: l ? l.number : "",
      interestManual: l ? (l.interestManual ? "yes" : "no") : ""
    };
  }
  function ensureEdit(p) {
    if (!editDraft || editDraft.editId !== p.id) {
      editDraft = { editId: p.id, extraLoans: (p.loans || []).slice(1), data: fromProperty(p), step: 0 };
      active = editDraft;
      editDraft.step = visibleSteps().length - 1; // direkt zur Zusammenfassung
      error = "";
    }
    return editDraft;
  }

  // ---------- Eingaben lesen ----------
  // Euro-Betrag in deutscher Schreibweise ("210.000,50") oder mit Punkt ("210000.50") → Cent
  function parseEuro(s) {
    let t = String(s || "").replace(/[€\s]/g, "");
    if (!t) return null;
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if (/\.\d{3}($|\.)/.test(t)) t = t.replace(/\./g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
    return Math.round(parseFloat(t) * 100);
  }
  function centsToInput(c) {
    if (c == null || isNaN(c)) return "";
    return (c / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function parsePercent(s) {
    const t = String(s || "").replace(",", ".").replace("%", "").trim();
    if (!t) return null;
    const n = Number(t);
    return isNaN(n) ? NaN : n;
  }

  // ---------- Fragen ----------
  // type: text | choice | fields. show(d) entscheidet, ob die Frage gestellt wird.
  const isPurchase = d => d.acquisition === "purchase";
  const STEPS = [
    { id: "name", type: "text", title: "Wie soll das Objekt heißen?",
      help: "Ein kurzer Name, an dem Sie das Objekt wiedererkennen, z. B. „Wohnung Lindenweg“.",
      field: { key: "name", label: "Name", placeholder: "z. B. Wohnung Lindenweg", autocomplete: "off" },
      check: d => d.name.trim() ? "" : "Bitte einen Namen eingeben." },

    { id: "address", type: "fields", title: "Wo liegt das Objekt?",
      help: "Die Adresse erscheint auf dem Haus-Symbol und später in der Anlage V.",
      fields: [
        { key: "street", label: "Straße und Hausnummer", autocomplete: "street-address" },
        { key: "zip", label: "Postleitzahl", inputmode: "numeric", autocomplete: "postal-code", short: true },
        { key: "city", label: "Ort", autocomplete: "address-level2" }
      ],
      check: d => !d.street.trim() || !d.city.trim() ? "Bitte Straße und Ort eingeben."
        : !/^\d{5}$/.test(d.zip.trim()) ? "Die Postleitzahl hat in Deutschland 5 Ziffern." : "" },

    { id: "kind", type: "choice", key: "kind", title: "Was für ein Objekt ist es?",
      help: "Das bestimmt nur das Symbol und spätere Fragen, z. B. nach Wohnungen im Haus.",
      options: [["apartment", "Wohnung", "Eigentumswohnung in einem größeren Haus"],
                ["house", "Haus", "Ein- oder Zweifamilienhaus"],
                ["multi_family", "Mehrfamilienhaus", "Mehrere vermietete Wohnungen"]] },

    { id: "ownership", type: "choice", key: "ownership", title: "Wem gehört das Objekt?",
      help: "Steht im Grundbuch. Bei mehreren Eigentümern wird später nur Ihr Anteil angerechnet.",
      options: [["sole", "Mir allein", "Ich bin alleiniger Eigentümer"],
                ["joint", "Mehreren gemeinsam", "z. B. Ehepaar oder Geschwister, jeder hat einen Anteil"],
                ["gbr", "Einer GbR", "Gesellschaft bürgerlichen Rechts"],
                ["gmbh", "Einer GmbH", "Wird nicht unterstützt"]] },

    { id: "share", type: "text", title: "Wie groß ist Ihr Anteil?",
      show: d => d.ownership === "joint" || d.ownership === "gbr",
      help: "In Prozent, z. B. 50 bei zwei gleichen Teilen. Steht im Grundbuch oder im GbR-Vertrag.",
      field: { key: "ownershipShare", label: "Ihr Anteil in %", inputmode: "decimal", short: true, percent: true },
      check: d => d.ownershipShare > 0 && d.ownershipShare < 100 ? "" : "Bitte einen Wert zwischen 1 und 99 eingeben." },

    { id: "acquisition", type: "choice", key: "acquisition", title: "Wie haben Sie das Objekt bekommen?",
      help: "Davon hängt ab, wie die Abschreibung (AfA) berechnet wird.",
      options: [["purchase", "Gekauft", ""], ["inheritance", "Geerbt", ""], ["gift", "Geschenkt bekommen", ""]] },

    { id: "buildingAge", type: "choice", key: "buildingAge", title: "Altbau oder Neubau?",
      help: "Neubau heißt hier: Sie haben es neu gebaut oder als Erster gekauft (Erstbezug).",
      options: [["old", "Altbau", "Gebäude war schon vorher bewohnt"], ["new", "Neubau", "Neu gebaut oder Erstbezug"]] },

    { id: "buildYear", type: "text", title: "In welchem Jahr wurde das Gebäude fertig?",
      help: "Das Baujahr bestimmt den AfA-Satz. Steht im Kaufvertrag, Exposé oder Energieausweis.",
      field: { key: "buildYear", label: "Baujahr", inputmode: "numeric", short: true, year: true },
      check: d => d.buildYear >= 1800 && d.buildYear <= THIS_YEAR ? "" : `Bitte ein Jahr zwischen 1800 und ${THIS_YEAR} eingeben.` },

    { id: "usage", type: "choice", key: "usage", title: "Wie wird das Objekt genutzt?",
      help: "Nur vermietete Teile zählen für die Anlage V.",
      options: [["rented", "Ganz vermietet", ""], ["partly_rented", "Teilweise vermietet", "Ein Teil wird selbst genutzt"]] },

    { id: "purchaseDate", type: "text",
      title: d => isPurchase(d) ? "Wann haben Sie gekauft?" : "Wann ist das Objekt auf Sie übergegangen?",
      help: d => isPurchase(d)
        ? "Gemeint ist der Übergang von Besitz, Nutzen und Lasten. Er steht im Kaufvertrag und ist oft nicht der Tag des Notartermins."
        : "Bei Erbe: Todestag. Bei Schenkung: Tag des Übergangs laut Vertrag.",
      field: { key: "purchaseDate", label: "Datum", type: "date" },
      check: d => !d.purchaseDate ? "Bitte ein Datum wählen."
        : d.purchaseDate > new Date().toISOString().slice(0, 10) ? "Das Datum liegt in der Zukunft." : "" },

    { id: "purchasePrice", type: "text",
      title: d => isPurchase(d) ? "Wie hoch war der Kaufpreis?" : "Was hat der Vorbesitzer damals bezahlt?",
      help: d => isPurchase(d)
        ? "Der Preis laut Kaufvertrag, ohne Nebenkosten. Mitgekaufte Möbel oder Küche bitte abziehen."
        : "Bei Erbe oder Schenkung wird die Abschreibung des Vorbesitzers fortgeführt. Dafür braucht man seine damaligen Kosten. Wenn unbekannt: 0 eingeben, dann wird es als fehlend markiert.",
      field: { key: "purchasePrice", label: "Betrag in Euro", inputmode: "decimal", euro: true, placeholder: "z. B. 210.000,00" },
      check: d => d.purchasePrice == null || isNaN(d.purchasePrice) ? "Bitte einen Betrag eingeben, z. B. 210.000,00." : "" },

    { id: "incidentalCosts", type: "text", show: isPurchase, title: "Wie hoch waren die Kaufnebenkosten?",
      help: "Notar, Grundbuch, Grunderwerbsteuer und Makler zusammen. Nicht dazu gehören die Kosten für den Kredit.",
      field: { key: "incidentalCosts", label: "Betrag in Euro", inputmode: "decimal", euro: true, placeholder: "z. B. 18.900,00" },
      check: d => d.incidentalCosts == null || isNaN(d.incidentalCosts) ? "Bitte einen Betrag eingeben (0, wenn keine)." : "" },

    { id: "landSource", type: "choice", key: "landShareSource", title: "Woher kennen Sie den Wert des Grundstücks?",
      help: "Nur das Gebäude wird abgeschrieben, nicht der Grund und Boden. Deshalb muss der Kaufpreis aufgeteilt werden.",
      options: [["contract", "Aus dem Kaufvertrag", "Dort ist der Grundstücksanteil genannt"],
                ["appraisal", "Aus einem Gutachten", ""],
                ["estimate", "Ich kenne ihn nicht", "Dann wird geschätzt und als „bitte prüfen“ markiert"]] },

    { id: "landShare", type: "text", title: "Wie viel Prozent entfallen auf Grund und Boden?",
      help: d => d.landShareSource === "estimate"
        ? "Vorschlag: 25 %. Das ist nur eine grobe Schätzung und wird als „bitte prüfen“ markiert. In Städten ist der Anteil oft höher. Genauer: Arbeitshilfe des Bundesfinanzministeriums zur Kaufpreisaufteilung."
        : "Den Anteil des Grundstücks am Gesamtpreis in Prozent eintragen.",
      field: { key: "landSharePercent", label: "Anteil Grund und Boden in %", inputmode: "decimal", short: true, percent: true,
               defaultFor: d => d.landShareSource === "estimate" ? 25 : null },
      check: d => d.landSharePercent >= 0 && d.landSharePercent < 100 ? "" : "Bitte einen Wert zwischen 0 und 99 eingeben." },

    { id: "hasLoan", type: "choice", key: "hasLoan", title: "Gibt es ein Darlehen für das Objekt?",
      help: "Nur die Zinsen sind absetzbar, nicht die Tilgung.",
      options: [["yes", "Ja", ""], ["no", "Nein", ""]] },

    { id: "loan", type: "fields", show: d => d.hasLoan === "yes", title: "Welches Darlehen?",
      help: "Damit die Raten aus dem Kontoauszug später richtig zugeordnet werden. Weitere Darlehen können Sie später ergänzen.",
      fields: [{ key: "loanBank", label: "Bank" }, { key: "loanNumber", label: "Darlehensnummer" }],
      check: d => d.loanBank.trim() ? "" : "Bitte die Bank eingeben." },

    { id: "interestManual", type: "choice", key: "interestManual", show: d => d.hasLoan === "yes",
      title: "Zeigt der Kontoauszug Zins und Tilgung getrennt?",
      help: "Wenn nicht, tragen Sie den Zinsanteil einmal im Jahr aus der Jahresbescheinigung der Bank ein.",
      options: [["no", "Ja, getrennt", ""], ["yes", "Nein, nur die Rate", "Zinsen trage ich selbst ein"], ["unknown", "Weiß ich nicht", "Wird später beim Import geklärt"]] },

    { id: "summary", type: "summary", title: "Alles richtig?" }
  ];

  function visibleSteps() { return STEPS.filter(s => !s.show || s.show(active.data)); }
  function val(x) { return typeof x === "function" ? x(active.data) : x; }

  // ---------- Darstellung ----------
  function renderField(f, ctx) {
    const d = active.data;
    let v = d[f.key];
    if ((v == null || v === "") && f.defaultFor) v = f.defaultFor(d);
    if (f.euro) v = centsToInput(v);
    const id = "wiz-" + f.key;
    return `<label class="wiz-label" for="${id}">${ctx.esc(f.label)}</label>
      <input class="wiz-input${f.short ? " short" : ""}" id="${id}" name="${f.key}"
        type="${f.type || "text"}" value="${ctx.esc(v ?? "")}"
        ${f.inputmode ? `inputmode="${f.inputmode}"` : ""} ${f.placeholder ? `placeholder="${ctx.esc(f.placeholder)}"` : ""}
        ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ""}>`;
  }

  function view(ctx) {
    active = ctx.editProperty ? ensureEdit(ctx.editProperty) : draft;
    const steps = visibleSteps();
    if (active.step >= steps.length) active.step = steps.length - 1;
    const s = steps[active.step];
    const n = active.step + 1, total = steps.length;
    const progress = `<div class="wiz-progress" aria-label="Frage ${n} von ${total}">
        <progress class="wiz-bar" max="${total}" value="${n}"></progress>
        <span>Frage ${n} von ${total}</span></div>`;
    const back = active.step > 0
      ? `<button type="button" class="btn secondary" data-action="wiz-back">← Zurück</button>` : "";
    const cancel = `<button type="button" class="link-btn" data-action="wiz-cancel">Abbrechen</button>`;
    const err = error ? `<p class="wiz-error" role="alert">${ctx.esc(error)}</p>` : "";
    const head = `<div class="wiz-top">${ctx.backLink}${cancel}</div>
      ${active.editId ? `<p class="edit-note">Objekt bearbeiten: Tippen Sie bei der Antwort, die Sie ändern möchten, auf „Ändern“.</p>` : progress}
      <h1>${ctx.esc(val(s.title))}</h1>
      ${s.help ? `<p class="wiz-help">${ctx.esc(val(s.help))}</p>` : ""}`;

    if (s.type === "summary") return head + err + summary(ctx) + `<div class="wiz-actions">${back}
      <button type="button" class="btn" data-action="wiz-save">✓ ${active.editId ? "Änderungen speichern" : "Objekt speichern"}</button></div>`;

    if (s.type === "choice") {
      const cur = active.data[s.key];
      const opts = s.options.map(([v, label, sub]) =>
        `<button type="button" class="choice${cur === v ? " selected" : ""}" data-action="wiz-choose" data-value="${v}">
          <span class="choice-label">${ctx.esc(label)}</span>${sub ? `<span class="choice-sub">${ctx.esc(sub)}</span>` : ""}
        </button>`).join("");
      const gmbh = cur === "gmbh" ? `<p class="wiz-error" role="alert">Objekte einer GmbH werden nicht unterstützt. Deren Einkünfte gehören nicht in die Anlage V. Bitte wählen Sie eine andere Antwort oder brechen Sie ab.</p>` : "";
      return head + err + gmbh + `<div class="choices">${opts}</div><div class="wiz-actions">${back}</div>`;
    }

    const fields = s.type === "fields" ? s.fields : [s.field];
    return head + `<form id="wiz-form" class="wiz-form" novalidate>
        ${fields.map(f => renderField(f, ctx)).join("")}
        ${err}
        <div class="wiz-actions">${back}<button type="submit" class="btn">Weiter →</button></div>
      </form>`;
  }

  // Objekt aus dem Entwurf bauen (gleiches Format wie die Beispieldaten)
  function toProperty(d) {
    return {
      id: active.editId || "p" + Date.now().toString(36),
      name: d.name.trim(), street: d.street.trim(), zip: d.zip.trim(), city: d.city.trim(),
      kind: d.kind, ownership: d.ownership,
      ownershipShare: d.ownership === "sole" ? 100 : d.ownershipShare,
      acquisition: d.acquisition, buildingAge: d.buildingAge, usage: d.usage,
      afa: {
        purchaseDate: d.purchaseDate, purchasePrice: d.purchasePrice || 0,
        incidentalCosts: d.acquisition === "purchase" ? (d.incidentalCosts || 0) : 0,
        buildYear: d.buildYear, landSharePercent: d.landSharePercent, landShareSource: d.landShareSource
      },
      loans: (d.hasLoan === "yes" ? [{ bank: d.loanBank.trim(), number: d.loanNumber.trim(), interestManual: d.interestManual === "yes" }] : [])
        .concat(active.extraLoans || []),
      bookings: []
    };
  }

  function summary(ctx) {
    const d = active.data;
    const L = ctx.LABELS;
    const p = toProperty(d);
    const steps = visibleSteps();
    const edit = id => { const i = steps.findIndex(s => s.id === id); return `<button type="button" class="link-btn" data-action="wiz-goto" data-step="${i}">Ändern</button>`; };
    const row = (label, value, id) => `<dt>${label}</dt><dd><span>${value}</span>${edit(id)}</dd>`;
    const bought = d.acquisition === "purchase";
    const loanText = d.hasLoan === "yes" ? `${ctx.esc(d.loanBank)}${d.loanNumber ? ", Nr. " + ctx.esc(d.loanNumber) : ""}` : "keins";
    return `<dl class="facts large summary">
        ${row("Name", ctx.esc(d.name), "name")}
        ${row("Adresse", `${ctx.esc(d.street)}, ${ctx.esc(d.zip)} ${ctx.esc(d.city)}`, "address")}
        ${row("Art", ctx.esc(L.kind[d.kind]), "kind")}
        ${row("Eigentum", `${ctx.esc(L.ownership[d.ownership])}, Anteil ${ctx.esc(p.ownershipShare)}&nbsp;%`, d.ownership === "sole" ? "ownership" : "share")}
        ${row("Erworben durch", ctx.esc(L.acquisition[d.acquisition]), "acquisition")}
        ${row("Gebäude", `${ctx.esc(L.buildingAge[d.buildingAge])}, Baujahr ${ctx.esc(d.buildYear)}`, "buildYear")}
        ${row("Nutzung", ctx.esc(L.usage[d.usage]), "usage")}
        ${row(bought ? "Kaufdatum" : "Übergang am", ctx.dateDe(d.purchaseDate), "purchaseDate")}
        ${row(bought ? "Kaufpreis" : "Kosten Vorbesitzer", ctx.euro(d.purchasePrice || 0), "purchasePrice")}
        ${bought ? row("Kaufnebenkosten", ctx.euro(d.incidentalCosts || 0), "incidentalCosts") : ""}
        ${row("Grund und Boden", `${ctx.esc(d.landSharePercent)}&nbsp;% (${ctx.esc(L.landShareSource[d.landShareSource])})`, "landShare")}
        ${row("Darlehen", loanText, "hasLoan")}
      </dl>
      ${ctx.afaBox(p)}`;
  }

  // ---------- Bedienung ----------
  function readForm(form, s) {
    const fields = s.type === "fields" ? s.fields : [s.field];
    fields.forEach(f => {
      const raw = form.elements[f.key].value;
      let v = raw;
      if (f.euro) v = parseEuro(raw);
      else if (f.percent) v = parsePercent(raw);
      else if (f.year) v = raw.trim() ? Number(raw.trim()) : null;
      active.data[f.key] = v;
    });
  }

  // Beim Bearbeiten: nach einer Änderung zurück zur Zusammenfassung – außer eine (neue) Frage ist noch unbeantwortet
  function nextIncomplete(from) {
    const steps = visibleSteps();
    for (let i = from; i < steps.length - 1; i++) {
      const st = steps[i];
      if ((active.revisit || []).includes(st.id)) return i;
      if (st.type === "choice" ? !active.data[st.key] : (st.check && st.check(active.data))) return i;
    }
    return steps.length - 1;
  }
  // Fragen, die nach einer Änderung neu beantwortet werden müssen
  const DEPENDENT = { acquisition: ["purchaseDate", "purchasePrice", "incidentalCosts"], landShareSource: ["landShare"] };
  function next(ctx) {
    error = "";
    const cur = visibleSteps()[active.step];
    if (active.revisit && cur) active.revisit = active.revisit.filter(id => id !== cur.id);
    active.step = active.editId ? nextIncomplete(active.step + 1) : Math.min(active.step + 1, visibleSteps().length - 1);
    saveDraft(); ctx.route();
  }

  function onSubmit(form, ctx) {
    const s = visibleSteps()[active.step];
    readForm(form, s);
    error = s.check ? s.check(active.data) : "";
    saveDraft();
    if (error) { ctx.route(); const el = document.getElementById("wiz-form"); if (el) el.querySelector("input").focus(); return; }
    next(ctx);
  }

  function onAction(el, ctx) {
    const a = el.dataset.action;
    const s = visibleSteps()[active.step];
    if (a === "wiz-choose") {
      if (active.editId && DEPENDENT[s.key] && active.data[s.key] !== el.dataset.value) {
        active.revisit = [...new Set([...(active.revisit || []), ...DEPENDENT[s.key]])];
      }
      active.data[s.key] = el.dataset.value;
      if (s.key === "ownership" && el.dataset.value === "sole") active.data.ownershipShare = 100;
      if (s.key === "ownership" && el.dataset.value !== "sole" && active.data.ownershipShare === 100) active.data.ownershipShare = null;
      if (el.dataset.value === "gmbh") { error = ""; saveDraft(); ctx.route(); return; }
      next(ctx);
    } else if (a === "wiz-back") {
      error = ""; active.step = Math.max(0, active.step - 1); saveDraft(); ctx.route();
    } else if (a === "wiz-goto") {
      error = ""; active.step = Number(el.dataset.step); saveDraft(); ctx.route();
    } else if (a === "wiz-cancel") {
      error = "";
      if (active.editId) { const id = active.editId; editDraft = null; location.hash = "#objekt-" + id + "-daten"; }
      else { clearDraft(); location.hash = "#start"; }
    } else if (a === "wiz-save") {
      const p = toProperty(active.data);
      el.disabled = true;
      (active.editId ? ctx.updateProperty(p).then(() => p.id) : ctx.addProperty(p))
        .then(id => {
          if (active.editId) { editDraft = null; error = ""; location.hash = "#objekt-" + id + "-daten"; }
          else { clearDraft(); error = ""; location.hash = "#objekt-" + id; }
        })
        .catch(err => { error = "Speichern fehlgeschlagen: " + err.message; el.disabled = false; ctx.route(); });
    }
  }

  window.Wizard = { view, onSubmit, onAction, parseEuro, reset: clearDraft };
})();
