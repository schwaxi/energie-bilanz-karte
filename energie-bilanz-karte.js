// energie-bilanz-karte v1.1.0
// Einzeln installierbares Modul (Home Assistant Marketplace / HACS, Kategorie Dashboard).
window.customCards = window.customCards || [];
window.customCardFeatures = window.customCardFeatures || [];
// Eigener Block: Namen bleiben lokal, auch wenn mehrere Karten zusammen geladen werden.
{

// Gemeinsame Hilfen fuer die Energie-Karten. Sensoren kommen aus der Kartenkonfiguration (keine Vorbelegung).
const EN = (() => {
  const STD = {
    pv: "",
    bezug: "",
    einspeisung: "",
    laden: "",
    entladen: "",
    soc: "",
    prognose_heute: "",
    prognose_rest: "",
    prognose_morgen: "",
    batterie_kwh: null, batterie_name: "Batterie",
    preis_bezug: 0, preis_einspeisung: 0,
  };
  const zahl = (hass, id) => { const v = Number(hass?.states[id]?.state); return isNaN(v) ? null : v; };
  const f = (v, st = 1) => (v == null || isNaN(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: st, maximumFractionDigits: st }));
  // Kennzahlen aus Rohwerten (kWh)
  const kenn = (w) => {
    const pv = w.pv || 0, bez = w.bezug || 0, ein = w.einspeisung || 0, la = w.laden || 0, ent = w.entladen || 0;
    const haus = Math.max(0, pv + bez + ent - la - ein);
    const eigen = Math.max(0, pv - ein);
    return { pv, bez, ein, la, ent, haus, eigen,
      autarkie: haus > 0 ? Math.max(0, Math.min(100, (1 - bez / haus) * 100)) : null,
      evq: pv > 0 ? Math.min(100, (eigen / pv) * 100) : null };
  };
  // Sonnenauf-/untergang (NOAA-Naeherung), lokale Zeit
  const sonne = (datum, lat, lon) => {
    const rad = Math.PI / 180, tag = Math.floor((Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()) - Date.UTC(datum.getFullYear(), 0, 0)) / 864e5);
    const g = (2 * Math.PI / 365) * (tag - 1);
    const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dek = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dek)) - Math.tan(lat * rad) * Math.tan(dek)) / rad;
    const mitt = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
    const zu = (min) => new Date(mitt.getTime() + min * 60000);
    return { auf: zu(720 - 4 * (lon + ha) - eqt), unter: zu(720 - 4 * (lon - ha) - eqt) };
  };
  const css = `
    :host { display: block; }
    ha-card { padding: 14px 16px 16px; box-sizing: border-box; }
    .h { font-size: 16px; font-weight: 600; color: var(--primary-text-color); margin: 0 0 10px; display: flex; align-items: center; gap: 6px; }
    .h small { font-weight: 400; color: var(--secondary-text-color); font-size: 12px; }
    .kacheln { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .k { border-radius: 10px; padding: 9px 12px; background: color-mix(in srgb, var(--fb, #888) 13%, transparent); cursor: default; }
    .k .t { font-size: 12.5px; color: var(--secondary-text-color); }
    .k .w { font-size: 22px; font-weight: 700; color: var(--fb, var(--primary-text-color)); line-height: 1.25; white-space: nowrap; }
    .k .w small { font-size: 12px; font-weight: 500; margin-left: 2px; }
    .k .u { font-size: 11px; color: var(--secondary-text-color); margin-top: 1px; }
    :host([schmal]) .k { padding: 8px 10px; } :host([schmal]) .k .w { font-size: 18px; } :host([schmal]) .k .t { font-size: 12px; }
    .rot { color: #e53935; } .gruen { color: #43a047; }
  `;
  return { STD, zahl, f, kenn, sonne, css };
})();


