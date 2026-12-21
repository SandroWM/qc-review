/* Claude Live + Entscheidungs-Journal — admin-only Erweiterung der App (2026-12-21).
   Claude Live (#live): was die Claude-Chats am PC liefern — laufende Aufgaben + Ergebnisse
   (Text, Tabellen, Bilder, Videos, Links), neueste oben, Auto-Refresh solange sichtbar.
   Entscheidungs-Journal: sitzt oben im Reiter "Entscheidungen" (#ej-view). Claude fuellt
   Ziel · Annahmen · Rechnung · Erfolgskriterium · Rueckblick aus, Sandro bestaetigt nur
   ("Passt") oder kommentiert kurz. Faellige Rueckblicke sind markiert und stehen auch in Claude Live.
   Backend: backend/claudelive.gs (cl_get / cl_media / ej_get / ej_ack). Geschrieben wird nur vom PC
   (agentic-os/collector/claude_live.py -> os-data, Drive-Sync); die App speichert nur Sandros Rueckmeldungen.
   XSS-Politik der App gilt: Inhalte NUR via textContent (dzEl), Links nur https, Medien als Blob-URL. */

const LV = { REFRESH_MS: 45000, FERTIG_MS: 24 * 3600e3, ALT_MS: 7 * 24 * 3600e3, FEED_START: 25, MEDIEN_PARALLEL: 2 };
const LV_STATUS = {
  wartet:   { text: "wartet auf dich", rang: 0 },
  laeuft:   { text: "läuft",           rang: 1 },
  pausiert: { text: "pausiert",        rang: 2 },
  fertig:   { text: "fertig",          rang: 3 }
};
const EJ_ERGEBNIS = { ja: "aufgegangen", nein: "nicht aufgegangen", teilweise: "teilweise aufgegangen" };

const lv = { daten: null, feedSig: "", timer: null, hooked: false, laedt: false, fehler: "", geladen: 0,
             grenze: 0, alleAufgaben: false, feedAlle: false, medien: new Map(), fertig: new Map(),
             warte: [], aktiv: 0, beob: null };
const ej = { daten: null, laedt: false, sendet: "", fehler: "", offen: {}, entwurf: {}, fokus: "", zuletzt: null };

/* ---------- kleine Helfer ---------- */
function lvNorm(s){
  const c = String(s || "").trim().toLowerCase().charAt(0);
  return c === "w" ? "wartet" : c === "p" ? "pausiert" : c === "f" ? "fertig" : "laeuft";
}
function lvMs(v){
  if (typeof v === "number" && isFinite(v)) return v;
  const t = Date.parse(String(v || ""));
  return isNaN(t) ? 0 : t;
}
function lvZeit(ms){
  if (!ms) return "";
  const jetzt = Date.now(), min = Math.floor((jetzt - ms) / 60000);
  if (min < 1) return "gerade eben";
  if (min < 60) return "vor " + min + " Min";
  const d = new Date(ms), hm = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date(jetzt).toDateString()) return "heute " + hm;
  if (d.toDateString() === new Date(jetzt - 864e5).toDateString()) return "gestern " + hm;
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + hm;
}
function lvDatum(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? (m[3] + "." + m[2] + "." + m[1]) : String(iso || "");
}
function lvHttps(u){
  try { const x = new URL(String(u || "")); return x.protocol === "https:" ? x.href : ""; } catch(e){ return ""; }
}
function lvGroesse(b){
  const n = Number(b) || 0;
  return n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
}
function lvFehlerText(err){ return (err && err.message) || String(err); }
function lvListe(v){ return Array.isArray(v) ? v.filter(x => x != null && x !== "").slice(0, 12) : []; }
async function lvApi(action, extra){
  if (CONFIG.DEMO_MODE) return lvDemoApi(action, extra || {});
  return api(action, Object.assign({ token: state.token }, extra || {}));
}

/* ======================= Claude Live ======================= */
async function liveMount(){
  const v = $("live-view");
  if (!v) return;
  lvStop();
  try { lv.grenze = Number(localStorage.getItem("qc_live_gesehen")) || 0; } catch(e){ lv.grenze = 0; }
  lv.feedSig = "";
  lvRender();                       // sofort: alter Stand oder "Lade …"
  await lvLaden();
  lv.timer = setInterval(() => {
    if (state.mode !== "live"){ lvStop(); return; }
    if (document.visibilityState === "visible") lvLaden();
  }, LV.REFRESH_MS);
  if (!lv.hooked){
    lv.hooked = true;
    document.addEventListener("visibilitychange", () => {
      if (state.mode === "live" && document.visibilityState === "visible") lvLaden();
    });
  }
}
function lvStop(){ if (lv.timer){ clearInterval(lv.timer); lv.timer = null; } }
window.liveMount = liveMount;

async function lvLaden(){
  if (lv.laedt) return;
  lv.laedt = true;
  if (state.mode === "live" && lv.daten) lvRender();       // Knopf zeigt "Lädt …"
  try {
    const r = await lvApi("cl_get");
    if (r && r.ok){
      lv.daten = r; lv.fehler = ""; lv.geladen = Date.now();
      const neuste = (r.feed || []).reduce((m, it) => Math.max(m, lvMs(it.ts)), 0);
      if (neuste){ try { localStorage.setItem("qc_live_gesehen", String(Math.max(neuste, lv.grenze))); } catch(e){} }
    } else lv.fehler = (r && r.error) || "Unbekannter Fehler";
  } catch(err){ lv.fehler = lvFehlerText(err); }
  finally { lv.laedt = false; }
  if (state.mode === "live") lvRender();
}

