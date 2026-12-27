/* Claude Live — Review-Stapel zum Wischen (2026-12-22). Laedt nach live.js.
   Oben in Claude Live: Eintraege (Video, Bild, Bildvergleich, Link, Tabelle, Text) mit fester Nummer (M1, M2 …),
   Titel, Stand (offen / freigegeben / aendern + Notiz) und Position "2 von 5". Wischen links/rechts (am PC
   Pfeiltasten oder ‹ ›). Beim Weiterwischen stoppt das Video. Ueber dem Videoregler (unterer Rand) wird
   nicht gewischt, damit Spulen und Wischen sich nicht stoeren.
   Die Ansicht springt nie weg: Wird der offene Eintrag ersetzt, freigegeben oder entfernt, bleibt er stehen
   (mit Hinweis), bis Sandro weiterwischt. Nur der Befehl "springen" bewegt die Ansicht absichtlich.
   Backend: cl_puls (Stapel + "alle" Eintraege mit Fassungen) / cl_datei (Medien in Teilen).
   Die Seite meldet bei jedem Puls die gerade offene Nummer (Backend schreibt PC-Bruecke/Live/_gerade-offen.json).
   XSS-Politik: nur textContent, Links nur https, Medien als Blob-URL. */

const lvSt = { server: null, liste: [], idx: 0, akt: null, pinned: false, raus: false, idxRaus: 0, hinweis: "",
               sprungSeq: -1, seq: -1, alle: [], alleSig: "", zeit: {}, anzeige: {}, gebaut: "", koerper: "",
               standBlitz: false, richtung: 0, video: null, zeigeDateien: false, blobs: [], hooked: false, meldung: null,
               hin: false, beob: null };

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
      lv.pulsOk = Date.now(); lv.flFehler = r.fehler || "";
      if (r.alle){ lvSt.alle = r.alle; lvSt.alleSig = String(r.stapel ? r.stapel.seq : 0) + ":" + r.alle.length; }
      if (r.stapel){ lvSt.seq = r.stapel.seq; lvStUebernehmen(r.stapel); }
      if (r.cl_stand && lv.clStand && r.cl_stand !== lv.clStand) lvLaden();
      if (r.cl_stand) lv.clStand = r.cl_stand;
    } else lv.flFehler = (r && r.error) || "Puls fehlgeschlagen";
  } catch(err){ lv.flFehler = lvFehlerText(err); }
  finally { lv.pulst = false; }
  if (state.mode === "live"){ lvRender(); lvStHin(); }
}
// Der Stapel steht seit 27.12.2026 unter den Listen: "springen"/"zeigen" holt ihn deshalb auch ins Bild.
// Sind die Listen noch nicht geladen, erst danach (sonst schieben sie ihn gleich wieder weg).
function lvStHin(){
  const box = $("lv-stapel");
  if (!lvSt.hin || !box || (!lv.daten && !lv.fehler)) return;
  lvSt.hin = false;
  const leiste = document.querySelector(".topbar");            // klebt oben, am Handy hoeher als am PC
  box.style.scrollMarginTop = ((leiste ? leiste.offsetHeight : 0) + 10) + "px";
  box.scrollIntoView({ block: "start", behavior: "smooth" });
}

/* ---------- Seiten: ein Eintrag = eine Seite; Bildvergleich "nacheinander" = zwei Seiten (M2a, M2b) ---------- */
function lvStModus(e){ return lvSt.anzeige[e.nr] || e.anzeige || "nebeneinander"; }
function lvStSeiten(eintraege){
  const out = [];
  (eintraege || []).forEach(e => {
    if (e.typ === "vergleich" && lvStModus(e) === "nacheinander" && (e.medien || []).length >= 2){
      out.push({ e: e, teil: 0 }); out.push({ e: e, teil: 1 });
    } else out.push({ e: e, teil: null });
  });
  return out;
}
function lvStGleich(a, b){ return a && b && a.e.nr === b.e.nr && a.teil === b.teil; }
function lvStStandAus(nr){ const x = (lvSt.alle || []).find(a => a.nr === nr && a.projekt === (lvSt.server || {}).projekt); return x || null; }

