/* Claude Live + Entscheidungs-Journal — admin-only Erweiterung der App (2026-12-21, kompakt + live 2026-12-22).
   Claude Live (#live), von oben nach unten (Reihenfolge von Sandro, 27.12.2026):
     1. "Entscheidungen für dich": nur Eintraege, bei denen er etwas entscheiden muss (live_stapel.js, Backend cl_puls,
        alle 3 s solange sichtbar), nach Dringlichkeit. Ist keiner da, fehlt der Block ganz.
        Ein Video startet stumm, sobald es im Bild ist (iPhone erlaubt nur stummes Autoplay), Tipp = Ton an.
     2. "Aufgaben": was gerade laeuft (dazu Fehler und Pausiertes der letzten 4 Stunden), schmale Zeilen; die ersten
        fuenf sofort, der Rest per Knopf, damit "warten auf dich" ohne langes Scrollen sichtbar bleibt.
     3. "warten auf dich" (nur diese Gruppe zaehlt in der grossen Zahl), dann
     4. "Du wartest auf andere" (Feld auf = Name), beide nach Datum: ueberfaellig, heute, naechste 7 Tage, spaeter, ohne Datum.
     5. "Erledigt": fertige Aufgaben der letzten 4 Stunden, die neuesten drei, der Rest per Knopf.
     6. Ergebnisse der letzten 4 Stunden, ebenfalls kompakt; Antippen zeigt das ganze Ergebnis.
     7. "Alle Dateien" (auch die ohne Frage) und "Verlauf": alles Aeltere (nichts wird geloescht).
   Jede Zeile: Ladekreis = laeuft, gruener Haken = fertig, Ausrufezeichen = wartet auf Sandro, rotes Kreuz = Fehler;
   Antippen klappt den Stand auf.
   Backend: backend/claudelive.gs (cl_get / cl_media / ej_*) + backend/claudelive_flaeche.gs (cl_puls / cl_datei).
   XSS-Politik der App gilt: Inhalte NUR via textContent (dzEl), Links nur https, Medien als Blob-URL. */

const LV = { PULS_MS: 3000, REFRESH_MS: 30000, FENSTER_MS: 4 * 3600e3, VERLAUF_START: 40, LAUF_START: 5, FERTIG_START: 3, MEDIEN_PARALLEL: 2, TEILE_PARALLEL: 4 };
const LV_STATUS = {
  wartet:   { text: "wartet auf dich", rang: 0 },
  fehler:   { text: "Fehler",          rang: 1 },
  laeuft:   { text: "läuft",           rang: 2 },
  pausiert: { text: "pausiert",        rang: 3 },
  fertig:   { text: "fertig",          rang: 4 }
};
const EJ_ERGEBNIS = { ja: "aufgegangen", nein: "nicht aufgegangen", teilweise: "teilweise aufgegangen" };

const lv = { daten: null, timer: null, puls: null, hooked: false, laedt: false, pulst: false, fehler: "", geladen: 0,
             grenze: 0, verlauf: false, verlaufAlle: false, offen: new Set(), mehr: new Set(), medien: new Map(), fertig: new Map(),
             warte: [], aktiv: 0, beob: null, fl: null, flSig: "", flFehler: "", pulsOk: 0, pulsAus: 0, clStand: 0,
             dateien: new Map(), sigListe: "" };
const ej = { daten: null, laedt: false, sendet: "", fehler: "", offen: {}, entwurf: {}, fokus: "", zuletzt: null };