function lvRender(){
  const v = $("live-view");
  if (!v) return;
  const d = lv.daten;
  if (!d){
    dzClear(v);
    if (lv.fehler && !lv.laedt){
      v.appendChild(dzEl("div", "dz-error", "Claude Live nicht ladbar: " + lv.fehler));
      const b = dzEl("button", "dz-btn", "Nochmal versuchen");
      b.onclick = () => lvLaden();
      v.appendChild(b);
    } else v.appendChild(dzEl("div", "dz-loading", "Lade Claude Live …"));
    return;
  }
  // Geruest einmal bauen; Kopf, Hinweis und Aufgaben jedes Mal frisch (Zeiten), Feed nur bei Aenderung
  let kopf = $("lv-kopf"), hinweis = $("lv-hinweis"), aufg = $("lv-aufgaben"), feed = $("lv-feed");
  if (!kopf || !hinweis || !aufg || !feed){
    dzClear(v);
    kopf = dzEl("div", "lv-kopf"); kopf.id = "lv-kopf";
    hinweis = dzEl("div", "lv-hinweis-box"); hinweis.id = "lv-hinweis";
    aufg = dzEl("section", "lv-aufg-box"); aufg.id = "lv-aufgaben";
    feed = dzEl("section", "lv-feed-box"); feed.id = "lv-feed";
    v.appendChild(kopf); v.appendChild(hinweis); v.appendChild(aufg); v.appendChild(feed);
    lv.feedSig = "";
  }
  lvRenderKopf(kopf, d);
  lvRenderHinweis(hinweis, d);
  lvRenderAufgaben(aufg, d);
  const sig = JSON.stringify(d.feed || []) + "|" + d.feed_gesamt + "|" + lv.feedAlle + "|" + lv.grenze;
  if (sig !== lv.feedSig && !lvVideoLaeuft(feed)){ lv.feedSig = sig; lvRenderFeed(feed, d); }
}
function lvVideoLaeuft(box){
  return Array.prototype.some.call(box.querySelectorAll("video"), x => !x.paused && !x.ended);
}