function lvStUebernehmen(S){
  const alteListe = lvSt.liste;
  lvSt.server = S; lvSt.meldung = S.meldung || null;
  const neu = lvStSeiten(S.eintraege);
  if (S.sprung && S.sprung.seq !== lvSt.sprungSeq){            // Befehl "springen" (oder "zeigen"): absichtlich hinbewegen
    const erstes = lvSt.sprungSeq === -1;
    lvSt.sprungSeq = S.sprung.seq;
    if (!erstes || (Date.now() - Number(S.sprung.ts || 0)) < 120000){
      const i = neu.findIndex(p => p.e.nr === S.sprung.nr);
      if (i >= 0){ lvSt.liste = neu; lvStGehe(i, 0); lvSt.hin = true; return; }
    }
  }
  const akt = lvSt.akt;
  lvSt.liste = neu;
  if (!akt){ lvSt.idx = Math.min(lvSt.idx, Math.max(0, neu.length - 1)); lvSt.akt = neu[lvSt.idx] || null; lvSt.pinned = lvSt.raus = false; lvSt.hinweis = ""; return; }
  const i = neu.findIndex(p => lvStGleich(p, akt));
  if (i >= 0){
    lvSt.idx = i; lvSt.raus = false;
    if (neu[i].e.v === akt.e.v){
      if (neu[i].e.stand !== akt.e.stand || neu[i].e.notiz !== akt.e.notiz) lvSt.standBlitz = true;
      lvSt.akt = neu[i];
      if (!lvSt.pinned) lvSt.hinweis = "";
    } else {
      lvSt.pinned = true;                                       // neue Fassung: erst nach dem Weiterwischen zeigen
      lvSt.hinweis = neu[i].e.nr + " ist überarbeitet – erscheint, wenn du weiter- und zurückwischst.";
    }
    return;
  }
  // offener Eintrag ist nicht mehr im Stapel (freigegeben/entfernt): stehen lassen, beim Weiterwischen raus
  const pos = alteListe.slice(0, Math.max(0, alteListe.findIndex(p => lvStGleich(p, akt))))
    .filter(p => neu.some(q => lvStGleich(q, p))).length;
  const info = lvStStandAus(akt.e.nr);
  if (info && (info.stand !== akt.e.stand || info.notiz !== akt.e.notiz)){
    lvSt.akt = { e: Object.assign({}, akt.e, { stand: info.stand, notiz: info.notiz }), teil: akt.teil };
    lvSt.standBlitz = true;
  }
  if (!lvSt.raus) lvSt.idxRaus = pos;
  lvSt.raus = true; lvSt.pinned = true;
  lvSt.hinweis = (info && info.stand === "freigegeben") ? "Freigegeben – fällt beim Weiterwischen aus dem Stapel." : "Aus dem Stapel genommen – fällt beim Weiterwischen raus.";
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

function lvStRender(){
  const box = $("lv-stapel");
  if (!box) return;
  lvStHooks(box);
  const p = lvSt.akt, S = lvSt.server;
  const sig = JSON.stringify([p ? [p.e.v, p.teil, p.e.stand, p.e.notiz, p.e.bereich] : null, lvSt.idx, lvSt.liste.length, lvSt.hinweis,
                              lvSt.raus, lvSt.meldung && lvSt.meldung.ts, lvSt.zeigeDateien, lvSt.alleSig, !!lv.pulsOk, S && S.projekt]);
  if (sig === lvSt.gebaut && !lvSt.standBlitz) return;
  lvSt.gebaut = sig;
  let karte = $("lvs-karte");
  if (!karte || !box.contains(karte)){
    dzClear(box);
    const ueber = dzEl("div", "lv-sect-kopf");
    ueber.appendChild(dzEl("span", "dz-sect", "Videos und Dateien"));
    box.appendChild(ueber);
    karte = dzEl("div", "lvs-karte"); karte.id = "lvs-karte";
    const kopf = dzEl("div", "lvs-kopf"); kopf.id = "lvs-kopf";
    const hin = dzEl("div", "lvs-hinweis"); hin.id = "lvs-hinweis";
    const koerper = dzEl("div", "lvs-koerper"); koerper.id = "lvs-koerper";
    karte.appendChild(kopf); karte.appendChild(hin); karte.appendChild(koerper);
    const fuss = dzEl("div", "lvs-fuss"); fuss.id = "lvs-fuss";
    box.appendChild(karte); box.appendChild(fuss);
    lvSt.koerper = "";
  }
  lvStKopf($("lvs-kopf"), p);
  const hin = $("lvs-hinweis");
  dzClear(hin); hin.hidden = !lvSt.hinweis;
  if (lvSt.hinweis) hin.appendChild(dzEl("span", null, lvSt.hinweis));
  const kk = p ? (p.e.v + "|" + p.teil + "|" + (p.e.typ === "vergleich" ? lvStModus(p.e) : "")) : "leer:" + !!lv.pulsOk;
  if (kk !== lvSt.koerper){
    lvSt.koerper = kk;
    const k = $("lvs-koerper");
    lvStVideoAnhalten();
    dzClear(k);
    if (p) lvStKoerper(k, p); else k.appendChild(dzEl("div", "lv-fl-hinweis", lv.pulsOk ? "Stapel ist leer – Claude legt hier Dateien zum Durchschauen ab." : "Verbinde …"));
    if (lvSt.richtung){
      karte.classList.remove("lv-rein-l", "lv-rein-r"); void karte.offsetWidth;
      karte.classList.add(lvSt.richtung > 0 ? "lv-rein-r" : "lv-rein-l");
      lvSt.richtung = 0;
    }
    lvStVorladen();
  }
  lvStFuss($("lvs-fuss"));
}

function lvStKopf(k, p){
  dzClear(k);
  const n = lvSt.liste.length;
  const z1 = dzEl("div", "lvs-zeile1");
  const zur = dzEl("button", "lvs-pfeil", "‹"); zur.type = "button"; zur.setAttribute("aria-label", "Vorheriger Eintrag");
  zur.onclick = () => lvStWeiter(-1);
  const vor = dzEl("button", "lvs-pfeil", "›"); vor.type = "button"; vor.setAttribute("aria-label", "Nächster Eintrag");
  vor.onclick = () => lvStWeiter(1);
  let pos = "";
  if (p && !lvSt.raus) pos = (lvSt.idx + 1) + " von " + n;
  else if (p) pos = "noch " + n + " im Stapel";
  else pos = n ? n + " im Stapel" : "Stapel leer";
  z1.appendChild(zur);
  z1.appendChild(dzEl("span", "lvs-pos", pos));
  z1.appendChild(vor);
  // 26.12.: oben rechts der Bereich DIESES Eintrags (z. B. Einkauf), nicht mehr der Projektname des ganzen Stapels
  // (der stand bei allen 14 Eintraegen auf "Exasync für Bodo"). Ohne Bereich bleibt die Ecke leer.
  if (p && p.e && p.e.bereich) z1.appendChild(dzEl("span", "lvs-projekt", p.e.bereich));
  k.appendChild(z1);
  if (!p) return;
  const z2 = dzEl("div", "lvs-zeile2");
  z2.appendChild(dzEl("span", "lvs-nr", lvStNrText(p)));
  const tt = dzEl("div", "lvs-titelbox");
  tt.appendChild(dzEl("div", "lvs-titel", String(p.e.titel || "")));
  const meta = [];
  (p.e.medien || []).forEach((m, i) => {
    const u = lvHttps(m.link);
    if (!u) return;
    if (p.teil != null && p.teil !== i) return;
    meta.push({ url: u, t: (p.e.medien.length > 1 && p.teil == null ? (i ? "B" : "A") + " in Drive ↗" : "Drive ↗") });
  });
  if (meta.length){
    const mz = dzEl("div", "lvs-meta");
    meta.forEach(x => {
      if (typeof x === "string") mz.appendChild(dzEl("span", null, x));
      else { const a = dzEl("a", "lvs-drive", x.t); a.href = x.url; a.target = "_blank"; a.rel = "noopener noreferrer"; mz.appendChild(a); }
    });
    tt.appendChild(mz);
  }
  z2.appendChild(tt);
  const st = LV_STAND[p.e.stand] || LV_STAND.offen;
  const badge = dzEl("span", "lvs-stand lvs-stand-" + st.k, st.t);
  if (lvSt.standBlitz){ badge.classList.add("lvs-blitz"); lvSt.standBlitz = false; }
  z2.appendChild(badge);
  k.appendChild(z2);
  if (p.e.stand === "aendern" && p.e.notiz) k.appendChild(dzEl("div", "lvs-notiz", "Ändern: " + p.e.notiz));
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
      lvSt.anzeige[e.nr] = lvStModus(e) === "nacheinander" ? "nebeneinander" : "nacheinander";
      const nr = e.nr, teil = lvSt.anzeige[nr] === "nacheinander" ? 0 : null;
      lvSt.liste = lvStSeiten(lvSt.server ? lvSt.server.eintraege : []);
      const i = lvSt.liste.findIndex(q => q.e.nr === nr && q.teil === teil);
      if (i >= 0){ lvSt.idx = i; lvSt.akt = lvSt.liste[i]; }
      lvSt.koerper = ""; lvSt.gebaut = ""; lvStRender();
    };
    k.appendChild(t);
  }
  if (e.typ === "tabelle" && e.tabelle){ const t = lvTabelle(e.tabelle); if (t) k.appendChild(t); }
  if (e.text) k.appendChild(dzEl("div", "lv-text lv-fl-text", String(e.text)));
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
      dzClear(box);
      const vid = dzEl("video", "lv-vid lv-fl-vid");
      vid.muted = true; vid.defaultMuted = true; vid.setAttribute("muted", "");
      vid.playsInline = true; vid.setAttribute("playsinline", "");
      vid.controls = true; vid.preload = "auto"; vid.src = url;
      const t = lvSt.zeit[v];
      if (t) vid.addEventListener("loadedmetadata", () => { try { if (t < vid.duration - 0.5) vid.currentTime = t; } catch(e){} }, { once: true });
      const ton = dzEl("button", "lv-ton", "🔇 Ton an");
      ton.type = "button"; ton.setAttribute("aria-label", "Ton einschalten");
      ton.onclick = ev => { ev.stopPropagation(); vid.muted = false; vid.volume = 1; const p = vid.play(); if (p && p.catch) p.catch(() => {}); ton.hidden = true; };
      vid.addEventListener("volumechange", () => { ton.hidden = !vid.muted; });
      const wrap = dzEl("div", "lv-fl-vidwrap");
      wrap.appendChild(vid); wrap.appendChild(ton);
      box.appendChild(wrap);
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
    dzClear(inn); box.classList.remove("lv-laedt");
    const img = dzEl("img", "lv-img"); img.src = url; img.alt = label || String(m.name || "Bild"); img.decoding = "async";
    img.onclick = () => box.classList.toggle("lv-gross");
    inn.appendChild(img);
  }, err => { dzClear(inn); inn.appendChild(dzEl("span", "lv-bild-text", "Bild nicht ladbar: " + lvFehlerText(err))); });
  return box;
}