// ---------------------------------------------------------------------------
// Energie-Bilanz-Karte: Monatsliste mit Bilanz, Vergleich Vormonat/Vorjahr/Durchschnitt,
// SOLL/IST (Durchschnitt gleicher Monat der Vorjahre), PV-Verteilung, Speicher, Finanzen.
//   type: custom:energie-bilanz-karte
//   ab: "2024-01"   # optional, erster Monat
class EnergieBilanzKarte extends HTMLElement {
  setConfig(c) { this._config = { ...EN.STD, ab: "2024-01", ...(c || {}) }; this._monate = null; this._wahl = null; this._ladeZeit = 0; this._offen = { speicher: false, finanzen: false, tage: false }; this._tagWahl = null; this._render(); }
  set hass(h) { this._hass = h; if (!this._monate && Date.now() - this._ladeZeit > 60000) this._lade(); else if (Date.now() - this._ladeZeit > 1800000) this._lade(); }

  async _lade() {
    const h = this._hass, c = this._config;
    if (!h?.connection) return;
    this._ladeZeit = Date.now();
    const [j, m] = String(c.ab).split("-").map(Number);
    const start = new Date(j, (m || 1) - 1, 1);
    const ids = { pv: c.pv, bezug: c.bezug, einspeisung: c.einspeisung, laden: c.laden, entladen: c.entladen };
    const NAMEN = { pv: "PV", bezug: "Netzbezug", einspeisung: "Einspeisung", laden: "Batterie geladen", entladen: "Batterie entladen" };
    const gesetzt = Object.values(ids).filter((x) => x);
    if (!gesetzt.length) { this._fehler = "Keine Sensoren eingestellt – bitte im Karten-Editor mindestens PV und Netzbezug wählen."; this._monate = null; this._update(); return; }
    try {
      // Einheiten pruefen: jede Energie-Einheit (Wh, kWh, MWh, GJ …) wird von HA auf kWh umgerechnet; andere (z. B. W) passen nicht
      this._hinweise = [];
      const meta = await h.connection.sendMessagePromise({ type: "recorder/get_statistics_metadata", statistic_ids: gesetzt }).catch(() => null);
      if (Array.isArray(meta)) {
        const mm = new Map(meta.map((x) => [x.statistic_id, x]));
        for (const [art, id] of Object.entries(ids)) {
          if (!id) continue;
          const x = mm.get(id), einheit = x?.statistics_unit_of_measurement || h.states[id]?.attributes?.unit_of_measurement || "";
          if (!x) this._hinweise.push(`${NAMEN[art]} (${id}): keine Langzeitstatistik – der Sensor braucht state_class total_increasing oder total.`);
          else if (x.unit_class && x.unit_class !== "energy") this._hinweise.push(`${NAMEN[art]} (${id}): Einheit „${einheit}“ ist keine Energie – bitte einen Zähler in Wh/kWh/MWh wählen (kein Leistungssensor in W).`);
          else if (!x.has_sum && x.has_sum !== undefined) this._hinweise.push(`${NAMEN[art]} (${id}): Statistik ohne Zählerstand (sum) – Werte fehlen.`);
        }
      }
      const r = await h.connection.sendMessagePromise({ type: "recorder/statistics_during_period", start_time: start.toISOString(),
        statistic_ids: gesetzt, period: "day", types: ["change", "sum"], units: { energy: "kWh" } });
      const mon = new Map();
      for (const [art, id] of Object.entries(ids)) for (const z of (r && r[id]) || []) {
        const d = new Date(z.start), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        if (!mon.has(key)) mon.set(key, { key, j: d.getFullYear(), m: d.getMonth(), pv: 0, bezug: 0, einspeisung: 0, laden: 0, entladen: 0, tage: new Set(), tw: {} });
        const o = mon.get(key);
        // Zaehler-Ruecksetzung: negative Aenderung -> Wert seit der Ruecksetzung (= neue Summe) verwenden
        const wert = (z.change || 0) < 0 ? Math.max(0, z.sum || 0) : (z.change || 0);
        o[art] += wert;
        o.tage.add(d.getDate());
        (o.tw[d.getDate()] = o.tw[d.getDate()] || {})[art] = wert;
      }
      this._fehler = null;
      this._monate = [...mon.values()].sort((a, b) => b.key.localeCompare(a.key));
      if (!this._wahl || !mon.has(this._wahl)) this._wahl = this._monate[0]?.key;
    } catch (e) { this._fehler = String(e?.message || e); }
    this._update();
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${EN.css}
      .wrap { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 14px; }
      :host([schmal]) .wrap { grid-template-columns: minmax(0, 1fr); }
      :host([schmal]) .liste { display: flex; gap: 6px; overflow-x: auto; overflow-y: hidden; max-height: none; padding: 0 0 6px; scroll-snap-type: x proximity; }
      :host([schmal]) .jahr { writing-mode: vertical-rl; transform: rotate(180deg); margin: 0; flex: none; font-size: 11px; }
      :host([schmal]) .jahr::before, :host([schmal]) .jahr::after { width: 1px; height: auto; }
      :host([schmal]) .mo { flex: none; min-width: 74px; scroll-snap-align: start; background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); }
      :host([schmal]) .mo .z { flex-direction: column; } :host([schmal]) .titel { font-size: 18px; margin-top: 6px; }
      :host([schmal]) .kpi { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      :host([schmal]) .k .w { font-size: 18px; }
      :host([schmal]) table { font-size: 12px; } :host([schmal]) td, :host([schmal]) th { padding: 4px 3px; }
      :host([schmal]) td .d { display: block; margin: 1px 0 0 auto; width: fit-content; }
      .tab { overflow-x: auto; }
      :host([schmal]) .unten { grid-template-columns: 1fr; }
      .warn { font-size: 12px; color: #ffa726; margin: -4px 0 10px; }
      .liste { max-height: 640px; overflow-y: auto; padding-right: 4px; }
      .jahr { font-size: 11.5px; color: var(--secondary-text-color); text-align: center; margin: 8px 0 4px; display: flex; align-items: center; gap: 6px; }
      .jahr::before, .jahr::after { content: ""; flex: 1; height: 1px; background: var(--divider-color, rgba(127,127,127,.3)); }
      .mo { padding: 5px 6px 6px; border-radius: 8px; cursor: pointer; }
      .mo:hover { background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
      .mo.an { background: color-mix(in srgb, var(--primary-color) 16%, transparent); }
      .mo .z { display: flex; justify-content: space-between; font-size: 13px; color: var(--primary-text-color); }
      .mo .z span:last-child { font-size: 11.5px; color: var(--secondary-text-color); }
      .mo .b { height: 4px; border-radius: 2px; background: var(--divider-color, rgba(127,127,127,.25)); margin-top: 4px; overflow: hidden; }
      .mo .b div { height: 100%; background: #fbc02d; border-radius: 2px; }
      .mo.an .b div { background: var(--primary-color); }
      .titel { font-size: 20px; font-weight: 700; color: var(--primary-text-color); margin-bottom: 4px; }
      .zus { font-size: 13px; color: var(--secondary-text-color); margin-bottom: 10px; }
      .zus b { color: #43a047; }
      .kpi { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
      table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
      th { text-align: right; font-weight: 500; color: var(--secondary-text-color); font-size: 11.5px; padding: 4px 6px; border-bottom: 1px solid var(--divider-color, rgba(127,127,127,.3)); }
      th:first-child, td:first-child { text-align: left; }
      td { text-align: right; padding: 5px 6px; border-bottom: 1px solid color-mix(in srgb, var(--divider-color, #888) 45%, transparent); color: var(--primary-text-color); white-space: nowrap; }
      td.ist { font-weight: 700; }
      td .d { display: inline-block; font-size: 10.5px; padding: 1px 5px; border-radius: 6px; margin-left: 4px; font-weight: 600; }
      .d.g { background: rgba(67,160,71,.18); color: #43a047; } .d.r { background: rgba(229,57,53,.16); color: #e53935; }
      td .a { color: var(--secondary-text-color); }
      .unten { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; }
      @media (max-width: 560px) { .unten { grid-template-columns: 1fr; } }
      .lab { font-size: 11.5px; color: var(--secondary-text-color); letter-spacing: .04em; text-transform: uppercase; margin-bottom: 6px; }
      .soll { font-size: 30px; font-weight: 700; color: #ff9800; text-align: right; line-height: 1; }
      .balken { height: 8px; border-radius: 4px; background: var(--divider-color, rgba(127,127,127,.3)); overflow: hidden; margin: 6px 0 3px; }
      .balken div { height: 100%; border-radius: 4px; }
      .klein { font-size: 11.5px; color: var(--secondary-text-color); }
      .vert { display: grid; grid-template-columns: 90px 1fr 42px; gap: 8px; align-items: center; font-size: 12.5px; color: var(--primary-text-color); margin-bottom: 6px; }
      .vert .balken { margin: 0; } .vert span:last-child { text-align: right; }
      .auf { margin-top: 12px; border-radius: 10px; background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); }
      .auf .k2 { display: flex; align-items: center; gap: 8px; padding: 10px 12px; cursor: pointer; font-size: 14px; color: var(--primary-text-color); }
      .auf .k2 ha-icon { --mdc-icon-size: 20px; }
      .auf .k2 .s { color: var(--secondary-text-color); font-size: 13px; }
      .auf .k2 .g2 { color: #43a047; font-size: 13px; }
      .auf .k2 .g2.rot { color: #e53935; }
      .auf .k2 .pf { margin-left: auto; transition: transform .2s; color: var(--secondary-text-color); }
      .auf.offen .k2 .pf { transform: rotate(180deg); }
      .auf .in { display: none; padding: 0 12px 12px; }
      .auf.offen .in { display: block; }
      .reihe { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; color: var(--primary-text-color); border-bottom: 1px solid color-mix(in srgb, var(--divider-color, #888) 40%, transparent); }
      .reihe span:first-child { color: var(--secondary-text-color); }
      .leer { color: var(--secondary-text-color); padding: 20px; text-align: center; }
      .tg { width: 100%; height: 136px; display: block; }
      .tgx { position: relative; height: 14px; margin-top: 2px; font-size: 10.5px; color: var(--secondary-text-color); }
      .tgx span { position: absolute; top: 0; transform: translateX(-50%); }
      .tg .sp { cursor: pointer; } .tg .sp:hover rect.hg { fill: color-mix(in srgb, var(--primary-text-color) 7%, transparent); }
      .tg .sp.an rect.hg { fill: color-mix(in srgb, var(--primary-color) 18%, transparent); }
      .leg { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11.5px; color: var(--secondary-text-color); margin: 4px 0 6px; }
      .leg i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
      .tagdet { font-size: 12.5px; color: var(--primary-text-color); padding: 6px 8px; border-radius: 8px; background: color-mix(in srgb, var(--primary-text-color) 5%, transparent); }
      .tagdet b { margin-right: 6px; }
    </style>
    <ha-card><div class="h">Energie-Bilanz</div><div class="inhalt"><div class="leer">Lade Statistik …</div></div></ha-card>`;
    this._update();
  }

  _update() {
    const r = this.shadowRoot, c = this._config;
    if (!r || !c) return;
    const box = r.querySelector(".inhalt");
    if (this._fehler && !this._monate) { box.innerHTML = `<div class="leer">Fehler: ${this._fehler}</div>`; return; }
    if (!this._monate) return;
    const hinw = (this._hinweise || []).map((t) => `<div class="warn">⚠ ${t}</div>`).join("");
    if (!this._monate.length) { box.innerHTML = `${hinw}<div class="leer">Keine Statistik gefunden.</div>`; return; }
    const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
    const MONL = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
    const maxPv = Math.max(...this._monate.map((x) => x.pv), 1);
    let liste = "", jahr = null;
    for (const x of this._monate) {
      if (x.j !== jahr) { jahr = x.j; liste += `<div class="jahr">${jahr}</div>`; }
      liste += `<div class="mo${x.key === this._wahl ? " an" : ""}" data-k="${x.key}"><div class="z"><span>${MON[x.m]}</span><span>${Math.round(x.pv).toLocaleString("de-DE")} kWh</span></div><div class="b"><div style="width:${(x.pv / maxPv) * 100}%"></div></div></div>`;
    }
    const map = new Map(this._monate.map((x) => [x.key, x]));
    const sel = map.get(this._wahl), k = EN.kenn(sel);
    const vm = map.get(`${sel.m === 0 ? sel.j - 1 : sel.j}-${String(sel.m === 0 ? 12 : sel.m).padStart(2, "0")}`);
    const vj = map.get(`${sel.j - 1}-${String(sel.m + 1).padStart(2, "0")}`);
    const gleiche = this._monate.filter((x) => x.m === sel.m && x.j < sel.j);
    const kvm = vm && EN.kenn(vm), kvj = vj && EN.kenn(vj);
    const avg = (feld) => gleiche.length ? gleiche.reduce((s, x) => s + EN.kenn(x)[feld], 0) / gleiche.length : null;
    const heuteKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    const laufend = sel.key === heuteKey;
    const ganz = (v) => (v == null ? "–" : Math.round(v).toLocaleString("de-DE"));
    const d = (ist, ref, gutWennMehr) => {
      if (ist == null || ref == null || ref === 0) return "";
      const p = ((ist - ref) / ref) * 100, gut = gutWennMehr ? p >= 0 : p <= 0;
      return `<span class="d ${gut ? "g" : "r"}">${p >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(p))} %</span>`;
    };
    const zeilen = [["PV-Erzeugung", "pv", true], ["Eigenverbrauch", "eigen", true], ["Einspeisung", "ein", true], ["Netzbezug", "bez", false],
      ["Gesamtverbrauch", "haus", false], ["Autarkie", "autarkie", true, "%"]];
    const zelle = (ref, f, gut, einheit) => ref ? `<span class="a">${einheit ? EN.f(ref[f], 1) : ganz(ref[f])}</span>${d(k[f], ref[f], gut)}` : "–";
    const avgObj = gleiche.length ? Object.fromEntries(zeilen.map(([, f]) => [f, avg(f)])) : null;
    const tabelle = `<div class="tab"><table><tr><th></th><th>IST</th><th>Vormonat</th><th>Vorjahr</th><th>Ø ${MON[sel.m]}</th></tr>` +
      zeilen.map(([n, f, gut, e]) => `<tr><td>${n}</td><td class="ist">${e ? `${EN.f(k[f], 1)} %` : `${ganz(k[f])} kWh`}</td><td>${zelle(kvm, f, gut, e)}</td><td>${zelle(kvj, f, gut, e)}</td><td>${zelle(avgObj, f, gut, e)}</td></tr>`).join("") +
      `</table></div><div class="klein" style="margin-top:4px">Ø aus ${gleiche.length} ${MONL[sel.m]}-Monat${gleiche.length === 1 ? "" : "en"} der Vorjahre${laufend ? ` · laufender Monat (${sel.tage.size} Tage)` : ""}</div>`;
    const tageImMonat = new Date(sel.j, sel.m + 1, 0).getDate();
    const anteil = laufend ? Math.min(1, sel.tage.size / tageImMonat) : 1;
    const sollPv = avg("pv") != null ? avg("pv") * anteil : null;
    const sollP = sollPv ? (k.pv / sollPv) * 100 : null;
    const kpi = [["PV-Erzeugung", `${ganz(k.pv)}<small>kWh</small>`, "#fbc02d", sollPv ? `SOLL ${ganz(sollPv)} kWh · ${Math.round(sollP)} %` : ""],
      ["Autarkie", `${EN.f(k.autarkie, 0)}<small>%</small>`, "#43a047", kvm ? `VM: ${EN.f(kvm.autarkie, 0)} %` : ""],
      ["Eigenverbrauch", `${ganz(k.eigen)}<small>kWh</small>`, "#ab47bc", `EV-Quote ${EN.f(k.evq, 0)} %${kvm ? ` · VM: ${ganz(kvm.eigen)}` : ""}`],
      ["Einspeisung", `${ganz(k.ein)}<small>kWh</small>`, "#26a69a", kvm ? `VM: ${ganz(kvm.ein)} kWh` : ""],
      ["Netzbezug", `${ganz(k.bez)}<small>kWh</small>`, "#ef5350", kvm ? `VM: ${ganz(kvm.bez)} kWh` : ""]]
      .map(([t, w, col, u]) => `<div class="k" style="--fb:${col}"><div class="t">${t}</div><div class="w">${w}</div><div class="u">${u}</div></div>`).join("");
    const pvEig = k.pv ? (k.eigen / k.pv) * 100 : 0, pvEin = k.pv ? (k.ein / k.pv) * 100 : 0;
    const zyklen = c.batterie_kwh ? k.la / c.batterie_kwh : null, eta = k.la > 0 ? (k.ent / k.la) * 100 : null;
    const pb = Number(c.preis_bezug) || 0, pe = Number(c.preis_einspeisung) || 0;
    const ersparnis = (k.haus - k.bez) * pb, verguetung = k.ein * pe, kosten = k.bez * pb, ergebnis = ersparnis + verguetung;
    const eur = (v) => `${v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    box.innerHTML = `<div class="wrap"><div class="liste">${liste}</div><div>
      <div class="titel">${MONL[sel.m]} ${sel.j}</div>
      ${hinw}
      ${sel.tage.size < (laufend ? new Date().getDate() : tageImMonat) ? `<div class="warn">⚠ Für ${(laufend ? new Date().getDate() : tageImMonat) - sel.tage.size} Tage dieses Monats fehlen Daten in der Statistik – Werte unvollständig.</div>` : ""}
      <div class="zus">☀ ${ganz(k.pv)} kWh PV · <b>${EN.f(k.autarkie, 0)} % Autarkie</b>${sollP != null ? ` · SOLL ${Math.round(sollP)} %` : ""}</div>
      <div class="kpi">${kpi}</div>
      ${tabelle}
      <div class="unten">
        <div><div class="lab">SOLL / IST (Ø ${MON[sel.m]} Vorjahre)</div>${sollPv ? `<div class="soll">${Math.round(sollP)} %</div>
          <div class="balken"><div style="width:${Math.min(100, sollP)}%;background:#ff9800"></div></div><div class="klein">${ganz(k.pv)} von ${ganz(sollPv)} kWh${laufend ? ` (anteilig ${sel.tage.size} von ${tageImMonat} Tagen)` : ""}</div>` : `<div class="klein">Noch kein Vorjahreswert für ${MONL[sel.m]}.</div>`}</div>
        <div><div class="lab">PV-Verteilung</div>
          <div class="vert"><span>Eigenverbr.</span><div class="balken"><div style="width:${pvEig}%;background:#ab47bc"></div></div><span>${Math.round(pvEig)} %</span></div>
          <div class="vert"><span>Einspeisung</span><div class="balken"><div style="width:${pvEin}%;background:#26a69a"></div></div><span>${Math.round(pvEin)} %</span></div></div>
      </div>
      <div class="auf${this._offen.tage ? " offen" : ""}" data-a="tage"><div class="k2"><ha-icon icon="mdi:calendar-month-outline" style="color:#fbc02d"></ha-icon>Tageswerte
        <span class="s">${sel.tage.size} Tage · bester Tag ${(() => { const b = Object.entries(sel.tw).sort((a, z) => (z[1].pv || 0) - (a[1].pv || 0))[0]; return b ? `${b[0]}. mit ${EN.f(b[1].pv || 0, 1)} kWh` : "–"; })()}</span><ha-icon class="pf" icon="mdi:chevron-down"></ha-icon></div>
        <div class="in">${this._tageGrafik(sel)}</div></div>
      <div class="auf${this._offen.speicher ? " offen" : ""}" data-a="speicher"><div class="k2"><ha-icon icon="mdi:home-battery-outline" style="color:#42a5f5"></ha-icon>Speicher
        <span class="s">${EN.f(k.la, 0)} kWh geladen · ${zyklen != null ? `${EN.f(zyklen, 1)} Zyklen` : ""}</span>${eta != null ? `<span class="g2">${Math.round(eta)} % η</span>` : ""}<ha-icon class="pf" icon="mdi:chevron-down"></ha-icon></div>
        <div class="in"><div class="reihe"><span>Geladen</span><span>${EN.f(k.la, 1)} kWh</span></div><div class="reihe"><span>Entladen</span><span>${EN.f(k.ent, 1)} kWh</span></div>
          <div class="reihe"><span>Vollzyklen (${EN.f(c.batterie_kwh, 1)} kWh)</span><span>${zyklen != null ? EN.f(zyklen, 1) : "–"}</span></div>
          <div class="reihe"><span>Wirkungsgrad (entladen / geladen)</span><span>${eta != null ? `${EN.f(eta, 0)} %` : "–"}</span></div>
          <div class="reihe"><span>Anteil am Verbrauch aus Batterie</span><span>${k.haus ? `${EN.f((k.ent / k.haus) * 100, 0)} %` : "–"}</span></div></div></div>
      <div class="auf${this._offen.finanzen ? " offen" : ""}" data-a="finanzen"><div class="k2"><ha-icon icon="mdi:currency-eur" style="color:#43a047"></ha-icon>Finanzen
        <span class="${ergebnis >= 0 ? "g2" : "g2 rot"}">${ergebnis >= 0 ? "+" : ""}${eur(ergebnis)} Monatsergebnis</span><ha-icon class="pf" icon="mdi:chevron-down"></ha-icon></div>
        <div class="in"><div class="reihe"><span>Ersparnis selbst gedeckter Verbrauch (${ganz(k.haus - k.bez)} kWh × ${EN.f(pb * 100, 1)} ct)</span><span>${eur(ersparnis)}</span></div>
          <div class="reihe"><span>Einspeisevergütung (${ganz(k.ein)} kWh × ${EN.f(pe * 100, 1)} ct)</span><span>${eur(verguetung)}</span></div>
          <div class="reihe"><span>Netzbezug bezahlt (${ganz(k.bez)} kWh)</span><span class="${kosten > 0 ? "rot" : ""}">${eur(-kosten)}</span></div>
          <div class="reihe"><span><b>Nutzen der PV-Anlage</b></span><span class="${ergebnis < 0 ? "rot" : ""}"><b>${eur(ergebnis)}</b></span></div></div></div>
    </div></div>`;
    box.querySelectorAll(".mo").forEach((el) => (el.onclick = () => { this._wahl = el.dataset.k; this._update(); }));
    box.querySelectorAll(".auf .k2").forEach((el) => (el.onclick = () => { const a = el.parentElement.dataset.a; this._offen[a] = !this._offen[a]; el.parentElement.classList.toggle("offen", this._offen[a]); }));
    box.querySelectorAll(".tg .sp").forEach((el) => (el.onclick = () => { this._tagWahl = Number(el.dataset.t); this._update(); }));
  }

  // Balken je Tag: PV (gelb) neben Verbrauch (Netzbezug rot unten, selbst gedeckt violett oben)
  _tageGrafik(sel) {
    const n = new Date(sel.j, sel.m + 1, 0).getDate();
    const tage = Array.from({ length: n }, (_, i) => { const w = sel.tw[i + 1]; return w ? { t: i + 1, ...EN.kenn(w) } : { t: i + 1, fehlt: true }; });
    const max = Math.max(1, ...tage.filter((x) => !x.fehlt).map((x) => Math.max(x.pv, x.haus)));
    const W = 310, H = 136, unten = 1, oben = 6, sb = W / n, bw = Math.max(1.5, sb * 0.36), y = (v) => H - unten - (v / max) * (H - unten - oben);
    if (this._tagWahl == null || !sel.tw[this._tagWahl] || this._tagMonat !== sel.key) {
      const da = tage.filter((x) => !x.fehlt); this._tagWahl = da.length ? da[da.length - 1].t : null; this._tagMonat = sel.key;
    }
    let svg = `<svg class="tg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
    for (let g = 1; g <= 3; g++) { const v = (max * g) / 4; svg += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".08"/>`; }
    for (const x of tage) {
      const x0 = (x.t - 1) * sb;
      svg += `<g class="sp${x.t === this._tagWahl ? " an" : ""}" data-t="${x.t}"><rect class="hg" x="${x0}" y="0" width="${sb}" height="${H - unten}" fill="transparent"/>`;
      if (x.fehlt) svg += `<rect x="${x0 + sb * 0.2}" y="${H - unten - 2}" width="${sb * 0.6}" height="2" fill="currentColor" opacity=".25"/>`;
      else {
        const selbst = Math.max(0, x.haus - x.bez);
        svg += `<rect x="${x0 + sb * 0.12}" y="${y(x.pv)}" width="${bw}" height="${H - unten - y(x.pv)}" rx="1" fill="#fbc02d"/>`;
        svg += `<rect x="${x0 + sb * 0.52}" y="${y(x.bez)}" width="${bw}" height="${H - unten - y(x.bez)}" fill="#ef5350"/>`;
        svg += `<rect x="${x0 + sb * 0.52}" y="${y(x.bez + selbst)}" width="${bw}" height="${y(x.bez) - y(x.bez + selbst)}" fill="#7e8cff"/>`;
      }
      svg += `</g>`;
    }
    svg += `</svg>`;
    // Tageszahlen als HTML unter der Grafik: das SVG wird in die Breite gezogen (preserveAspectRatio none), Text darin wuerde mitverzerrt
    svg += `<div class="tgx">${tage.filter((x) => x.t === 1 || x.t % 5 === 0).map((x) => `<span style="left:${((x.t - 0.5) / n) * 100}%">${x.t}</span>`).join("")}</div>`;
    const s = tage.find((x) => x.t === this._tagWahl);
    const dat = s ? new Date(sel.j, sel.m, s.t).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) : "";
    const det = !s ? "" : s.fehlt ? `<div class="tagdet"><b>${dat}</b>keine Daten</div>`
      : `<div class="tagdet"><b>${dat}</b>☀ PV ${EN.f(s.pv)} · 🏠 Verbrauch ${EN.f(s.haus)} · 🔌 Bezug ${EN.f(s.bez)} · ↗ Einspeisung ${EN.f(s.ein)} · 🔋 ▲${EN.f(s.la)} ▼${EN.f(s.ent)} kWh · Autarkie ${EN.f(s.autarkie, 0)} %</div>`;
    return `<div class="leg"><span><i style="background:#fbc02d"></i>PV</span><span><i style="background:#7e8cff"></i>Verbrauch selbst gedeckt</span><span><i style="background:#ef5350"></i>Netzbezug</span><span>Max ${EN.f(max, 0)} kWh</span></div>${svg}${det}`;
  }

  connectedCallback() {
    this._ro = this._ro || new ResizeObserver(([e]) => this.toggleAttribute("schmal", e.contentRect.width < 620));
    this._ro.observe(this);
  }
  disconnectedCallback() { this._ro?.disconnect(); }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
  static getStubConfig() { return {}; }
  static getConfigForm() {
    const ent = { entity: { filter: { domain: "sensor" } } };
    const L = { pv: "PV (Tageszähler)", bezug: "Netzbezug", einspeisung: "Einspeisung", laden: "Batterie geladen", entladen: "Batterie entladen",
      ab: "Erster Monat (JJJJ-MM)", batterie_kwh: "Batteriegröße (kWh)", preis_bezug: "Strompreis Bezug (€/kWh)", preis_einspeisung: "Einspeisevergütung (€/kWh)" };
    return { schema: [
      { type: "expandable", name: "s", flatten: true, title: "Sensoren (Energiezähler in Wh, kWh oder MWh)", expanded: true, schema: ["pv", "bezug", "einspeisung", "laden", "entladen"].map((n) => ({ name: n, selector: ent })) },
      { name: "ab", selector: { text: {} } },
      { type: "grid", name: "", schema: [
        { name: "batterie_kwh", selector: { number: { min: 0, max: 100, step: 0.1, mode: "box" } } },
        { name: "preis_bezug", selector: { number: { min: 0, max: 2, step: 0.001, mode: "box" } } },
        { name: "preis_einspeisung", selector: { number: { min: 0, max: 2, step: 0.001, mode: "box" } } }] },
    ], computeLabel: (s) => L[s.name] ?? s.name };
  }
}
if (!customElements.get("energie-bilanz-karte")) customElements.define("energie-bilanz-karte", EnergieBilanzKarte);
if (!window.customCards.some((c) => c.type === "energie-bilanz-karte"))
  window.customCards.push({ type: "energie-bilanz-karte", name: "Energie-Bilanz", description: "Monatsbilanz mit Vormonat/Vorjahr/Durchschnitt, SOLL/IST, Speicher und Finanzen", preview: true });
}

console.info("%c energie-bilanz-karte %c v1.1.0 ", "color:#fff;background:#03a9f4;font-weight:700", "color:#03a9f4");
