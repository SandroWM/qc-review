/* Claude Live — Entscheidungen zum Wischen (Review-Stapel, 2026-12-22). Laedt nach live.js.
   Regel von Sandro (27.12.2026): Ganz oben steht NUR, was er entscheiden muss, also Eintraege mit einer Frage in einem
   Satz (Feld frage), nach Dringlichkeit: Frist zuerst, dann am laengsten wartend. Die Reihenfolge kommt fertig vom
   Backend. Ist nichts zu entscheiden, verschwindet der Block ganz.
   Eintraege ohne Frage stehen bei ihrer Aufgabe und unten unter "Alle Dateien", nie oben. Ausnahme "Zeig mir …"
   (zeigen/springen): 15 Minuten eingeblendet, mit "Schließen", zaehlt nicht als Entscheidung.
   Eintrag = Video, Bild, Bildvergleich, Link, Tabelle oder Text mit fester Nummer (M1, M2 …). Wischen links/rechts (am PC
   Pfeiltasten oder ‹ ›). Beim Weiterwischen stoppt das Video. Ueber dem Videoregler (unterer Rand) wird
   nicht gewischt, damit Spulen und Wischen sich nicht stoeren.
   Die Ansicht springt nie weg: Kommt eine neue Fassung, bleibt die offene stehen (Hinweis antippen zeigt die neue).
   Entschiedenes zeigt kurz den neuen Stand und faellt dann heraus, aber nie mitten in einem laufenden Video.
   Nur der Befehl "springen" bewegt die Ansicht absichtlich.
   Backend: cl_puls (Entscheidungen, Gezeigtes, "alle" Eintraege mit Fassungen) / cl_datei (Medien in Teilen).
   Die Seite meldet bei jedem Puls die gerade offene Nummer (Backend schreibt PC-Bruecke/Live/_gerade-offen.json).
   XSS-Politik: nur textContent, Links nur https, Medien als Blob-URL. */

const LV_ST_GEMERKT = "qc_live_stapel_v1", LV_ST_ZU = "qc_live_zu_v1", LV_ST_RAUS_MS = 7000;
const lvSt = { server: null, liste: [], idx: 0, akt: null, pinned: false, raus: false, idxRaus: 0, rausSeit: 0, hinweis: "",
               sprungSeq: -1, seq: -1, alle: [], alleSig: "", zeit: {}, anzeige: {}, gebaut: "", koerper: "",
               standBlitz: false, richtung: 0, video: null, blobs: [], hooked: false, gemerkt: false, merkText: "",
               zu: { seq: 0, ids: [] }, hin: false, beob: null };

/* ---------- Puls (alle 3 s) ---------- */
async function lvPuls(){
  if (lv.pulst) return;
  lv.pulst = true;
  let r = null;
  try {
    const o = lvSt.akt;
    const extra = { seq: lvSt.seq, offen: o ? { nr: o.e.nr, projekt: o.e.projekt, v: o.e.v } : { nr: null, projekt: lvSt.server ? lvSt.server.projekt : "" } };
    r = await lvApi("cl_puls", extra);
    if (r && r.ok){
      lv.pulsOk = Date.now(); lv.pulsAus = 0; lv.flFehler = r.fehler || "";
      if (r.alle){ lvSt.alle = r.alle; lvSt.alleSig = String(r.stapel ? r.stapel.seq : 0) + ":" + r.alle.length; }
      if (r.stapel){ lvSt.seq = r.stapel.seq; lvStUebernehmen(r.stapel); lvStNachziehen(); }
      if (r.cl_stand && lv.clStand && r.cl_stand !== lv.clStand) lvLaden();
      if (r.cl_stand) lv.clStand = r.cl_stand;
    } else lv.flFehler = (r && r.error) || "Puls fehlgeschlagen";
  } catch(err){ lv.flFehler = lvFehlerText(err); }
  finally { lv.pulst = false; }
  if (!(r && r.ok) && !lv.pulsAus) lv.pulsAus = Date.now();
  if (state.mode === "live"){ lvRender(); lvStHin(); }
}
// "springen"/"zeigen" holt den Block ins Bild, auch wenn Sandro gerade weiter unten liest.
function lvStHin(){
  const box = $("lv-stapel");
  if (!lvSt.hin || !box) return;
  lvSt.hin = false;
  const leiste = document.querySelector(".topbar");            // klebt oben, am Handy hoeher als am PC
  box.style.scrollMarginTop = ((leiste ? leiste.offsetHeight : 0) + 10) + "px";
  box.scrollIntoView({ block: "start", behavior: "smooth" });
}