function lvStFuss(f){
  dzClear(f);
  if (lvSt.meldung) f.appendChild(dzEl("div", "dz-warn lv-klein", "Befehl nicht ausgeführt: " + String(lvSt.meldung.text || "")));
  const proj = lvSt.server ? lvSt.server.projekt : "";
  const eigene = (lvSt.alle || []).filter(e => e.projekt === proj);
  if (!eigene.length) return;
  const b = dzEl("button", "lv-verlauf-knopf", (lvSt.zeigeDateien ? "▾ " : "▸ ") + "Alle Dateien im Projekt (" + eigene.length + ")");
  b.type = "button";
  b.onclick = () => { lvSt.zeigeDateien = !lvSt.zeigeDateien; lvSt.gebaut = ""; lvStRender(); };
  f.appendChild(b);
  if (lvSt.zeigeDateien) f.appendChild(lvStDateiListe(eigene));
}
// Liste der Eintraege mit allen Fassungen + Drive-Links (auch beim Aufklappen einer Aufgabe)
function lvStDateiListe(eintraege){
  const w = dzEl("div", "lvs-dateien");
  eintraege.slice().sort((a, b) => String(a.nr).localeCompare(String(b.nr), "de", { numeric: true })).forEach(e => {
    const z = dzEl("div", "lvs-datei");
    const k = dzEl("div", "lvs-datei-kopf");
    k.appendChild(dzEl("span", "lvs-datei-nr", e.nr));
    k.appendChild(dzEl("span", "lvs-datei-titel", String(e.titel || "")));
    const st = LV_STAND[e.stand] || LV_STAND.offen;
    k.appendChild(dzEl("span", "lvs-stand lvs-stand-" + st.k + " lvs-stand-klein", st.t));
    z.appendChild(k);
    const info = [e.im_stapel ? "im Stapel" : "nicht im Stapel"];
    if (e.bereich) info.push(e.bereich);
    if (e.intern) info.push(e.intern);
    if (e.notiz) info.push("Notiz: " + e.notiz);
    z.appendChild(dzEl("div", "lvs-datei-info", info.join(" · ")));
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
  w.appendChild(dzEl("div", "dz-mini", "Zurück in den Stapel: im Anruf „pack M2 noch mal in Claude Live“ sagen."));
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
      if (state.mode !== "live" || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const z = ev.target && ev.target.tagName;
      if (z === "INPUT" || z === "TEXTAREA" || z === "SELECT") return;
      if (ev.key === "ArrowRight"){ ev.preventDefault(); lvStWeiter(1); }
      else if (ev.key === "ArrowLeft"){ ev.preventDefault(); lvStWeiter(-1); }
    });
  }
}