function lvRenderKopf(k, d){
  dzClear(k);
  const zeile = dzEl("div", "lv-kopf-zeile");
  zeile.appendChild(dzEl("h2", "lv-titel", "Claude Live"));
  const teile = [];
  if (d.geaendert) teile.push("letzte Meldung " + lvZeit(lvMs(d.geaendert)));
  if (lv.geladen) teile.push("geladen " + new Date(lv.geladen).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
  zeile.appendChild(dzEl("span", "dz-stand", teile.join(" · ") || "noch keine Meldungen"));
  const b = dzEl("button", "dz-btn dz-btn-mini dz-right", lv.laedt ? "Lädt …" : "Neu laden");
  b.disabled = lv.laedt;
  b.onclick = () => lvLaden();
  zeile.appendChild(b);
  k.appendChild(zeile);
  if (lv.fehler) k.appendChild(dzEl("div", "dz-warn", "Aktualisieren hat nicht geklappt (" + lv.fehler + ") – angezeigt wird der letzte Stand."));
}

function lvRenderHinweis(box, d){
  dzClear(box);
  const j = d.journal || {};
  const zb = (j.zu_bestaetigen || []).length, rz = (j.rueckblick_zu_bestaetigen || []).length;
  const rf = j.rueckblick_faellig || [];
  if (!zb && !rz && !rf.length && !j.fehler){ box.hidden = true; return; }
  box.hidden = false;
  const k = dzEl("div", "lv-hinweis" + (rf.length ? " lv-hinweis-faellig" : ""));
  k.appendChild(dzEl("div", "lv-hinweis-titel", "Entscheidungen"));
  const teile = [];
  if (zb) teile.push(zb + (zb === 1 ? " Entscheidung" : " Entscheidungen") + " zu bestätigen");
  if (rz) teile.push(rz + (rz === 1 ? " Rückblick" : " Rückblicke") + " zu bestätigen");
  if (teile.length) k.appendChild(dzEl("div", "lv-hinweis-text", teile.join(" · ")));
  rf.forEach(x => {
    const z = dzEl("div", "lv-faellig");
    z.appendChild(dzEl("span", "lv-faellig-marke", "Rückblick fällig"));
    z.appendChild(dzEl("span", "lv-faellig-titel", String(x.titel || x.id) + (x.rueckblick_datum ? " (seit " + lvDatum(x.rueckblick_datum) + ")" : "")));
    k.appendChild(z);
  });
  if (j.fehler) k.appendChild(dzEl("div", "dz-mini", "Journal: " + j.fehler));
  const b = dzEl("button", "dz-btn dz-primary", "Zu den Entscheidungen");
  b.onclick = lvZuEntscheidungen;
  k.appendChild(b);
  box.appendChild(k);
}
function lvZuEntscheidungen(){
  const sel = $("mode-select"); if (sel) sel.value = "dz";
  state.mode = "dz"; state.typ = null;
  dzSwitchMode();
  window.scrollTo(0, 0);              // Journal steht ganz oben im Reiter
}

function lvAufgabenListe(d){
  const aus = new Set((d.ausblenden || []).map(String)), jetzt = Date.now(), auf = d.aufgaben || {};
  const alle = Object.keys(auf).filter(id => !aus.has(id)).map(id => {
    const a = (auf[id] && typeof auf[id] === "object") ? auf[id] : {};
    return { id: id, a: a, st: lvNorm(a.status), ms: lvMs(a.ts) };
  });
  alle.sort((x, y) => (LV_STATUS[x.st].rang - LV_STATUS[y.st].rang) || (y.ms - x.ms));
  const frisch = x => (jetzt - x.ms) <= (x.st === "fertig" ? LV.FERTIG_MS : LV.ALT_MS);
  return { alle: alle, sichtbar: alle.filter(frisch) };
}
function lvRenderAufgaben(box, d){
  dzClear(box);
  const l = lvAufgabenListe(d), liste = lv.alleAufgaben ? l.alle : l.sichtbar;
  const kopf = dzEl("div", "lv-sect-kopf");
  kopf.appendChild(dzEl("span", "dz-sect", "Laufende Aufgaben"));
  const n = { wartet: 0, laeuft: 0 };
  l.sichtbar.forEach(x => { if (n[x.st] != null) n[x.st]++; });
  const zus = [];
  if (n.wartet) zus.push(n.wartet + (n.wartet === 1 ? " wartet" : " warten") + " auf dich");
  if (n.laeuft) zus.push(n.laeuft + (n.laeuft === 1 ? " läuft" : " laufen"));
  if (zus.length) kopf.appendChild(dzEl("span", "lv-zus", zus.join(" · ")));
  box.appendChild(kopf);
  if (!liste.length) box.appendChild(dzEl("div", "dz-leer", "Gerade nichts – die Chats tragen sich hier ein, sobald sie arbeiten."));
  const ul = dzEl("div", "lv-aufg-liste");
  liste.forEach(x => {
    const z = dzEl("div", "lv-aufg lv-aufg-" + x.st);
    const pill = dzEl("span", "lv-pill lv-st-" + x.st);
    if (x.st === "laeuft") pill.appendChild(dzEl("span", "lv-punkt"));
    pill.appendChild(document.createTextNode(LV_STATUS[x.st].text));
    z.appendChild(pill);
    z.appendChild(dzEl("span", "lv-aufg-zeit", lvZeit(x.ms)));
    const mitte = dzEl("div", "lv-aufg-mitte");
    mitte.appendChild(dzEl("div", "lv-aufg-thema", String(x.a.thema || x.a.chat || "Chat")));
    if (x.a.stand) mitte.appendChild(dzEl("div", "lv-aufg-stand", String(x.a.stand)));
    if (x.a.chat && x.a.chat !== x.a.thema) mitte.appendChild(dzEl("div", "lv-aufg-chat", "Chat: " + String(x.a.chat)));
    z.appendChild(mitte);
    ul.appendChild(z);
  });
  box.appendChild(ul);
  const versteckt = l.alle.length - l.sichtbar.length;
  if (versteckt > 0 || lv.alleAufgaben){
    const b = dzEl("button", "dz-btn dz-btn-mini lv-mehr", lv.alleAufgaben ? "Nur aktuelle zeigen" : (versteckt + " ältere/erledigte zeigen"));
    b.onclick = () => { lv.alleAufgaben = !lv.alleAufgaben; lvRender(); };
    box.appendChild(b);
  }
}

function lvRenderFeed(box, d){
  dzClear(box);
  if (lv.beob){ lv.beob.disconnect(); lv.beob = null; }
  const feed = (d.feed || []).filter(it => it && typeof it === "object").sort((a, b) => lvMs(b.ts) - lvMs(a.ts));
  const kopf = dzEl("div", "lv-sect-kopf");
  kopf.appendChild(dzEl("span", "dz-sect", "Ergebnisse"));
  if (d.feed_gesamt > feed.length) kopf.appendChild(dzEl("span", "lv-zus", "die neuesten " + feed.length + " von " + d.feed_gesamt));
  box.appendChild(kopf);
  if (!feed.length){ box.appendChild(dzEl("div", "dz-leer", "Noch keine Ergebnisse.")); return; }
  const zeigen = lv.feedAlle ? feed : feed.slice(0, LV.FEED_START);
  zeigen.forEach(it => box.appendChild(lvKarte(it)));
  if (feed.length > zeigen.length){
    const b = dzEl("button", "dz-btn lv-mehr", "Ältere zeigen (" + (feed.length - zeigen.length) + ")");
    b.onclick = () => { lv.feedAlle = true; lvRender(); };
    box.appendChild(b);
  }
}
function lvKarte(it){
  const ms = lvMs(it.ts), neu = lv.grenze > 0 && ms > lv.grenze;
  const k = dzEl("article", "lv-karte" + (neu ? " lv-neu" : ""));
  const meta = dzEl("div", "lv-meta");
  if (neu) meta.appendChild(dzEl("span", "lv-neu-marke", "neu"));
  if (it.von) meta.appendChild(dzEl("span", "lv-von", String(it.von)));
  meta.appendChild(dzEl("span", "lv-zeit", lvZeit(ms)));
  k.appendChild(meta);
  if (it.titel) k.appendChild(dzEl("h3", "lv-k-titel", String(it.titel)));
  if (it.text) k.appendChild(dzEl("div", "lv-text", String(it.text)));
  if (it.tabelle){ const t = lvTabelle(it.tabelle); if (t) k.appendChild(t); }
  lvListe(it.bilder).forEach(n => k.appendChild(lvBild(String(n))));
  lvListe(it.videos).forEach(n => k.appendChild(lvVideo(String(n))));
  const links = lvListe(it.links), anh = lvListe(it.dateien);
  if (links.length || anh.length){
    const lw = dzEl("div", "lv-links");
    links.forEach(l => {
      const url = lvHttps(l && l.url);
      if (!url) return;
      const a = dzEl("a", "lv-link", String((l && l.label) || url));
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      lw.appendChild(a);
    });
    anh.forEach(n => lw.appendChild(lvAnhang(String(n))));
    k.appendChild(lw);
  }
  return k;
}
function lvTabelle(t){
  let head = [], rows = [];
  if (Array.isArray(t)){ head = Array.isArray(t[0]) ? t[0] : []; rows = t.slice(1); }
  else if (t && typeof t === "object"){ head = Array.isArray(t.head) ? t.head : []; rows = Array.isArray(t.rows) ? t.rows : []; }
  if (!head.length && !rows.length) return null;
  const w = dzEl("div", "lv-tab-wrap"), tab = dzEl("table", "lv-tab");
  if (head.length){
    const th = dzEl("thead"), tr = dzEl("tr");
    head.forEach(h => tr.appendChild(dzEl("th", null, String(h == null ? "" : h))));
    th.appendChild(tr); tab.appendChild(th);
  }
  const tb = dzEl("tbody");
  rows.slice(0, 80).forEach(r => {
    const tr = dzEl("tr");
    (Array.isArray(r) ? r : [r]).forEach(c => tr.appendChild(dzEl("td", null, String(c == null ? "" : c))));
    tb.appendChild(tr);
  });
  tab.appendChild(tb); w.appendChild(tab);
  return w;
}

/* ---------- Medien: erst laden, wenn sichtbar; hoechstens 2 gleichzeitig; Blob-URL bleibt im Speicher ---------- */
function lvBeobachten(el, fn){
  if (!("IntersectionObserver" in window)){ setTimeout(fn, 0); return; }
  if (!lv.beob){
    lv.beob = new IntersectionObserver(eintraege => {
      eintraege.forEach(e => {
        if (!e.isIntersecting) return;
        lv.beob.unobserve(e.target);
        const f = e.target._lvLaden; e.target._lvLaden = null;
        if (f) f();
      });
    }, { rootMargin: "300px 0px" });
  }
  el._lvLaden = fn;
  lv.beob.observe(el);
}
function lvReihe(fn){
  return new Promise((res, rej) => { lv.warte.push({ fn: fn, res: res, rej: rej }); lvPumpe(); });
}
function lvPumpe(){
  while (lv.aktiv < LV.MEDIEN_PARALLEL && lv.warte.length){
    const j = lv.warte.shift();
    lv.aktiv++;
    Promise.resolve().then(j.fn).then(j.res, j.rej).then(() => { lv.aktiv--; lvPumpe(); });
  }
}
function lvMedium(name, nurLink){
  const key = (nurLink ? "L:" : "M:") + name;
  if (lv.medien.has(key)) return lv.medien.get(key);
  const p = lvReihe(() => lvApi("cl_media", { name: name, nur_link: !!nurLink })).then(r => {
    if (!r || !r.ok){ lv.medien.delete(key); return { fehler: (r && r.error) || "Fehler", fehlt: !!(r && r.fehlt) }; }
    const out = { link: r.link || "", groesse: r.groesse || 0 };
    if (r.b64 && r.mime){
      const bin = atob(r.b64), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      out.url = URL.createObjectURL(new Blob([arr], { type: r.mime }));
    }
    lv.fertig.set(key, out);
    return out;
  }, err => { lv.medien.delete(key); return { fehler: lvFehlerText(err) }; });
  lv.medien.set(key, p);
  return p;
}
function lvDriveLink(link, text){
  const a = dzEl("a", "lv-link", text), u = lvHttps(link);
  if (u){ a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; }
  return a;
}
function lvBild(name){
  const box = dzEl("div", "lv-bild lv-laedt");
  box.appendChild(dzEl("span", "lv-bild-text", "Bild lädt …"));
  lvBeobachten(box, () => lvBildFuellen(box, name));
  return box;
}
async function lvBildFuellen(box, name){
  const m = await lvMedium(name, false);
  dzClear(box); box.classList.remove("lv-laedt");
  if (m.url){
    const img = dzEl("img", "lv-img");
    img.src = m.url; img.alt = name; img.decoding = "async";
    img.onclick = () => box.classList.toggle("lv-gross");
    box.appendChild(img);
  } else if (m.link){
    box.appendChild(lvDriveLink(m.link, "Bild (" + lvGroesse(m.groesse) + ") in Drive öffnen"));
  } else {
    box.appendChild(dzEl("span", "lv-bild-text", m.fehlt ? "Bild ist noch nicht im Drive angekommen." : ("Bild nicht ladbar: " + (m.fehler || ""))));
    const b = dzEl("button", "dz-btn dz-btn-mini", "Nochmal");
    b.onclick = () => { dzClear(box); box.classList.add("lv-laedt"); box.appendChild(dzEl("span", "lv-bild-text", "Bild lädt …")); lvBildFuellen(box, name); };
    box.appendChild(b);
  }
}
function lvVideo(name){
  const box = dzEl("div", "lv-video"), schon = lv.fertig.get("M:" + name);
  if (schon && schon.url){                       // schon einmal geladen: direkt zeigen (Blob-URL liegt im Speicher)
    const vid = dzEl("video", "lv-vid");
    vid.src = schon.url; vid.controls = true; vid.playsInline = true; vid.preload = "metadata";
    box.appendChild(vid);
    return box;
  }
  box.appendChild(dzEl("span", "lv-bild-text", "Video: " + name));
  const b = dzEl("button", "dz-btn", "▶ Video laden");
  b.onclick = async () => {
    b.disabled = true; b.textContent = "Video lädt …";
    const m = await lvMedium(name, false);
    dzClear(box);
    if (m.url){
      const vid = dzEl("video", "lv-vid");
      vid.src = m.url; vid.controls = true; vid.playsInline = true; vid.preload = "metadata";
      box.appendChild(vid);
    } else if (m.link){
      box.appendChild(lvDriveLink(m.link, "Video (" + lvGroesse(m.groesse) + ") in Drive öffnen"));
    } else {
      box.appendChild(dzEl("span", "lv-bild-text", m.fehlt ? "Video ist noch nicht im Drive angekommen." : ("Video nicht ladbar: " + (m.fehler || ""))));
      const n = dzEl("button", "dz-btn dz-btn-mini", "Nochmal");
      n.onclick = () => box.replaceWith(lvVideo(name));
      box.appendChild(n);
    }
  };
  box.appendChild(b);
  return box;
}
function lvAnhang(name){
  const a = dzEl("a", "lv-link lv-anhang", name + " (Link lädt …)");
  lvBeobachten(a, async () => {
    const m = await lvMedium(name, true), u = lvHttps(m.link);
    if (u){
      a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = name + (m.groesse ? " · " + lvGroesse(m.groesse) : "");
    } else a.textContent = name + (m.fehlt ? " (noch nicht im Drive)" : " (nicht ladbar)");
  });
  return a;
}

/* ======================= Entscheidungs-Journal (Reiter "Entscheidungen") ======================= */
function ejRevF(e){ const r = Math.floor(Number(e && e.rev)); return r > 0 ? r : 1; }
function ejRbRevF(e){
  const rb = e && e.rueckblick;
  if (!rb || typeof rb !== "object" || !rb.ergebnis) return 0;
  const r = Math.floor(Number(rb.rev)); return r > 0 ? r : 1;
}
async function ejMount(){
  if (!$("ej-view")) return;
  ejRender();
  await ejLaden();
}
window.ejMount = ejMount;
async function ejLaden(){
  if (ej.laedt) return;
  ej.laedt = true;
  if (state.mode === "dz") ejRender();
  try {
    const r = await lvApi("ej_get");
    if (r && r.ok){ ej.daten = r; ej.fehler = ""; }
    else ej.fehler = (r && r.error) || "Unbekannter Fehler";
  } catch(err){ ej.fehler = "Journal nicht ladbar: " + lvFehlerText(err); }
  finally { ej.laedt = false; }
  if (state.mode === "dz") ejRender();
}
async function ejSenden(z){            // z = {id, titel, teil, art, kommentar, rev}
  if (ej.sendet) return;
  const key = z.id + ":" + z.teil;
  ej.sendet = key; ej.fehler = "";
  ejRender();
  try {
    const r = await lvApi("ej_ack", { id: z.id, teil: z.teil, art: z.art, kommentar: z.kommentar || "", rev: z.rev });
    if (r && r.ok){
      ej.daten = r;
      ej.zuletzt = (z.art === "rueckgaengig") ? null : { id: z.id, titel: z.titel, teil: z.teil, art: z.art, rev: z.rev };
      ej.offen[key] = false; delete ej.entwurf[key];
    } else {
      ej.fehler = (r && r.error) || "Speichern fehlgeschlagen.";
      if (r && r.veraltet){ ej.sendet = ""; await ejLaden(); }
    }
  } catch(err){ ej.fehler = "Nicht gespeichert: " + lvFehlerText(err); }
  finally { ej.sendet = ""; }
  if (state.mode === "dz") ejRender();
}

function ejRender(){
  const v = $("ej-view");
  if (!v) return;
  dzClear(v);
  const box = dzEl("section", "ej-box"), d = ej.daten, liste = d ? (d.eintraege || []) : [];
  const offen = liste.filter(x => x.st.eintrag === "zu_bestaetigen");
  const rbFaellig = liste.filter(x => x.st.rueckblick === "faellig");
  const rbOffen = liste.filter(x => x.st.rueckblick === "zu_bestaetigen");
  const beiClaude = liste.filter(x => x.st.eintrag === "kommentiert" || x.st.rueckblick === "kommentiert");
  const kopf = dzEl("div", "ej-kopf");
  kopf.appendChild(dzEl("span", "ej-titel", "Entscheidungs-Journal"));
  const zus = [];
  if (offen.length) zus.push(offen.length + " zu bestätigen");
  if (rbFaellig.length) zus.push(rbFaellig.length + " Rückblick fällig");
  if (rbOffen.length) zus.push(rbOffen.length + " Rückblick zu bestätigen");
  if (d && !zus.length) zus.push(liste.length ? "nichts offen" : "noch leer");
  kopf.appendChild(dzEl("span", "dz-stand", zus.join(" · ")));
  const nb = dzEl("button", "dz-btn dz-btn-mini dz-right", ej.laedt ? "Lädt …" : "Neu laden");
  nb.disabled = ej.laedt || !!ej.sendet;
  nb.onclick = () => ejLaden();
  kopf.appendChild(nb);
  box.appendChild(kopf);
  if (ej.fehler) box.appendChild(dzEl("div", "dz-error", ej.fehler));
  if (!d){
    if (!ej.fehler) box.appendChild(dzEl("div", "dz-loading", "Lade Journal …"));
    v.appendChild(box);
    return;
  }
  if (ej.zuletzt) box.appendChild(ejZuletztZeile());
  if (!liste.length) box.appendChild(dzEl("div", "dz-leer", "Noch keine Einträge. Größere Entscheidungen trägt Claude hier ein (Ziel, Annahmen, Rechnung, Erfolgskriterium, Rückblick) – du bestätigst nur."));
  rbFaellig.forEach(x => box.appendChild(ejKarte(x, "faellig")));
  rbOffen.forEach(x => box.appendChild(ejKarte(x, "rueckblick")));
  offen.forEach(x => box.appendChild(ejKarte(x, "eintrag")));
  if (beiClaude.length){
    const bc = dzEl("div", "ej-beiclaude");
    bc.appendChild(dzEl("div", "dz-sect", "Bei Claude – wird nach deinem Kommentar überarbeitet"));
    beiClaude.forEach(x => {
      const z = dzEl("div", "ej-bc-zeile");
      z.appendChild(dzEl("span", "ej-bc-titel", String(x.e.titel || x.e.id)));
      const k = (x.st.eintrag === "kommentiert" ? x.rm.eintrag : x.rm.rueckblick) || {};
      if (k.kommentar) z.appendChild(dzEl("span", "ej-bc-komm", "„" + k.kommentar + "“"));
      bc.appendChild(z);
    });
    box.appendChild(bc);
  }
  if (liste.length){
    const det = dzEl("details", "ej-alle");
    det.appendChild(dzEl("summary", "ej-alle-sum", "Alle Einträge (" + liste.length + ")"));
    liste.slice().sort((a, b) => String(b.e.datum || "").localeCompare(String(a.e.datum || "")))
      .forEach(x => det.appendChild(ejZeile(x)));
    box.appendChild(det);
  }
  v.appendChild(box);
  if (ej.fokus){
    const ta = v.querySelector('textarea[data-key="' + ej.fokus + '"]');
    ej.fokus = "";
    if (ta) ta.focus();
  }
}
function ejZuletztZeile(){
  const z = ej.zuletzt, w = dzEl("div", "ej-zuletzt");
  const was = z.art === "passt" ? (z.teil === "rueckblick" ? "Rückblick bestätigt" : "Bestätigt") : "Kommentar gespeichert";
  w.appendChild(dzEl("span", null, "✓ " + was + ": " + (z.titel || z.id)));
  const b = dzEl("button", "dz-btn dz-btn-mini", "Rückgängig");
  b.disabled = !!ej.sendet;
  b.onclick = () => ejSenden({ id: z.id, titel: z.titel, teil: z.teil, art: "rueckgaengig", kommentar: "", rev: z.rev });
  w.appendChild(b);
  return w;
}
function ejFelder(e, kompakt){
  const dl = dzEl("dl", "ej-felder");
  const feld = (label, wert) => {
    if (wert == null || String(wert).trim() === "") return;
    dl.appendChild(dzEl("dt", null, label)); dl.appendChild(dzEl("dd", null, String(wert)));
  };
  feld("Entscheidung", e.entscheidung);
  feld("Ziel", e.ziel);
  if (!kompakt){
    const ann = Array.isArray(e.annahmen) ? e.annahmen : (e.annahmen ? [e.annahmen] : []);
    if (ann.length){
      dl.appendChild(dzEl("dt", null, "Annahmen"));
      const dd = dzEl("dd"), ul = dzEl("ul", "ej-ann");
      ann.forEach(a => ul.appendChild(dzEl("li", null, String(a))));
      dd.appendChild(ul); dl.appendChild(dd);
    }
    if (typeof e.rechnung === "string") feld("Rechnung", e.rechnung);
    const r = (e.rechnung && typeof e.rechnung === "object") ? e.rechnung : {};
    feld("Kosten", r.kosten); feld("Nutzen", r.nutzen); feld("Wahrscheinlichkeit", r.wahrscheinlichkeit); feld("Risiko", r.risiko);
  }
  feld("Erfolgskriterium", e.erfolgskriterium);
  const rb = (e.rueckblick && typeof e.rueckblick === "object") ? e.rueckblick : null;
  if (rb && rb.ergebnis){
    dl.appendChild(dzEl("dt", null, "Ergebnis"));
    const dd = dzEl("dd");
    dd.appendChild(dzEl("span", "ej-erg ej-erg-" + String(rb.ergebnis), EJ_ERGEBNIS[rb.ergebnis] || String(rb.ergebnis)));
    dl.appendChild(dd);
    feld("Lehre", rb.lehre);
  } else feld("Rückblick", e.rueckblick_datum ? "am " + lvDatum(e.rueckblick_datum) : "");
  return dl;
}
// modus: eintrag (bestaetigen) | rueckblick (Rueckblick bestaetigen) | faellig (Rueckblick faellig) | info (Liste "Alle")
function ejKarte(x, modus){
  const e = x.e, rm = x.rm || {};
  const teil = (modus === "faellig" || modus === "rueckblick") ? "rueckblick" : "eintrag";
  const key = e.id + ":" + teil, rev = teil === "eintrag" ? ejRevF(e) : ejRbRevF(e);
  const k = dzEl("div", "ej-karte ej-k-" + modus);
  if (modus !== "info"){
    const kopf = dzEl("div", "ej-k-kopf");
    kopf.appendChild(dzEl("span", "ej-k-titel", String(e.titel || e.id)));
    if (e.datum) kopf.appendChild(dzEl("span", "ej-k-datum", lvDatum(e.datum)));
    if (modus === "faellig") kopf.appendChild(dzEl("span", "ej-chip ej-chip-faellig", "Rückblick fällig" + (e.rueckblick_datum ? " seit " + lvDatum(e.rueckblick_datum) : "")));
    else if (modus === "rueckblick") kopf.appendChild(dzEl("span", "ej-chip ej-chip-offen", "Rückblick bestätigen"));
    else kopf.appendChild(dzEl("span", "ej-chip ej-chip-offen", rm.eintrag ? "überarbeitet – bitte nochmal" : "zu bestätigen"));
    k.appendChild(kopf);
  }
  k.appendChild(ejFelder(e, modus === "faellig" || modus === "rueckblick"));
  if (modus === "faellig" || modus === "rueckblick"){
    const det = dzEl("details", "ej-mehr");
    det.appendChild(dzEl("summary", null, "Ganzer Eintrag"));
    det.appendChild(ejFelder(e, false));
    k.appendChild(det);
  }
  if (modus === "faellig") k.appendChild(dzEl("div", "dz-mini", "Claude trägt Ergebnis und Lehre ein und fragt dich dann kurz. Wenn du magst, schreib vorher deinen Eindruck."));
  [["eintrag", "Dein Kommentar"], ["rueckblick", "Dein Kommentar zum Rückblick"]].forEach(([t, label]) => {
    if (modus !== "info" && t !== teil) return;
    const r = rm[t];
    if (r && r.kommentar) k.appendChild(dzEl("div", "ej-dein", label + (r.ts ? " (" + lvZeit(lvMs(r.ts)) + ")" : "") + ": „" + r.kommentar + "“"));
    // Muendlich bestaetigt (Sprachanruf) — nur zeigen, solange es fuer die aktuelle Fassung gilt
    if (r && r.muendlich && Number(r.rev) === (t === "eintrag" ? ejRevF(e) : ejRbRevF(e)))
      k.appendChild(dzEl("div", "ej-dein ej-muendlich", (t === "eintrag" ? "Bestätigt" : "Rückblick bestätigt") + " per " +
        (r.via || "Sprachanruf") + (r.ts ? " (" + lvZeit(lvMs(r.ts)) + ")" : "") + (r.wortlaut ? ": „" + r.wortlaut + "“" : "")));
  });
  const akt = dzEl("div", "ej-akt"), busy = ej.sendet === key;
  if (modus === "eintrag" || modus === "rueckblick"){
    const passt = dzEl("button", "dz-btn dz-primary ej-passt", busy ? "Speichert …" : "Passt");
    passt.disabled = !!ej.sendet;
    passt.onclick = () => ejSenden({ id: e.id, titel: e.titel, teil: teil, art: "passt", kommentar: "", rev: rev });
    akt.appendChild(passt);
  }
  const kb = dzEl("button", "dz-btn", modus === "faellig" ? "Dein Eindruck …" : "Kommentar …");
  kb.disabled = !!ej.sendet;
  kb.onclick = () => { ej.offen[key] = !ej.offen[key]; if (ej.offen[key]) ej.fokus = key; ejRender(); };
  akt.appendChild(kb);
  k.appendChild(akt);
  if (ej.offen[key]){
    const ta = dzEl("textarea", "dz-kommentar ej-ta");
    ta.rows = 3; ta.maxLength = 1500; ta.setAttribute("data-key", key);
    ta.placeholder = modus === "faellig" ? "Wie ist es gelaufen? Claude macht daraus Ergebnis und Lehre." : "Was passt nicht oder fehlt?";
    ta.value = ej.entwurf[key] || "";
    ta.oninput = () => { ej.entwurf[key] = ta.value; ta.classList.remove("req"); };
    k.appendChild(ta);
    const zeile = dzEl("div", "ej-akt");
    const send = dzEl("button", "dz-btn dz-primary", busy ? "Speichert …" : "Senden");
    send.disabled = !!ej.sendet;
    send.onclick = () => {
      const t = (ta.value || "").trim();
      if (!t){ ta.classList.add("req"); ta.focus(); return; }
      ejSenden({ id: e.id, titel: e.titel, teil: teil, art: "kommentar", kommentar: t, rev: rev });
    };
    const ab = dzEl("button", "dz-btn", "Abbrechen");
    ab.onclick = () => { ej.offen[key] = false; ejRender(); };
    zeile.appendChild(send); zeile.appendChild(ab);
    k.appendChild(zeile);
  }
  return k;
}
function ejZeile(x){
  const det = dzEl("details", "ej-zeile"), sum = dzEl("summary", "ej-zeile-sum");
  sum.appendChild(dzEl("span", "ej-z-titel", String(x.e.titel || x.e.id)));
  if (x.e.datum) sum.appendChild(dzEl("span", "ej-k-datum", lvDatum(x.e.datum)));
  sum.appendChild(ejStatusChip(x.st));
  det.appendChild(sum);
  det.appendChild(ejKarte(x, "info"));
  return det;
}
function ejStatusChip(st){
  let txt = "bei Claude", kl = "mid";
  if (st.eintrag === "zu_bestaetigen"){ txt = "zu bestätigen"; kl = "offen"; }
  else if (st.eintrag === "bestaetigt"){
    txt = "bestätigt"; kl = "ok";
    if (st.rueckblick === "faellig"){ txt = "Rückblick fällig"; kl = "faellig"; }
    else if (st.rueckblick === "zu_bestaetigen"){ txt = "Rückblick bestätigen"; kl = "offen"; }
    else if (st.rueckblick === "abgeschlossen"){ txt = "abgeschlossen"; kl = "ok"; }
    else if (st.rueckblick === "kommentiert"){ txt = "Rückblick bei Claude"; kl = "mid"; }
  }
  return dzEl("span", "ej-chip ej-chip-" + kl, txt);
}

/* ======================= Demo-Modus (CONFIG.DEMO_MODE, kein Backend) ======================= */
const LV_DEMO = { live: null, j: null, s: { rueckmeldungen: {} } };
function lvDemoStatus(e, rm, heute){
  const st = {}, a = rm.eintrag, rev = ejRevF(e), rbRev = ejRbRevF(e), b = rm.rueckblick, dat = String(e.rueckblick_datum || "");
  st.eintrag = (!a || Number(a.rev) !== rev) ? "zu_bestaetigen" : (a.art === "passt" ? "bestaetigt" : "kommentiert");
  if (rbRev) st.rueckblick = (!b || Number(b.rev) !== rbRev) ? "zu_bestaetigen" : (b.art === "passt" ? "abgeschlossen" : "kommentiert");
  else st.rueckblick = (dat && dat <= heute) ? "faellig" : (dat ? "geplant" : "ohne");
  return st;
}
function lvDemoDaten(){
  if (LV_DEMO.live) return;
  const jetzt = Date.now(), iso = ms => new Date(ms).toISOString();
  const tag = n => new Date(jetzt + n * 864e5).toISOString().slice(0, 10);
  LV_DEMO.live = { geaendert: iso(jetzt - 4 * 60e3),
    aufgaben: {
      "demo-1": { thema: "Reel-Decoding", chat: "Reel-Decoding Serie 7", status: "wartet", stand: "Serie 7 ist fertig – kurz drüberschauen?", ts: iso(jetzt - 12 * 60e3) },
      "demo-2": { thema: "Endvideos rendern", chat: "exasync-posts", status: "laeuft", stand: "3 von 5 Videos sind gerendert.", ts: iso(jetzt - 3 * 60e3) },
      "demo-3": { thema: "Trainingsplan", chat: "jefit-plan", status: "fertig", stand: "Neuer Plan ist aktiv.", ts: iso(jetzt - 5 * 3600e3) },
      "demo-4": { thema: "Alter Strang", chat: "alt", status: "fertig", stand: "Längst erledigt.", ts: iso(jetzt - 3 * 864e5) }
    },
    feed: [
      { id: "d3", ts: iso(jetzt - 4 * 60e3), von: "exasync-posts", titel: "Vorschau Video 3", text: "Erste Fassung, 0:42 lang.\nTon kommt im nächsten Schritt.", bilder: ["demo-bild.png"], videos: ["demo-video.mp4"], links: [{ label: "Projektordner", url: "https://drive.google.com/" }] },
      { id: "d2", ts: iso(jetzt - 70 * 60e3), von: "Finanzen", titel: "Monatsübersicht", text: "Kurzer Überblick, Details im Ordner.", tabelle: { head: ["Posten", "Stand"], rows: [["Fixkosten", "geprüft"], ["Einnahmen", "offen"]] }, dateien: ["uebersicht.pdf"] },
      { id: "d1", ts: iso(jetzt - 26 * 3600e3), von: "Live-Seite", titel: "Claude Live ist da", text: "Ergebnisse der Chats erscheinen hier – neueste oben." }
    ] };
  LV_DEMO.j = { eintraege: [
    { id: "demo-claude-live", titel: "Claude Live als Reiter in der App", datum: tag(0), entscheidung: "Live-Ansicht als Reiter in der Wünsche-OS-App statt eigener Seite.",
      ziel: "Alles an einem Ort, ohne extra Link.", annahmen: ["Die App ist am Handy sowieso offen.", "Drive-Sync reicht als Datenweg."],
      rechnung: { kosten: "Ein Abend Bauzeit, 0 € laufend.", nutzen: "Ein Ort statt zwei.", risiko: "Sync hängt – dann fehlen kurz Meldungen." },
      erfolgskriterium: "Sandro nutzt nach einer Woche nur noch den Reiter.", rueckblick_datum: tag(7), rev: 1 },
    { id: "demo-faellig", titel: "Beispiel: Rückblick ist fällig", datum: tag(-14), ziel: "Beispielziel.", annahmen: ["Beispielannahme."],
      rechnung: { kosten: "gering", nutzen: "mittel", risiko: "gering" }, erfolgskriterium: "Beispielkriterium erfüllt.", rueckblick_datum: tag(-1), rev: 1 },
    { id: "demo-rb-offen", titel: "Beispiel: Rückblick ausgefüllt", datum: tag(-30), ziel: "Beispielziel.", annahmen: ["Beispielannahme."],
      rechnung: { kosten: "gering", nutzen: "hoch", risiko: "mittel" }, erfolgskriterium: "Beispielkriterium.", rueckblick_datum: tag(-3),
      rueckblick: { ergebnis: "teilweise", lehre: "Früher nachfragen.", datum: tag(-2), rev: 1 }, rev: 1 }
  ] };
  LV_DEMO.s.rueckmeldungen["demo-faellig"] = { eintrag: { art: "passt", kommentar: "", rev: 1, ts: iso(jetzt - 13 * 864e5) } };
  LV_DEMO.s.rueckmeldungen["demo-rb-offen"] = { eintrag: { art: "passt", kommentar: "", rev: 1, ts: iso(jetzt - 29 * 864e5) } };
}
function lvDemoBild(){
  const c = document.createElement("canvas"); c.width = 640; c.height = 360;
  const g = c.getContext("2d"), grad = g.createLinearGradient(0, 0, 640, 360);
  grad.addColorStop(0, "#185fa5"); grad.addColorStop(1, "#3b6d11");
  g.fillStyle = grad; g.fillRect(0, 0, 640, 360);
  g.fillStyle = "#fff"; g.font = "600 34px sans-serif"; g.fillText("Demo-Bild", 40, 190);
  return c.toDataURL("image/png").split(",")[1];
}
function lvDemoApi(action, x){
  lvDemoDaten();
  const heute = new Date().toISOString().slice(0, 10);
  const journal = () => ({ ok: true, heute: heute, jetzt: Date.now(), eintraege: LV_DEMO.j.eintraege.map(e => {
    const rm = LV_DEMO.s.rueckmeldungen[e.id] || {};
    return { e: e, rm: rm, st: lvDemoStatus(e, rm, heute) };
  }) });
  if (action === "cl_get"){
    const lage = { gesamt: 0, zu_bestaetigen: [], rueckblick_faellig: [], rueckblick_zu_bestaetigen: [], bei_claude: 0, fehler: "" };
    journal().eintraege.forEach(y => {
      const k = { id: y.e.id, titel: y.e.titel, rueckblick_datum: y.e.rueckblick_datum };
      lage.gesamt++;
      if (y.st.eintrag === "zu_bestaetigen") lage.zu_bestaetigen.push(k);
      if (y.st.rueckblick === "faellig") lage.rueckblick_faellig.push(k);
      if (y.st.rueckblick === "zu_bestaetigen") lage.rueckblick_zu_bestaetigen.push(k);
    });
    const L = LV_DEMO.live;
    return { ok: true, jetzt: Date.now(), heute: heute, geaendert: L.geaendert, feed: L.feed, feed_gesamt: L.feed.length,
             aufgaben: L.aufgaben, ausblenden: [], journal: lage };
  }
  if (action === "cl_media"){
    if (/\.png$/.test(String(x.name)) && !x.nur_link)
      return { ok: true, name: x.name, groesse: 48000, mime: "image/png", b64: lvDemoBild(), link: "https://drive.google.com/" };
    return { ok: true, name: x.name, groesse: 24000000, link: "https://drive.google.com/" };
  }
  if (action === "ej_get") return journal();
  if (action === "ej_ack"){
    const e = LV_DEMO.j.eintraege.find(y => y.id === x.id);
    if (!e) return { ok: false, veraltet: true, error: "Eintrag nicht gefunden – bitte neu laden." };
    const akt = x.teil === "eintrag" ? ejRevF(e) : ejRbRevF(e);
    if (Number(x.rev) !== akt) return { ok: false, veraltet: true, error: "Der Eintrag wurde inzwischen geändert – bitte neu laden." };
    if (x.teil === "rueckblick" && x.art === "passt" && !akt) return { ok: false, error: "Der Rückblick ist noch nicht ausgefüllt – ein Kommentar geht schon." };
    const rm = LV_DEMO.s.rueckmeldungen[x.id] = LV_DEMO.s.rueckmeldungen[x.id] || {};
    if (x.art === "rueckgaengig") delete rm[x.teil];
    else rm[x.teil] = { art: x.art, kommentar: x.kommentar || "", rev: akt, ts: new Date().toISOString() };
    const r = journal(); r.gespeichert = { id: x.id, teil: x.teil, art: x.art, rev: akt };
    return r;
  }
  return { ok: false, error: "Demo: unbekannte Aktion " + action };
}