/* ---------- Was steht oben? ---------- */
function lvStId(e){ return e.projekt + "|" + e.nr; }           // neue Nummern sind eindeutig, M1 und M2 gibt es im Altbestand zweimal
function lvStSprungNr(S){ return S && S.sprung ? Number(S.sprung.seq) || 0 : 0; }
function lvStOben(S){                                         // Entscheidungen (nur mit Frage), dahinter Gezeigtes
  const zu = lvSt.zu.seq === lvStSprungNr(S) ? lvSt.zu.ids : [];
  return (S.eintraege || []).filter(e => e.frage).concat((S.gezeigt || []).filter(e => zu.indexOf(lvStId(e)) < 0));
}
function lvStSchliessen(e){                                   // Gezeigtes wegklicken; gilt, bis wieder etwas gezeigt wird
  const seq = lvStSprungNr(lvSt.server);
  if (lvSt.zu.seq !== seq) lvSt.zu = { seq: seq, ids: [] };
  lvSt.zu.ids.push(lvStId(e));
  try { sessionStorage.setItem(LV_ST_ZU, JSON.stringify(lvSt.zu)); } catch(x){}
  lvSt.liste = lvStSeiten(lvStOben(lvSt.server || {}));
  lvStGehe(lvSt.idx, 0);
}
// Letzte Entscheidungen im Geraet merken: beim Oeffnen stehen sie sofort da, statt nach 2 s alles nach unten zu schieben.
function lvStMerken(S){
  if (CONFIG.DEMO_MODE && !window.lvDemoMerken) return;
  const t = JSON.stringify({ projekt: S.projekt, eintraege: (S.eintraege || []).filter(e => e.frage) });
  if (t === lvSt.merkText) return;
  lvSt.merkText = t;
  try { localStorage.setItem(LV_ST_GEMERKT, t); } catch(e){ try { localStorage.removeItem(LV_ST_GEMERKT); } catch(e2){} }
}
function lvStGemerktLaden(){
  try { const z = JSON.parse(sessionStorage.getItem(LV_ST_ZU) || "null"); if (z && Array.isArray(z.ids)) lvSt.zu = z; } catch(e){}
  try {
    const S = JSON.parse(localStorage.getItem(LV_ST_GEMERKT) || "null");
    if (!S || !Array.isArray(S.eintraege) || !S.eintraege.length) return;
    lvSt.server = S; lvSt.gemerkt = true;
    lvSt.liste = lvStSeiten(lvStOben(S)); lvSt.idx = 0; lvSt.akt = lvSt.liste[0] || null;
  } catch(e){}
}

/* ---------- Seiten: ein Eintrag = eine Seite; Bildvergleich "nacheinander" = zwei Seiten (M2a, M2b) ---------- */
function lvStModus(e){ return lvSt.anzeige[lvStId(e)] || e.anzeige || "nebeneinander"; }
function lvStSeiten(eintraege){
  const out = [];
  (eintraege || []).forEach(e => {
    if (e.typ === "vergleich" && lvStModus(e) === "nacheinander" && (e.medien || []).length >= 2){
      out.push({ e: e, teil: 0 }); out.push({ e: e, teil: 1 });
    } else out.push({ e: e, teil: null });
  });
  return out;
}
function lvStGleich(a, b){ return a && b && lvStId(a.e) === lvStId(b.e) && a.teil === b.teil; }
function lvStStandAus(e){ return (lvSt.alle || []).find(a => lvStId(a) === lvStId(e)) || null; }

function lvStUebernehmen(S){
  const alteListe = lvSt.liste, still = lvSt.gemerkt;          // still = bisher nur der gemerkte Stand: ohne Hinweis ersetzen
  lvSt.gemerkt = false;
  lvSt.server = S;
  lvStMerken(S);
  const neu = lvStSeiten(lvStOben(S));
  if (S.sprung && S.sprung.seq !== lvSt.sprungSeq){            // Befehl "springen" (oder "zeigen"): absichtlich hinbewegen
    const erstes = lvSt.sprungSeq === -1;
    lvSt.sprungSeq = S.sprung.seq;
    if (!erstes || (Date.now() - Number(S.sprung.ts || 0)) < 120000){
      const i = neu.findIndex(p => p.e.nr === S.sprung.nr && (!S.sprung.projekt || p.e.projekt === S.sprung.projekt));
      if (i >= 0){ lvSt.liste = neu; lvStGehe(i, 0); lvSt.hin = true; return; }
    }
  }
  const akt = lvSt.akt;
  let i = akt ? neu.findIndex(p => lvStGleich(p, akt)) : -1;
  if (akt && i < 0) i = neu.findIndex(p => p.e.v === akt.e.v && p.teil === akt.teil);   // in ein anderes Projekt umgehaengt: dieselbe Karte
  lvSt.liste = neu;
  if (!akt || (still && (i < 0 || !lvSt.idx))){                // nichts offen oder gerade erst geoeffnet: das Dringendste
    lvSt.idx = 0; lvSt.akt = neu[0] || null; lvSt.pinned = lvSt.raus = false; lvSt.hinweis = "";
    return;
  }
  if (i >= 0){
    lvSt.idx = i; lvSt.raus = false;
    if (neu[i].e.v === akt.e.v){
      if (neu[i].e.stand !== akt.e.stand || neu[i].e.notiz !== akt.e.notiz) lvSt.standBlitz = true;
      lvSt.akt = neu[i]; lvSt.pinned = false; lvSt.hinweis = "";
    } else {
      lvSt.pinned = true;                                       // neue Fassung: erst auf Antippen oder nach dem Weiterwischen
      lvSt.hinweis = neu[i].e.nr + " ist überarbeitet. Antippen zeigt die neue Fassung.";
    }
    return;
  }
  // Der offene Eintrag steht nicht mehr oben (entschieden, bei jemand anderem, herausgenommen): kurz mit Grund stehen lassen
  const info = lvStStandAus(akt.e), k = alteListe.findIndex(p => lvStGleich(p, akt));
  if (!lvSt.raus){
    lvSt.idxRaus = alteListe.slice(0, Math.max(0, k)).filter(p => neu.some(q => lvStGleich(q, p))).length;
    lvSt.rausSeit = akt.e.nur_zeigen && !(info && info.stand !== akt.e.stand) ? 0 : Date.now();   // Einblendung abgelaufen: sofort weg
  }
  if (info && (info.stand !== akt.e.stand || info.notiz !== akt.e.notiz)){
    lvSt.akt = { e: Object.assign({}, akt.e, { stand: info.stand, notiz: info.notiz }), teil: akt.teil };
    lvSt.standBlitz = true;
  }
  lvSt.raus = lvSt.pinned = true;
  lvSt.hinweis = !info ? "Herausgenommen."
    : info.stand === "freigegeben" ? "Freigegeben, fällt gleich heraus."
    : info.stand === "aendern" ? "Wird geändert und kommt danach wieder nach oben."
    : info.auf ? "Liegt jetzt bei " + info.auf + ", fällt gleich heraus."
    : "Herausgenommen, steht weiter unter „Alle Dateien“.";
}
// Entschiedenes faellt nach ein paar Sekunden von selbst heraus, aber nie mitten in einem laufenden Video
function lvStNachziehen(){
  const v = lvSt.video;
  if (!lvSt.raus || Date.now() - lvSt.rausSeit < LV_ST_RAUS_MS || (v && !v.paused && !v.ended)) return;
  lvStGehe(lvSt.idxRaus < lvSt.liste.length ? lvSt.idxRaus : 0, 1);
}