/* ---------- kleine Helfer ---------- */
function lvNorm(s){
  const w = String(s || "").trim().toLowerCase();
  if (w.indexOf("fehl") === 0 || w === "error") return "fehler";
  const c = w.charAt(0);
  return c === "w" ? "wartet" : c === "p" ? "pausiert" : c === "f" ? "fertig" : "laeuft";
}
function lvMs(v){
  if (typeof v === "number" && isFinite(v)) return v;
  const t = Date.parse(String(v || ""));
  return isNaN(t) ? 0 : t;
}
function lvUhr(ms){
  if (!ms) return "";
  const d = new Date(ms), jetzt = new Date(), hm = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === jetzt.toDateString()) return hm;
  if (d.toDateString() === new Date(jetzt - 864e5).toDateString()) return "gestern " + hm;
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + hm;
}
function lvZeit(ms){                                   // relativ (Journal + Karten)
  if (!ms) return "";
  const min = Math.floor((Date.now() - ms) / 60000);
  if (min < 1) return "gerade eben";
  if (min < 60) return "vor " + min + " Min";
  return lvUhr(ms);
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

/* ======================= Claude Live: Ablauf ======================= */
async function liveMount(){
  const v = $("live-view");
  if (!v) return;
  lvStop();
  try { lv.grenze = Number(localStorage.getItem("qc_live_gesehen")) || 0; } catch(e){ lv.grenze = 0; }
  if (!lv.daten) lvGemerktLaden();
  if (!lvSt.server) lvStGemerktLaden();
  lv.sigListe = ""; lvSt.gebaut = "";
  lvRender();
  lvPuls();
  await lvLaden();
  lv.timer = setInterval(() => {
    if (state.mode !== "live"){ lvStop(); return; }
    if (document.visibilityState === "visible") lvLaden();
  }, LV.REFRESH_MS);
  lv.puls = setInterval(() => {
    if (state.mode !== "live"){ lvStop(); return; }
    if (document.visibilityState === "visible") lvPuls();
  }, LV.PULS_MS);
  if (!lv.hooked){
    lv.hooked = true;
    document.addEventListener("visibilitychange", () => {
      if (state.mode === "live" && document.visibilityState === "visible"){ lvPuls(); lvLaden(); }
    });
  }
}
function lvStop(){
  if (lv.timer){ clearInterval(lv.timer); lv.timer = null; }
  if (lv.puls){ clearInterval(lv.puls); lv.puls = null; }
}
window.liveMount = liveMount;

/* Gemerkter Stand (2026-12-27): die Liste steht sofort mit dem letzten Stand da ("Stand von …") und frischt
   im Hintergrund auf. Speicher leer, voll oder gesperrt (privates Fenster) -> wie bisher "Lade Aufgaben …". */
const LV_GEMERKT = "qc_live_stand_v1";
function lvGemerktLaden(){
  try {
    const g = JSON.parse(localStorage.getItem(LV_GEMERKT) || "null");
    if (g && g.r && g.r.ok && Number(g.ts) > 0){ lv.daten = g.r; lv.geladen = Number(g.ts); lv.gemerkt = Number(g.ts); }
  } catch(e){}
}
function lvGemerktSichern(r){
  try { localStorage.setItem(LV_GEMERKT, JSON.stringify({ ts: Date.now(), r: r })); }
  catch(e){ try { localStorage.removeItem(LV_GEMERKT); } catch(e2){} }
}
async function lvLaden(){
  if (lv.laedt) return;
  lv.laedt = true;
  if (lv.gemerkt && state.mode === "live") lvRenderKopf();
  try {
    const r = await lvApi("cl_get");
    if (r && r.ok){
      lv.daten = r; lv.fehler = ""; lv.geladen = Date.now(); lv.gemerkt = 0;
      if (!CONFIG.DEMO_MODE) lvGemerktSichern(r);
      const neuste = (r.feed || []).reduce((m, it) => Math.max(m, lvMs(it.ts)), 0);
      if (neuste){ try { localStorage.setItem("qc_live_gesehen", String(Math.max(neuste, lv.grenze))); } catch(e){} }
    } else lv.fehler = (r && r.error) || "Unbekannter Fehler";
  } catch(err){ lv.fehler = lvFehlerText(err); }
  finally { lv.laedt = false; }
  if (state.mode === "live") lvRender();
}

/* ======================= Claude Live: Darstellung ======================= */
function lvGeruest(v){
  let g = $("lv-kopf");
  if (g && v.contains(g)) return;
  dzClear(v);
  [["div", "lv-kopf"], ["section", "lv-stapel"], ["section", "lv-laeuft"], ["section", "lv-aufgaben"], ["section", "lv-fertig"],
   ["div", "lv-hinweis"], ["section", "lv-ergebnisse"], ["section", "lv-verlauf"]].forEach(([tag, id]) => {
    const e = dzEl(tag, id + "-box"); e.id = id; v.appendChild(e);
  });
  $("lv-stapel").hidden = true;                          // erscheint erst, wenn es etwas zu entscheiden gibt
  lv.sigListe = ""; lvSt.gebaut = "";
}
function lvRender(){
  const v = $("live-view");
  if (!v) return;
  lvGeruest(v);
  lvStOhneRuck(lvRenderKopf);
  lvStRender();
  const d = lv.daten;
  if (!d){
    const a = $("lv-aufgaben"); dzClear(a);
    if (lv.fehler && !lv.laedt){
      a.appendChild(dzEl("div", "dz-error", "Claude Live nicht ladbar: " + lv.fehler));
      const b = dzEl("button", "dz-btn", "Nochmal versuchen");
      b.onclick = () => lvLaden();
      a.appendChild(b);
    } else a.appendChild(dzEl("div", "dz-loading", "Lade Aufgaben …"));
    return;
  }
  lvRenderHinweis($("lv-hinweis"), d);
  // Listen nur neu bauen, wenn sich etwas geaendert hat (sonst springt die Seite / klappt zu)
  const sig = JSON.stringify([d.aufgaben, d.ausblenden, (d.feed || []).map(f => f.id + f.ts), lv.verlauf, lv.verlaufAlle,
                              Array.from(lv.offen), Array.from(lv.mehr), Math.floor(Date.now() / 60000), lvSt.alleSig]);
  if (sig === lv.sigListe) return;
  lv.sigListe = sig;
  const l = lvSortieren(d);
  lvRenderLaufend($("lv-laeuft"), l);
  lvRenderAufgaben($("lv-aufgaben"), l);
  lvRenderFertig($("lv-fertig"), l);
  lvRenderErgebnisse($("lv-ergebnisse"), l);
  lvRenderVerlauf($("lv-verlauf"), l);
}

function lvRenderKopf(){
  const k = $("lv-kopf");
  if (!k) return;
  dzClear(k);
  const z = dzEl("div", "lv-kopf-zeile");
  z.appendChild(dzEl("h2", "lv-titel", "Claude Live"));
  const frisch = lv.pulsOk && (Date.now() - lv.pulsOk) < 15000;
  const st = dzEl("span", "lv-verbindung" + (frisch ? " lv-verb-ok" : ""));
  st.appendChild(dzEl("span", "lv-verb-punkt"));
  st.appendChild(document.createTextNode(frisch ? "live" : (lv.pulsOk ? "Verbindung hakt" : "verbinde …")));
  z.appendChild(st);
  const b = dzEl("button", "dz-btn dz-btn-mini dz-right", lv.laedt ? "…" : "↻");
  b.title = "Neu laden"; b.setAttribute("aria-label", "Neu laden");
  b.disabled = lv.laedt;
  b.onclick = () => { lvPuls(); lvLaden(); };
  z.appendChild(b);
  k.appendChild(z);
  const von = lv.geladen ? " von " + lvUhr(lv.geladen) : "";
  if (lv.fehler && lv.daten) k.appendChild(dzEl("div", "dz-warn lv-klein", "Liste nicht aktualisiert (" + lv.fehler + ") – du siehst den Stand" + von + "."));
  else if (lv.gemerkt) k.appendChild(dzEl("div", "dz-mini lv-klein lv-gemerkt", "Stand" + von + (lv.laedt ? " · wird aufgefrischt …" : "")));
  // Fehlen oben Entscheidungen, darf das nicht wie "nichts zu entscheiden" aussehen: Fehler, Uploads und Verworfenes hier melden
  const S = lvSt.server || {};
  if (lv.flFehler && (!lv.pulsAus || Date.now() - lv.pulsAus > 15000)) k.appendChild(dzEl("div", "dz-warn lv-klein", "Entscheidungen nicht aktualisiert (" + lv.flFehler + ")."));
  if (S.wartet) k.appendChild(dzEl("div", "dz-mini lv-klein", "Wird noch hochgeladen: " + S.wartet));
  if (S.meldung) k.appendChild(dzEl("div", "dz-warn lv-klein", "Befehl nicht ganz ausgeführt: " + String(S.meldung.text || "")));
}

// Ein Medium der Live-Flaeche in Teilen laden (parallel), als Blob-URL im Speicher halten.
function lvDatei(m, fortschritt){
  if (lv.dateien.has(m.id)) return lv.dateien.get(m.id);
  const teile = Math.max(1, Number(m.teile) || 1), stuecke = new Array(teile);
  let fertig = 0, naechster = 0;
  const p = new Promise((res, rej) => {
    let aktiv = 0, kaputt = false;
    const los = () => {
      while (!kaputt && aktiv < LV.TEILE_PARALLEL && naechster < teile){
        const i = naechster++;
        aktiv++;
        lvApi("cl_datei", { id: m.id, teil: i }).then(r => {
          aktiv--;
          if (kaputt) return;
          if (!r || !r.ok){ kaputt = true; rej(new Error((r && r.error) || "Teil " + (i + 1) + " nicht ladbar")); return; }
          const bin = atob(r.b64), arr = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
          stuecke[i] = arr; fertig++;
          if (fortschritt) fortschritt(fertig / teile);
          if (fertig === teile) res(URL.createObjectURL(new Blob(stuecke, { type: m.mime || "application/octet-stream" })));
          else los();
        }, err => { aktiv--; if (!kaputt){ kaputt = true; rej(err); } });
      }
    };
    los();
  });
  p.catch(() => lv.dateien.delete(m.id));
  lv.dateien.set(m.id, p);
  return p;
}
function lvDriveLink(link, text){
  const a = dzEl("a", "lv-link", text), u = lvHttps(link);
  if (u){ a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; }
  return a;
}
/* ---------- Hinweis Entscheidungen (unveraendert) ---------- */
function lvRenderHinweis(box, d){
  dzClear(box);
  const j = d.journal || {};
  const zb = (j.zu_bestaetigen || []).length, rz = (j.rueckblick_zu_bestaetigen || []).length;
  const rf = j.rueckblick_faellig || [];
  if (!zb && !rz && !rf.length && !j.fehler){ box.hidden = true; return; }
  box.hidden = false;
  const k = dzEl("div", "lv-hinweis" + (rf.length ? " lv-hinweis-faellig" : ""));
  const teile = [];
  if (zb) teile.push(zb + (zb === 1 ? " Entscheidung" : " Entscheidungen") + " zu bestätigen");
  if (rz) teile.push(rz + (rz === 1 ? " Rückblick" : " Rückblicke") + " zu bestätigen");
  if (rf.length) teile.push(rf.length + (rf.length === 1 ? " Rückblick fällig" : " Rückblicke fällig"));
  k.appendChild(dzEl("span", "lv-hinweis-text", teile.join(" · ") || "Journal"));
  if (j.fehler) k.appendChild(dzEl("div", "dz-mini", "Journal: " + j.fehler));
  const b = dzEl("button", "dz-btn dz-btn-mini", "Ansehen");
  b.onclick = lvZuEntscheidungen;
  k.appendChild(b);
  box.appendChild(k);
}
function lvZuEntscheidungen(){
  const sel = $("mode-select"); if (sel) sel.value = "dz";
  state.mode = "dz"; state.typ = null;
  dzSwitchMode();
  window.scrollTo(0, 0);
}

/* ---------- Listen: aktuell (4 h + alles Laufende/Wartende) vs. Verlauf ---------- */
function lvSortieren(d){
  const aus = new Set((d.ausblenden || []).map(String)), jetzt = Date.now(), auf = d.aufgaben || {};
  const alle = Object.keys(auf).filter(id => !aus.has(id)).map(id => {
    const a = (auf[id] && typeof auf[id] === "object") ? auf[id] : {};
    return { id: id, a: a, st: lvNorm(a.status), ms: lvMs(a.ts) };
  });
  const immer = x => x.st === "wartet" || x.st === "laeuft";
  const warten = alle.filter(x => x.st === "wartet");
  const heute = lvHeute();
  warten.forEach(x => { x.auf = String(x.a.auf || "").trim(); x.w = lvWann(x, heute); });
  warten.sort((x, y) => (x.w.rang - y.w.rang) || (x.w.tag < y.w.tag ? -1 : x.w.tag > y.w.tag ? 1 : 0) || (y.ms - x.ms));
  const aktuell = x => immer(x) || (jetzt - x.ms) <= LV.FENSTER_MS;
  alle.sort((x, y) => (immer(y) - immer(x)) || (immer(x) && (LV_STATUS[x.st].rang - LV_STATUS[y.st].rang)) || (y.ms - x.ms));
  const feed = (d.feed || []).filter(it => it && typeof it === "object").sort((a, b) => lvMs(b.ts) - lvMs(a.ts));
  const fAkt = feed.filter(it => (jetzt - lvMs(it.ts)) <= LV.FENSTER_MS);
  const akt = alle.filter(x => x.st !== "wartet" && aktuell(x));
  return { ich: warten.filter(x => !x.auf), andere: warten.filter(x => x.auf),
           lauf: akt.filter(x => x.st !== "fertig").sort((x, y) => (LV_STATUS[x.st].rang - LV_STATUS[y.st].rang) || (y.ms - x.ms)),
           fertig: akt.filter(x => x.st === "fertig"), aufAlt: alle.filter(x => !aktuell(x)),
           feedAkt: fAkt, feedAlt: feed.slice(fAkt.length), feedGesamt: d.feed_gesamt || feed.length };
}
/* ---------- Warten: Datum und Gruppen (27.12.2026) ---------- */
const LV_WANN = ["Überfällig", "Heute", "Nächste 7 Tage", "Später", "Ohne Datum"];
function lvHeute(){ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function lvTag(v){ return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : ""; }
function lvTage(a, b){ return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5); }
function lvTagKurz(t, heute){
  const n = lvTage(heute, t);
  if (n === 0) return "heute";
  if (n === 1) return "morgen";
  if (n === -1) return "gestern";
  return t.slice(8, 10) + "." + t.slice(5, 7) + "." + (Math.abs(n) > 300 ? t.slice(0, 4) : "");
}
// Welches Datum zaehlt: auf Sandro = Frist (bis), sonst "erst ab"; auf andere = nachhaken, sonst Frist.
function lvWann(x, heute){
  const a = x.a, bis = lvTag(a.bis), ab = lvTag(a.ab), nach = lvTag(a.nachhaken);
  const wartetNoch = !x.auf && ab && ab > heute;            // geparkt: erst ab dann wieder dran
  const tag = x.auf ? (nach || bis) : (wartetNoch ? ab : (bis || ab));
  if (!tag) return { rang: 4, tag: "" };
  if (wartetNoch) return { rang: 3, tag: tag, geparkt: true };
  const n = lvTage(heute, tag), nurAb = !x.auf && !bis;     // "ab" erreicht = heute dran, nie ueberfaellig
  if (n < 0) return { rang: nurAb ? 1 : 0, tag: tag };
  return { rang: n === 0 ? 1 : n < 7 ? 2 : 3, tag: tag };
}
function lvWannText(x, heute){
  const a = x.a, bis = lvTag(a.bis), ab = lvTag(a.ab), nach = lvTag(a.nachhaken), t = [];
  const frist = bis ? (a.bis_ca ? "bis etwa " : "bis ") + lvTagKurz(bis, heute) : "";
  if (x.auf){
    if (lvTag(a.seit)) t.push("seit " + lvTagKurz(a.seit, heute));
    if (nach) t.push(nach <= heute ? "jetzt nachhaken" : "nachhaken ab " + lvTagKurz(nach, heute));
    if (frist) t.push(frist);
  } else {
    if (x.w.geparkt) t.push("erst ab " + lvTagKurz(ab, heute));
    if (frist) t.push(x.w.rang === 0 ? "war fällig " + lvTagKurz(bis, heute) : frist);
  }
  return t.join(" · ");
}
function lvIcon(st){
  const i = dzEl("span", "lv-ic lv-ic-" + st);
  i.setAttribute("aria-label", LV_STATUS[st] ? LV_STATUS[st].text : st);
  i.title = LV_STATUS[st] ? LV_STATUS[st].text : st;
  return i;
}
function lvZeile(key, icon, titel, ms, aufklapp, extraKlasse, unter, dabei){
  const offen = lv.offen.has(key);
  const z = dzEl("div", "lv-zeile" + (offen ? " lv-offen" : "") + (extraKlasse ? " " + extraKlasse : ""));
  const kopf = dzEl("button", "lv-zeile-kopf");
  kopf.type = "button"; kopf.setAttribute("aria-expanded", offen ? "true" : "false");
  kopf.appendChild(icon);
  if (unter == null){
    kopf.appendChild(dzEl("span", "lv-zeile-titel", titel));
    if (dabei) kopf.appendChild(dzEl("span", "lv-zeile-dat", dabei));
    kopf.appendChild(dzEl("span", "lv-zeile-zeit", lvUhr(ms)));
  } else {                                             // wartende Zeilen: Titel, darunter Name und Datum
    const m = dzEl("span", "lv-w-mitte");
    m.appendChild(dzEl("span", "lv-zeile-titel", titel));
    if (unter || dabei) m.appendChild(dzEl("span", "lv-w-unter", [unter, dabei].filter(Boolean).join(" · ")));
    kopf.appendChild(m);
  }
  kopf.onclick = () => { if (lv.offen.has(key)) lv.offen.delete(key); else lv.offen.add(key); lv.sigListe = ""; lvRender(); };
  z.appendChild(kopf);
  if (offen){ const inn = aufklapp(); if (inn) z.appendChild(inn); }
  return z;
}
function lvWarteGruppe(box, id, titel, liste, zahl, zusatz){
  if (!liste.length) return;
  const heute = lvHeute(), g = dzEl("div", "lv-w-gruppe lv-w-" + id), kopf = dzEl("div", "lv-w-kopf");
  if (zahl != null) kopf.appendChild(dzEl("span", "lv-w-zahl", String(zahl)));
  kopf.appendChild(dzEl("span", "lv-w-titel", titel));
  if (zusatz) kopf.appendChild(dzEl("span", "lv-zus", zusatz));
  g.appendChild(kopf);
  const l = dzEl("div", "lv-liste");
  let rang = -1;
  liste.forEach(x => {
    if (x.w.rang !== rang){ rang = x.w.rang; l.appendChild(dzEl("div", "lv-w-wann lv-w-wann-" + rang, LV_WANN[rang])); }
    const wann = lvWannText(x, heute);
    l.appendChild(lvAufgabeZeile(x, (x.auf ? "auf " + x.auf + (wann ? " · " : "") : "") + wann));
  });
  g.appendChild(l);
  box.appendChild(g);
}
function lvAufgabeZeile(x, unter){
  const titel = String(x.a.thema || x.a.chat || "Chat");
  const stText = x.auf ? "wartet auf " + x.auf : (LV_STATUS[x.st] || {}).text || x.st;
  const ic = lvIcon(x.st);
  if (x.auf){ ic.className = "lv-ic lv-ic-andere"; ic.setAttribute("aria-label", stText); ic.title = stText; }
  const dateien = (lvSt.alle || []).filter(e => e.aufgabe && e.aufgabe === x.id);
  return lvZeile("a:" + x.id, ic, titel, x.ms, () => {
    const d = dzEl("div", "lv-zeile-mehr");
    d.appendChild(dzEl("div", "lv-zeile-stand", x.a.stand ? String(x.a.stand) : stText));
    const meta = [stText];
    if (x.a.chat && x.a.chat !== x.a.thema) meta.push(String(x.a.chat));
    meta.push("Stand " + lvZeit(x.ms));
    d.appendChild(dzEl("div", "lv-zeile-meta", meta.join(" · ")));
    if (dateien.length) d.appendChild(lvStDateiListe(dateien));
    return d;
  }, "lv-z-" + (x.auf ? "andere" : x.st), unter, lvStDateienZahl(dateien.length));
}
function lvErgebnisZeile(it){
  const ms = lvMs(it.ts), neu = lv.grenze > 0 && ms > lv.grenze;
  const ic = dzEl("span", "lv-ic lv-ic-ergebnis" + (neu ? " lv-ic-neu" : ""));
  ic.setAttribute("aria-label", neu ? "neues Ergebnis" : "Ergebnis");
  return lvZeile("f:" + it.id, ic, String(it.titel || "Ergebnis"), ms, () => lvKarte(it), neu ? "lv-z-neu" : "");
}
// Kurze Liste: die ersten "start" Zeilen, der Rest hinter einem Knopf (eine einzelne Restzeile wird nicht versteckt)
function lvKurzListe(box, key, zeilen, start, klasse){
  const auf = lv.mehr.has(key), kurz = zeilen.length > start + 1;
  const l = dzEl("div", "lv-liste" + (klasse ? " " + klasse : ""));
  (kurz && !auf ? zeilen.slice(0, start) : zeilen).forEach(x => l.appendChild(lvAufgabeZeile(x)));
  box.appendChild(l);
  if (!kurz) return;
  const b = dzEl("button", "lv-verlauf-knopf", auf ? "▾ Weniger zeigen" : "▸ " + (zeilen.length - start) + " weitere zeigen");
  b.type = "button"; b.setAttribute("aria-expanded", auf ? "true" : "false");
  b.onclick = () => { if (auf) lv.mehr.delete(key); else lv.mehr.add(key); lv.sigListe = ""; lvRender(); };
  box.appendChild(b);
}
function lvRenderLaufend(box, l){
  dzClear(box);
  const n = st => l.lauf.filter(x => x.st === st).length, zus = [];
  if (n("laeuft")) zus.push(n("laeuft") + (n("laeuft") === 1 ? " läuft" : " laufen"));
  if (n("fehler")) zus.push(n("fehler") + " mit Fehler");
  if (n("pausiert")) zus.push(n("pausiert") + " pausiert");
  const kopf = dzEl("div", "lv-sect-kopf");
  kopf.appendChild(dzEl("span", "dz-sect", "Aufgaben"));
  kopf.appendChild(dzEl("span", "lv-zus", zus.join(" · ") || "gerade läuft nichts"));
  box.appendChild(kopf);
  // Am breiten Bildschirm stehen die Zeilen zweispaltig, da passt das Doppelte in dieselbe Hoehe.
  const breit = document.documentElement.classList.contains("pc-breit") && window.innerWidth >= 900;
  if (l.lauf.length) lvKurzListe(box, "lauf", l.lauf, LV.LAUF_START * (breit ? 2 : 1), "lv-lauf");
}
function lvRenderAufgaben(box, l){
  dzClear(box);
  // Die grosse Zahl zaehlt nur, was jetzt dran ist: nicht "auf andere", und Geparktes steht daneben als "erst spaeter".
  const spaeter = l.ich.filter(x => x.w.geparkt).length, jetzt = l.ich.length - spaeter;
  lvWarteGruppe(box, "ich", jetzt === 1 ? "wartet auf dich" : "warten auf dich", l.ich, jetzt,
                spaeter ? "+ " + spaeter + " erst später" : "");
  if (!l.ich.length) box.appendChild(dzEl("div", "lv-w-nichts", "Nichts wartet auf dich."));
  lvWarteGruppe(box, "andere", "Du wartest auf andere", l.andere, null, "");
}
function lvRenderFertig(box, l){
  dzClear(box);
  box.hidden = !l.fertig.length;
  if (!l.fertig.length) return;
  const kopf = dzEl("div", "lv-sect-kopf");
  kopf.appendChild(dzEl("span", "dz-sect", "Erledigt"));
  kopf.appendChild(dzEl("span", "lv-zus", "letzte 4 Stunden"));
  box.appendChild(kopf);
  lvKurzListe(box, "fertig", l.fertig, LV.FERTIG_START, "");
}
function lvRenderErgebnisse(box, l){
  dzClear(box);
  box.hidden = !l.feedAkt.length;
  if (!l.feedAkt.length) return;
  const kopf = dzEl("div", "lv-sect-kopf");
  kopf.appendChild(dzEl("span", "dz-sect", "Ergebnisse"));
  box.appendChild(kopf);
  const liste = dzEl("div", "lv-liste");
  l.feedAkt.forEach(it => liste.appendChild(lvErgebnisZeile(it)));
  box.appendChild(liste);
}
function lvRenderVerlauf(box, l){
  dzClear(box);
  lvStAlleDateien(box);
  const n = l.aufAlt.length + l.feedAlt.length;
  if (!n) return;
  const b = dzEl("button", "lv-verlauf-knopf", (lv.verlauf ? "▾ " : "▸ ") + "Verlauf (" + n + ")");
  b.type = "button";
  b.onclick = () => { lv.verlauf = !lv.verlauf; lv.sigListe = ""; lvRender(); };
  box.appendChild(b);
  if (!lv.verlauf) return;
  const alle = l.aufAlt.map(x => ({ ms: x.ms, el: () => lvAufgabeZeile(x) }))
    .concat(l.feedAlt.map(it => ({ ms: lvMs(it.ts), el: () => lvErgebnisZeile(it) })))
    .sort((a, b) => b.ms - a.ms);
  const zeigen = lv.verlaufAlle ? alle : alle.slice(0, LV.VERLAUF_START);
  const liste = dzEl("div", "lv-liste lv-verlauf-liste");
  zeigen.forEach(x => liste.appendChild(x.el()));
  box.appendChild(liste);
  if (alle.length > zeigen.length){
    const m = dzEl("button", "dz-btn dz-btn-mini lv-mehr", "Ältere zeigen (" + (alle.length - zeigen.length) + ")");
    m.onclick = () => { lv.verlaufAlle = true; lv.sigListe = ""; lvRender(); };
    box.appendChild(m);
  }
  if (l.feedGesamt > (l.feedAkt.length + l.feedAlt.length))
    box.appendChild(dzEl("div", "dz-mini", "Noch ältere Ergebnisse liegen im Archiv (claude-live-archiv.jsonl)."));
}

/* ---------- Ergebnis-Karte (beim Aufklappen) ---------- */
function lvKarte(it){
  const k = dzEl("article", "lv-karte");
  const meta = dzEl("div", "lv-meta");
  if (it.von) meta.appendChild(dzEl("span", "lv-von", String(it.von)));
  meta.appendChild(dzEl("span", "lv-zeit", lvZeit(lvMs(it.ts))));
  k.appendChild(meta);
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

/* ---------- Medien im Feed (wie bisher: cl_media aus claude-live-media) ---------- */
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
  }
}
function lvVideo(name){
  const box = dzEl("div", "lv-video"), schon = lv.fertig.get("M:" + name);
  const zeigen = url => {
    const vid = dzEl("video", "lv-vid");
    vid.src = url; vid.controls = true; vid.playsInline = true; vid.setAttribute("playsinline", ""); vid.preload = "metadata";
    box.appendChild(vid);
  };
  if (schon && schon.url){ zeigen(schon.url); return box; }
  box.appendChild(dzEl("span", "lv-bild-text", "Video lädt …"));
  lvBeobachten(box, async () => {
    const m = await lvMedium(name, false);
    dzClear(box);
    if (m.url) zeigen(m.url);
    else if (m.link) box.appendChild(lvDriveLink(m.link, "Video (" + lvGroesse(m.groesse) + ") in Drive öffnen"));
    else box.appendChild(dzEl("span", "lv-bild-text", m.fehlt ? "Video ist noch nicht im Drive angekommen." : ("Video nicht ladbar: " + (m.fehler || ""))));
  });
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
      "demo-6": { thema: "Angebot freigeben", status: "wartet", stand: "Passt der Text so?", bis: tag(-2), ts: iso(jetzt - 50 * 3600e3) },
      "demo-7": { thema: "Bestellung abschicken", status: "wartet", stand: "Korb ist voll, du bestellst.", bis: tag(0), ts: iso(jetzt - 9 * 3600e3) },
      "demo-8": { thema: "Skripte für die nächste Runde durchgehen und danach dein Go geben", status: "wartet", stand: "Zehn Skripte liegen bereit.", bis: tag(6), bis_ca: true, ts: iso(jetzt - 8 * 3600e3) },
      "demo-9": { thema: "Zusatztreiber installieren", status: "wartet", stand: "Erst nächste Woche dran.", ab: tag(7), ts: iso(jetzt - 7 * 3600e3) },
      "demo-10": { thema: "Rückmeldung zum Angebot", status: "wartet", auf: "Erika Muster", seit: tag(-1), nachhaken: tag(3), stand: "Nachricht ist raus.", ts: iso(jetzt - 7 * 3600e3) },
      "demo-11": { thema: "Entscheidung zur Richtung", status: "wartet", auf: "Max", seit: tag(-4), stand: "Bewusst nicht drängen.", ts: iso(jetzt - 7 * 3600e3) },
      "demo-2": { thema: "Endvideos rendern", chat: "exasync-posts", status: "laeuft", stand: "3 von 5 Videos sind gerendert.", ts: iso(jetzt - 3 * 60e3) },
      "demo-3": { thema: "Trainingsplan", chat: "jefit-plan", status: "fertig", stand: "Neuer Plan ist aktiv.", ts: iso(jetzt - 5 * 3600e3) },
      "demo-5": { thema: "Render-Lauf", chat: "PC-Brücke", status: "fehler", stand: "Fehler (Exit 1) – Details in der Ergebnisdatei.", ts: iso(jetzt - 40 * 60e3) },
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
  if (action === "cl_puls"){
    // Demo/Test: window.lvDemoStapel = {projekt, seq, sprung, eintraege:[{nr, projekt, typ, titel, stand, frage, frist, v,
    // medien:[{id,url,mime,groesse,teile}]}], gezeigt:[… nur_zeigen:true], wartet, meldung}
    if (window.lvDemoFehler) return { ok: false, error: String(window.lvDemoFehler) };
    const S = window.lvDemoStapel || { projekt: "Demo", seq: 0, eintraege: [] };
    const r = { ok: true, jetzt: Date.now(), stapel: S, cl_stand: LV_DEMO.stand || 1 };
    if (Number(x.seq) !== Number(S.seq)) r.alle = window.lvDemoAlle || [];
    window.lvDemoOffen = x.offen;
    return r;
  }
  if (action === "cl_datei"){
    let m = null;
    const D = window.lvDemoStapel || {};
    (D.eintraege || []).concat(D.gezeigt || []).forEach(e => (e.medien || []).forEach(y => { if (y.id === x.id) m = y; }));
    if (!m) return { ok: false, error: "Demo: unbekannte Datei" };
    return fetch(m.url).then(r => r.arrayBuffer()).then(buf => {
      const teile = Math.max(1, Number(m.teile) || 1), gr = Math.ceil(buf.byteLength / teile);
      const u8 = new Uint8Array(buf, x.teil * gr, Math.min(gr, buf.byteLength - x.teil * gr));
      let bin = ""; for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
      return new Promise(res => setTimeout(() => res({ ok: true, teil: x.teil, teile: teile, groesse: buf.byteLength, b64: btoa(bin) }), 300));
    });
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