/* ---------- Navigation ---------- */
function lvStVideoAnhalten(){
  if (lvSt.beob){ lvSt.beob.disconnect(); lvSt.beob = null; }
  const v = lvSt.video;
  if (v){
    try { if (lvSt.akt) lvSt.zeit[lvSt.akt.e.v] = v.currentTime; v.pause(); } catch(e){}
  }
  lvSt.video = null;
}
function lvStGehe(i, richtung){
  lvStVideoAnhalten();
  const n = lvSt.liste.length;
  lvSt.idx = n ? Math.max(0, Math.min(n - 1, i)) : 0;
  lvSt.akt = lvSt.liste[lvSt.idx] || null;
  lvSt.pinned = lvSt.raus = false; lvSt.hinweis = ""; lvSt.richtung = richtung || 0;
  lvSt.koerper = ""; lvSt.gebaut = "";
  if (state.mode === "live") lvStRender();
}
function lvStWeiter(d){
  const n = lvSt.liste.length;
  if (!n){ if (lvSt.akt) lvStGehe(0, d); return; }
  let i = lvSt.raus ? (d > 0 ? lvSt.idxRaus : lvSt.idxRaus - 1) : lvSt.idx + d;
  if (!lvSt.raus && !lvSt.pinned && (i < 0 || i >= n)){ lvStAnschlag(d); return; }
  lvStGehe(i, d);
}
function lvStAnschlag(d){
  const k = $("lvs-karte"); if (!k) return;
  k.classList.remove("lv-anschlag-l", "lv-anschlag-r"); void k.offsetWidth;
  k.classList.add(d > 0 ? "lv-anschlag-r" : "lv-anschlag-l");
}

/* ---------- Darstellung ---------- */
const LV_STAND = { offen: { t: "offen", k: "offen" }, freigegeben: { t: "✓ freigegeben", k: "frei" }, aendern: { t: "✎ ändern", k: "aendern" } };
function lvStNrText(p){ return p.e.nr + (p.teil === 0 ? "a" : p.teil === 1 ? "b" : ""); }

// Der Block waechst oder schrumpft: Was Sandro weiter unten gerade liest, bleibt stehen. Chrome und Firefox machen das
// selbst, Safari (iPhone) nicht.
const LV_ANKER = !!(window.CSS && CSS.supports && CSS.supports("overflow-anchor", "auto"));
function lvStOhneRuck(fn){
  const box = $("lv-stapel"), danach = LV_ANKER || !box ? null : box.nextElementSibling;
  const vorher = danach ? danach.getBoundingClientRect().top : 0;
  fn();
  if (danach && vorher < 60) window.scrollBy(0, danach.getBoundingClientRect().top - vorher);
}
function lvStRender(){
  const box = $("lv-stapel");
  if (!box) return;
  lvStHooks(box);
  const p = lvSt.akt, offen = new Set(lvSt.liste.filter(q => q.e.frage).map(q => lvStId(q.e))).size;
  const sig = JSON.stringify([p ? [lvStId(p.e), p.e.v, p.teil, p.e.titel, p.e.stand, p.e.notiz, p.e.bereich, p.e.frage, p.e.frist, p.e.frist_ca, p.e.nur_zeigen] : null,
                              lvSt.idx, lvSt.liste.length, offen, lvSt.hinweis, lvSt.raus, lvHeute()]);
  if (sig === lvSt.gebaut && !lvSt.standBlitz) return;
  lvSt.gebaut = sig;
  lvStOhneRuck(() => lvStBauen(box, p, offen));
}
function lvStBauen(box, p, offen){
  box.hidden = !p;                                            // nichts zu entscheiden: der Block verschwindet ganz
  if (!p){ lvStVideoAnhalten(); dzClear(box); lvSt.koerper = ""; lvSt.standBlitz = false; return; }
  let karte = $("lvs-karte");
  if (!karte || !box.contains(karte)){
    dzClear(box);
    const ueber = dzEl("div", "lv-w-kopf"); ueber.id = "lvs-ueber";
    box.appendChild(ueber);
    karte = dzEl("div", "lvs-karte"); karte.id = "lvs-karte";
    ["kopf", "hinweis", "koerper"].forEach(x => { const d = dzEl("div", "lvs-" + x); d.id = "lvs-" + x; karte.appendChild(d); });
    box.appendChild(karte);
    lvSt.koerper = "";
  }
  const ueber = $("lvs-ueber");
  dzClear(ueber);
  if (offen) ueber.appendChild(dzEl("span", "lv-w-zahl", String(offen)));
  ueber.appendChild(dzEl("span", "lv-w-titel", offen ? (offen === 1 ? "Entscheidung für dich" : "Entscheidungen für dich")
                                                     : p.e.nur_zeigen ? "Gerade gezeigt" : "Nichts mehr zu entscheiden"));
  lvStKopf($("lvs-kopf"), p);
  const hin = $("lvs-hinweis");
  dzClear(hin); hin.hidden = !lvSt.hinweis;
  if (lvSt.hinweis && !lvSt.raus){                            // neue Fassung: antippbar
    const b = dzEl("button", "lvs-hin-knopf", lvSt.hinweis);
    b.type = "button"; b.onclick = () => lvStGehe(lvSt.idx, 0);
    hin.appendChild(b);
  } else if (lvSt.hinweis) hin.appendChild(dzEl("span", null, lvSt.hinweis));
  const kk = lvStId(p.e) + "|" + p.e.v + "|" + p.teil + "|" + (p.e.typ === "vergleich" ? lvStModus(p.e) : "");
  if (kk !== lvSt.koerper){
    lvSt.koerper = kk;
    const k = $("lvs-koerper");
    lvStVideoAnhalten();
    dzClear(k);
    lvStKoerper(k, p);
    if (lvSt.richtung){
      karte.classList.remove("lv-rein-l", "lv-rein-r"); void karte.offsetWidth;
      karte.classList.add(lvSt.richtung > 0 ? "lv-rein-r" : "lv-rein-l");
      lvSt.richtung = 0;
    }
    lvStVorladen();
  }
}
// Etikett rechts neben dem Titel: Frist, solange offen; sonst der Stand
function lvStEtikett(e){
  if (e.stand && e.stand !== "offen"){ const st = LV_STAND[e.stand] || LV_STAND.offen; return dzEl("span", "lvs-stand lvs-stand-" + st.k, st.t); }
  const tag = lvTag(e.frist);
  if (!tag || !e.frage) return null;
  const heute = lvHeute(), n = lvTage(heute, tag), wort = (e.frist_ca ? "etwa " : "") + lvTagKurz(tag, heute);
  return dzEl("span", "lvs-stand lvs-frist-" + (n < 0 ? "vorbei" : n ? "bald" : "heute"), n < 0 ? "fällig seit " + wort : n ? "bis " + wort : wort);
}

function lvStKopf(k, p){
  dzClear(k);
  const seiten = lvSt.liste.length, z1 = dzEl("div", "lvs-zeile1");
  if (seiten > 1 || (lvSt.raus && seiten)){
    const zur = dzEl("button", "lvs-pfeil", "‹"); zur.type = "button"; zur.setAttribute("aria-label", "Vorheriger Eintrag");
    zur.onclick = () => lvStWeiter(-1);
    const vor = dzEl("button", "lvs-pfeil", "›"); vor.type = "button"; vor.setAttribute("aria-label", "Nächster Eintrag");
    vor.onclick = () => lvStWeiter(1);
    z1.appendChild(zur);
    z1.appendChild(dzEl("span", "lvs-pos", lvSt.raus ? "noch " + seiten : p.e.nur_zeigen ? "gezeigt"
                                                     : (lvSt.idx + 1) + " von " + lvSt.liste.filter(q => q.e.frage).length));
    z1.appendChild(vor);
  }
  if (p.e.nur_zeigen){
    z1.appendChild(dzEl("span", "lvs-nurzeig", "Nur zum Ansehen"));
    const zu = dzEl("button", "dz-btn dz-btn-mini lvs-zu", "Schließen");
    zu.type = "button"; zu.onclick = () => lvStSchliessen(p.e);
    z1.appendChild(zu);
  } else if (p.e.bereich) z1.appendChild(dzEl("span", "lvs-projekt", p.e.bereich));   // Bereich dieses Eintrags, z. B. Einkauf
  if (z1.firstChild) k.appendChild(z1);
  const z2 = dzEl("div", "lvs-zeile2");
  z2.appendChild(dzEl("span", "lvs-nr", lvStNrText(p)));
  const tt = dzEl("div", "lvs-titelbox");
  tt.appendChild(dzEl("div", "lvs-titel", String(p.e.titel || "")));
  const mz = dzEl("div", "lvs-meta");
  (p.e.medien || []).forEach((m, i) => {
    const u = lvHttps(m.link);
    if (!u || (p.teil != null && p.teil !== i)) return;
    const a = dzEl("a", "lvs-drive", p.e.medien.length > 1 && p.teil == null ? (i ? "B" : "A") + " in Drive ↗" : "Drive ↗");
    a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
    mz.appendChild(a);
  });
  if (mz.firstChild) tt.appendChild(mz);
  z2.appendChild(tt);
  const et = lvStEtikett(p.e);
  if (et){
    if (lvSt.standBlitz) et.classList.add("lvs-blitz");
    z2.appendChild(et);
  }
  lvSt.standBlitz = false;
  k.appendChild(z2);
  if (p.e.frage) k.appendChild(dzEl("div", "lvs-frage" + (lvSt.raus ? " lvs-frage-alt" : ""), String(p.e.frage)));
  if (p.e.stand === "aendern" && p.e.notiz) k.appendChild(dzEl("div", "lvs-notiz", "Ändern: " + p.e.notiz));
}

// Langes nur angerissen, damit die Listen darunter in Reichweite bleiben
function lvStKuerzen(k, el){
  k.appendChild(el);
  if (el.scrollHeight < window.innerHeight * 0.45 + 80) return;
  el.classList.add("lvs-kurz");
  const b = dzEl("button", "dz-btn dz-btn-mini lvs-ganz", "Ganz lesen");
  b.type = "button";
  b.onclick = () => { b.textContent = el.classList.toggle("lvs-kurz") ? "Ganz lesen" : "Weniger zeigen"; };
  k.appendChild(b);
}
// Text aus .md/.txt: Ueberschrift, Liste, Tabelle, **fett**, `Code` und https-Links als DOM (nie als HTML). Alles andere bleibt, wie es ist.
function lvStInline(el, s){
  const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https:\/\/[^\s)]+|[^\s():]+)\)|https:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]]/g;
  let ab = 0, m;
  while ((m = re.exec(s))){
    if (m.index > ab) el.appendChild(document.createTextNode(s.slice(ab, m.index)));
    if (m[1]){ const b = dzEl("b"); lvStInline(b, m[1]); el.appendChild(b); }
    else if (m[2]) el.appendChild(dzEl("code", "", m[2]));
    else if (m[4] && !/^https:/.test(m[4])) el.appendChild(document.createTextNode(m[3]));   // Verweis auf eine andere Datei: nur der Name
    else el.appendChild(lvDriveLink(m[4] || m[0], m[3] || m[0]));
    ab = m.index + m[0].length;
  }
  if (ab < s.length) el.appendChild(document.createTextNode(s.slice(ab)));
}
const LV_ST_TABZEILE = /^\s*\|.*\|\s*$/;
function lvStTextTabelle(zeilen){
  const teilen = z => z.trim().slice(1, -1).replace(/\\\|/g, "\u0001").split("|").map(s => s.replace(/\u0001/g, "|").trim());
  let r = zeilen.map(teilen), kopf = null;
  if (r.length > 1 && r[1].every(s => /^:?-+:?$/.test(s))){ kopf = r[0]; r = r.slice(2); }
  const w = dzEl("div", "lv-tab-wrap"), tab = dzEl("table", "lv-tab"), tb = dzEl("tbody");
  const reihe = (z, tag) => { const tr = dzEl("tr"); z.forEach(s => { const c = dzEl(tag); lvStInline(c, s); tr.appendChild(c); }); return tr; };
  if (kopf){ const th = dzEl("thead"); th.appendChild(reihe(kopf, "th")); tab.appendChild(th); }
  r.forEach(z => tb.appendChild(reihe(z, "td")));
  tab.appendChild(tb); w.appendChild(tab);
  return w;
}
function lvStText(text, titel){
  const box = dzEl("div", "lv-text lv-fl-text"), kern = s => String(s || "").replace(/[*`#\s]+/g, " ").trim().toLowerCase();
  const zeilen = String(text).replace(/\r/g, "").split("\n");
  let abstand = false;
  for (let i = 0; i < zeilen.length; i++){
    const z = zeilen[i];
    if (!z.trim() || /^\s*([-*_])\1{2,}\s*$/.test(z)){ abstand = !!box.firstChild; continue; }
    if (LV_ST_TABZEILE.test(z)){
      const ab = i;
      while (i + 1 < zeilen.length && LV_ST_TABZEILE.test(zeilen[i + 1])) i++;
      const tab = lvStTextTabelle(zeilen.slice(ab, i + 1));
      tab.classList.add("lvs-abs"); box.appendChild(tab); abstand = true;
      continue;
    }
    const h = /^ {0,3}#{1,6}\s+(.+)$/.exec(z), l = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.+)$/.exec(z);
    if (h && !box.firstChild && kern(h[1]) === kern(titel)) continue;           // steht schon als Titel darueber
    const el = dzEl("div", h ? "lvs-h" : l ? "lvs-li" + (l[1].length > 1 ? " lvs-li-2" : "") : "");
    let ziel = el;
    if (l){ el.appendChild(dzEl("span", "lvs-li-z", /\d/.test(l[2]) ? l[2] : "•")); ziel = dzEl("span"); el.appendChild(ziel); }
    lvStInline(ziel, h ? h[1] : l ? l[3] : z.replace(/^\s*>\s?/, ""));
    if (abstand) el.classList.add("lvs-abs");
    abstand = false;
    box.appendChild(el);
  }
  return box;
}
// Die Antwort traegt hoechstens 4.000 Zeichen Text (gekuerzt endet er auf „…“). Laengere Dateien hier ganz nachladen, nie still abbrechen.
function lvStTextKarte(k, e){
  const m = (e.medien || [])[0], w = dzEl("div", "lvs-text"), t = String(e.text);
  k.appendChild(w);
  lvStKuerzen(w, lvStText(t, e.titel));
  if (t.length < 3990 || !/…$/.test(t)) return;
  const hin = dzEl("div", "dz-mini lv-klein lvs-rest", m ? "Das ist der Anfang, der Rest wird geladen …" : "Das ist nur der Anfang. Der Text war zu lang für die Seite.");
  w.appendChild(hin);
  if (!m) return;
  lvDatei(m).then(u => { lvStMerke(m.id); return fetch(u); }).then(r => r.text()).then(ganz => {
    if (!w.isConnected) return;
    const auf = !!w.querySelector(".lvs-ganz") && !w.querySelector(".lvs-kurz");
    lvStOhneRuck(() => {
      dzClear(w);
      lvStKuerzen(w, lvStText(ganz, e.titel));
      const b = auf && w.querySelector(".lvs-ganz"); if (b) b.click();
    });
  }).catch(() => { hin.className = "dz-warn lv-klein lvs-rest"; hin.textContent = "Das ist nur der Anfang, der Rest ließ sich nicht laden. Den ganzen Text öffnest du oben über „Drive“."; });
}
function lvStKoerper(k, p){
  const e = p.e, m = e.medien || [];
  if (e.typ === "video" && m[0]) k.appendChild(lvStVideo(m[0], e.v));
  else if (e.typ === "bild" && m[0]) k.appendChild(lvStBild(m[0], ""));
  else if (e.typ === "vergleich" && m.length >= 2){
    if (p.teil != null) k.appendChild(lvStBild(m[p.teil], lvStNrText(p)));
    else {
      const g = dzEl("div", "lvs-vergleich");
      g.appendChild(lvStBild(m[0], e.nr + "a")); g.appendChild(lvStBild(m[1], e.nr + "b"));
      k.appendChild(g);
    }
    const t = dzEl("button", "dz-btn dz-btn-mini lvs-umschalten", lvStModus(e) === "nacheinander" ? "Nebeneinander zeigen" : "Als zwei Seiten zeigen");
    t.type = "button";
    t.onclick = () => {
      const id = lvStId(e);
      lvSt.anzeige[id] = lvStModus(e) === "nacheinander" ? "nebeneinander" : "nacheinander";
      const teil = lvSt.anzeige[id] === "nacheinander" ? 0 : null;
      lvSt.liste = lvStSeiten(lvSt.server ? lvStOben(lvSt.server) : []);
      const i = lvSt.liste.findIndex(q => lvStId(q.e) === id && q.teil === teil);
      if (i >= 0){ lvSt.idx = i; lvSt.akt = lvSt.liste[i]; }
      lvSt.koerper = ""; lvSt.gebaut = ""; lvStRender();
    };
    k.appendChild(t);
  }
  if (e.typ === "tabelle" && e.tabelle){ const t = lvTabelle(e.tabelle); if (t) lvStKuerzen(k, t); }
  if (e.text) lvStTextKarte(k, e);
  if (e.link){
    const url = lvHttps(e.link.url);
    if (url){
      const a = dzEl("a", "lv-fl-link");
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.appendChild(dzEl("span", "lv-fl-link-label", String(e.link.label || url)));
      let host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch(x){}
      a.appendChild(dzEl("span", "lv-fl-link-host", host + " ↗"));
      k.appendChild(a);
    }
  }
}

function lvStMerke(id){
  lvSt.blobs = lvSt.blobs.filter(x => x !== id).concat([id]);
  const schutz = new Set();
  [lvSt.akt, lvSt.liste[lvSt.idx + 1], lvSt.liste[lvSt.idx - 1]].forEach(p => { if (p) (p.e.medien || []).forEach(m => schutz.add(m.id)); });
  while (lvSt.blobs.length > 5){
    const alt = lvSt.blobs.find(x => !schutz.has(x));
    if (!alt) break;
    lvSt.blobs = lvSt.blobs.filter(x => x !== alt);
    const pr = lv.dateien.get(alt);
    lv.dateien.delete(alt);
    if (pr) pr.then(u => { try { URL.revokeObjectURL(u); } catch(e){} }, () => {});
  }
}
function lvStVorladen(){
  const n = lvSt.liste[lvSt.raus ? lvSt.idxRaus : lvSt.idx + 1];
  if (!n) return;
  (n.e.medien || []).forEach(m => {
    if (m.nur_link || !/^(video|image)\//.test(m.mime || "")) return;
    lvDatei(m).then(() => lvStMerke(m.id), () => {});
  });
}

// Erster Start eines Videos erst, wenn es im Bild ist; danach haelt Scrollen nichts mehr an.
function lvStSobaldSichtbar(el, fn){
  if (!("IntersectionObserver" in window)){ fn(); return; }
  const o = lvSt.beob = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    o.disconnect(); if (lvSt.beob === o) lvSt.beob = null;
    fn();
  }, { threshold: 0.2 });
  o.observe(el);
}
// Gar keine Tonspur in der Datei (mp4/mov: kein "soun" im moov-Kasten)? Dann gibt es keinen Knopf, der nichts bewirkt.
async function lvStOhneTon(url){
  try {
    const b = await (await fetch(url)).blob();
    for (let o = 0, n = 0; o + 16 <= b.size && n < 64; n++){
      const k = new DataView(await b.slice(o, o + 16).arrayBuffer());
      let g = k.getUint32(0);
      if (g === 1) g = k.getUint32(8) * 4294967296 + k.getUint32(12); else if (g === 0) g = b.size - o;
      if (g < 8) break;
      if (k.getUint32(4) === 0x6d6f6f76){
        const t = new TextDecoder("latin1").decode(await b.slice(o, o + g).arrayBuffer());
        return /hdlr[\s\S]{8}vide/.test(t) && !/hdlr[\s\S]{8}soun/.test(t);
      }
      o += g;
    }
  } catch(e){}
  return false;                                                // unklar (z. B. webm): Knopf bleibt
}
function lvStVideo(m, v){
  const box = dzEl("div", "lv-fl-video");
  if (m.nur_link){
    box.appendChild(dzEl("div", "lv-bild-text", "Video ist zu groß für die direkte Anzeige (" + lvGroesse(m.groesse) + ")."));
    box.appendChild(lvDriveLink(m.link, "In Drive öffnen"));
    return box;
  }
  const lade = dzEl("div", "lv-fl-lade");
  const balken = dzEl("div", "lv-fl-balken"), fuell = dzEl("div", "lv-fl-fuell");
  balken.appendChild(fuell);
  const txt = dzEl("div", "lv-bild-text", "Video lädt … (" + lvGroesse(m.groesse) + ")");
  lade.appendChild(dzEl("span", "lv-ic lv-ic-laeuft")); lade.appendChild(txt); lade.appendChild(balken);
  box.appendChild(lade);
  const t0 = Date.now();
  lvDatei(m, q => { fuell.style.width = Math.round(q * 100) + "%"; txt.textContent = "Video lädt … " + Math.round(q * 100) + " %"; })
    .then(url => {
      lvStMerke(m.id);
      if (!box.isConnected) return;
      lv.letzteLadezeit = Date.now() - t0;
      const vid = dzEl("video", "lv-vid lv-fl-vid");
      vid.muted = true; vid.defaultMuted = true; vid.setAttribute("muted", "");
      vid.playsInline = true; vid.setAttribute("playsinline", "");
      vid.controls = true; vid.preload = "auto"; vid.src = url;
      const t = lvSt.zeit[v];
      if (t) vid.addEventListener("loadedmetadata", () => { try { if (t < vid.duration - 0.5) vid.currentTime = t; } catch(e){} }, { once: true });
      const ton = dzEl("button", "lv-ton", "🔇 Ton an");
      ton.type = "button"; ton.setAttribute("aria-label", "Ton einschalten");
      ton.onclick = ev => { ev.stopPropagation(); vid.muted = false; vid.volume = 1; const p = vid.play(); if (p && p.catch) p.catch(() => {}); ton.hidden = true; };
      let ohneTon = true;                                       // bis es feststeht: kein Knopf
      const knopf = () => { ton.hidden = ohneTon || !vid.muted; };
      vid.addEventListener("volumechange", knopf); knopf();
      lvStOhneTon(url).then(o => { ohneTon = o; knopf(); });
      const wrap = dzEl("div", "lv-fl-vidwrap");
      wrap.appendChild(vid); wrap.appendChild(ton);
      wrap.style.minHeight = box.offsetHeight + "px";           // Hoehe halten, bis das Video seine eigene kennt
      vid.addEventListener("loadedmetadata", () => lvStOhneRuck(() => { wrap.style.minHeight = ""; }), { once: true });
      dzClear(box); box.appendChild(wrap);
      lvSt.video = vid;
      lvStSobaldSichtbar(wrap, () => { vid.autoplay = true; const p = vid.play(); if (p && p.catch) p.catch(() => {}); });
    }, err => {
      if (!box.isConnected) return;
      dzClear(box);
      box.appendChild(dzEl("div", "lv-bild-text", "Video nicht ladbar: " + lvFehlerText(err)));
      const n = dzEl("button", "dz-btn dz-btn-mini", "Nochmal");
      n.onclick = () => box.replaceWith(lvStVideo(m, v));
      box.appendChild(n);
      if (m.link) box.appendChild(lvDriveLink(m.link, "In Drive öffnen"));
    });
  return box;
}
function lvStBild(m, label){
  const box = dzEl("figure", "lvs-bild lv-laedt");
  if (label) box.appendChild(dzEl("figcaption", "lvs-bild-nr", label));
  const inn = dzEl("div", "lvs-bild-inn");
  inn.appendChild(dzEl("span", "lv-bild-text", "Bild lädt …"));
  box.appendChild(inn);
  if (m.nur_link){ dzClear(inn); inn.appendChild(lvDriveLink(m.link, "Bild in Drive öffnen")); return box; }
  lvDatei(m).then(url => {
    lvStMerke(m.id);
    const img = dzEl("img", "lv-img"); img.src = url; img.alt = label || String(m.name || "Bild"); img.decoding = "async";
    img.onclick = () => box.classList.toggle("lv-gross");
    const rein = () => lvStOhneRuck(() => { dzClear(inn); box.classList.remove("lv-laedt"); inn.appendChild(img); });
    if (img.decode) img.decode().then(rein, rein); else rein();   // erst einsetzen, wenn die Hoehe feststeht
  }, err => { dzClear(inn); inn.appendChild(dzEl("span", "lv-bild-text", "Bild nicht ladbar: " + lvFehlerText(err))); });
  return box;
}

/* ---------- Alle Dateien (unten beim Verlauf und beim Aufklappen einer Aufgabe) ---------- */
function lvStNeuste(e){ const f = e.fassungen || []; return lvMs((f[f.length - 1] || {}).ts || e.angelegt || e.ts); }
function lvStDateienZahl(n){ return n ? n + (n === 1 ? " Datei" : " Dateien") : ""; }
// Alle Projekte, mit und ohne Frage: Was nicht oben steht, ist hier zu finden
function lvStAlleDateien(box){
  const alle = lvSt.alle || [];
  if (!alle.length) return;
  const auf = lv.mehr.has("dateien");
  const b = dzEl("button", "lv-verlauf-knopf", (auf ? "▾ " : "▸ ") + "Alle Dateien (" + alle.length + ") · neueste " +
                 lvUhr(alle.reduce((m, e) => Math.max(m, lvStNeuste(e)), 0)));
  b.type = "button"; b.setAttribute("aria-expanded", auf ? "true" : "false");
  b.onclick = () => { if (auf) lv.mehr.delete("dateien"); else lv.mehr.add("dateien"); lv.sigListe = ""; lvRender(); };
  box.appendChild(b);
  if (auf) box.appendChild(lvStDateiListe(alle));
}
// Liste der Eintraege mit allen Fassungen + Drive-Links, neueste zuerst
function lvStDateiListe(eintraege){
  const w = dzEl("div", "lvs-dateien"), zahl = {};
  eintraege.forEach(e => { zahl[e.nr] = (zahl[e.nr] || 0) + 1; });
  eintraege.slice().sort((a, b) => lvStNeuste(b) - lvStNeuste(a)).forEach(e => {
    const z = dzEl("div", "lvs-datei");
    const k = dzEl("div", "lvs-datei-kopf");
    k.appendChild(dzEl("span", "lvs-datei-nr", e.nr));
    k.appendChild(dzEl("span", "lvs-datei-titel", String(e.titel || "")));
    const oben = e.im_stapel && e.frage, fertig = e.stand && e.stand !== "offen", st = LV_STAND[e.stand] || LV_STAND.offen;
    if (fertig) k.appendChild(dzEl("span", "lvs-stand lvs-stand-" + st.k + " lvs-stand-klein", st.t));
    z.appendChild(k);
    if (e.frage) z.appendChild(dzEl("div", "lvs-datei-frage", "Frage: " + e.frage + (fertig ? "" : oben ? " (steht oben)" : e.auf ? " (liegt bei " + e.auf + ")" : " (noch offen, aber herausgenommen)")));
    const info = [];
    if (zahl[e.nr] > 1) info.push("Projekt " + e.projekt);      // Kennzeichen ist der Bereich; das Projekt nur, wenn es die Nummer zweimal gibt
    if (e.bereich) info.push(e.bereich);
    if (e.intern) info.push(e.intern);
    if (e.notiz) info.push("Notiz: " + e.notiz);
    if (info.length) z.appendChild(dzEl("div", "lvs-datei-info", info.join(" · ")));
    (e.fassungen || []).slice().reverse().forEach((fa, i) => {
      const fz = dzEl("div", "lvs-fassung");
      fz.appendChild(dzEl("span", null, "Fassung " + fa.n + (i === 0 ? " (aktuell)" : "") + " · " + lvUhr(lvMs(fa.ts)) + (fa.titel ? " · " + fa.titel : "")));
      (fa.dateien || []).forEach(d => {
        const u = lvHttps(d.link);
        if (!u) return;
        const a = dzEl("a", "lvs-drive", d.name + " ↗"); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer";
        fz.appendChild(a);
      });
      if (fa.link && lvHttps(fa.link)){ const a = dzEl("a", "lvs-drive", "Link ↗"); a.href = lvHttps(fa.link); a.target = "_blank"; a.rel = "noopener noreferrer"; fz.appendChild(a); }
      z.appendChild(fz);
    });
    w.appendChild(z);
  });
  w.appendChild(dzEl("div", "dz-mini", "Noch mal ansehen: im Anruf „zeig mir M2 in Claude Live“ sagen."));
  return w;
}

/* ---------- Wischen + Pfeiltasten ---------- */
function lvStHooks(box){
  if (box._lvsHook) return;
  box._lvsHook = true;
  let st = null;
  box.addEventListener("touchstart", ev => {
    if (ev.touches.length !== 1){ st = null; return; }
    const t = ev.touches[0], ziel = ev.target;
    if (ziel.closest && ziel.closest("button, a, input, textarea, .lv-tab-wrap")){ st = null; return; }
    const vid = ziel.closest && ziel.closest("video");
    if (vid){                                                  // unterer Rand = Videoregler: dort nie wischen
      const r = vid.getBoundingClientRect();
      if (t.clientY > r.bottom - Math.max(64, r.height * 0.22)){ st = null; return; }
    }
    st = { x: t.clientX, y: t.clientY, t: Date.now(), quer: null };
  }, { passive: true });
  box.addEventListener("touchmove", ev => {
    if (!st) return;
    const t = ev.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (st.quer === null){
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) st.quer = true;
      else if (Math.abs(dy) > 12) st.quer = false;
    }
    if (st.quer){
      ev.preventDefault();
      const k = $("lvs-karte"); if (k) k.style.transform = "translateX(" + Math.round(dx * 0.85) + "px)";
    }
  }, { passive: false });
  const ende = ev => {
    if (!st) return;
    const k = $("lvs-karte"); if (k) k.style.transform = "";
    if (st.quer){
      const t = (ev.changedTouches && ev.changedTouches[0]) || {}, dx = (t.clientX || st.x) - st.x, dt = Date.now() - st.t;
      if (Math.abs(dx) > 70 || (Math.abs(dx) > 30 && dt < 260)) lvStWeiter(dx < 0 ? 1 : -1);
    }
    st = null;
  };
  box.addEventListener("touchend", ende);
  box.addEventListener("touchcancel", ende);
  if (!lvSt.hooked){
    lvSt.hooked = true;
    document.addEventListener("keydown", ev => {
      if (state.mode !== "live" || !lvSt.akt || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const z = ev.target && ev.target.tagName;
      if (z === "INPUT" || z === "TEXTAREA" || z === "SELECT") return;
      if (ev.key === "ArrowRight"){ ev.preventDefault(); lvStWeiter(1); }
      else if (ev.key === "ArrowLeft"){ ev.preventDefault(); lvStWeiter(-1); }
    });
  }
}
