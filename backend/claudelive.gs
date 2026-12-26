/* Claude Live + Entscheidungs-Journal — admin-only (2026-12-21).
   Claude Live (#live): Sandro sieht am Handy, was die Claude-Chats am PC liefern — laufende Aufgaben
   und Ergebnisse (Text, Tabellen, Bilder, Videos, Links). Entscheidungs-Journal (oben im Reiter
   "Entscheidungen"): Claude fuellt Ziel · Annahmen · Rechnung · Erfolgskriterium · Rueckblick aus,
   Sandro bestaetigt nur ("passt") oder kommentiert kurz.

   Datenweg — EIN Schreiber pro Datei (wie tablet2.json / tracker-auto.json):
     PC (agentic-os/collector/claude_live.py, ueber den Drive-for-Desktop-Sync):
         os-data/claude-live.json              Feed + laufende Aufgaben
         os-data/claude-live-media/*           Bilder, Videos, Anhaenge
         os-data/entscheidungs-journal.json    Journal-Eintraege
     Backend (ej_ack):
         os-data/entscheidungs-journal-sandro.json   Sandros Rueckmeldungen je Eintrag + Verlauf
   Kein Chat braucht dafuer ein Secret oder einen App-Token: er schreibt lokal, der Sync traegt es hoch.
   Sandros Rueckmeldungen kommen auf demselben Weg zurueck an den PC (claude_live.py status).
   Versionen: jeder Eintrag hat rev (Inhalt) und rueckblick.rev; eine Rueckmeldung gilt nur fuer die
   Version, die Sandro gesehen hat — aendert ein Chat den Eintrag, steht er wieder auf "zu bestaetigen".
   Muendlich: Sandro bestaetigt meist im Sprachanruf (er liest die Eintraege nicht selbst). Der Chat traegt
   das mit claude_live.py bestaetigen in den Eintrag ein (e.muendlich[teil] = {rev, ts, wortlaut, via});
   das zaehlt wie ein "Passt"-Tipp, die neuere Rueckmeldung gewinnt (ejRm_). */

var CL_DATEI = "claude-live.json";
var CL_MEDIEN_ORDNER = "claude-live-media";
var EJ_DATEI = "entscheidungs-journal.json";
var EJ_SANDRO_DATEI = "entscheidungs-journal-sandro.json";
var CL_FEED_MAX = 80;                      // Ergebnisse pro cl_get (die Datei haelt bis 150, aeltere im Archiv)
var CL_INLINE_BILD = 6 * 1024 * 1024;      // Bilder bis 6 MB direkt (base64), sonst Drive-Link
var CL_INLINE_VIDEO = 12 * 1024 * 1024;    // Videos bis 12 MB direkt, sonst Drive-Link
var CL_MIME = { png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp", gif:"image/gif",
                mp4:"video/mp4", webm:"video/webm" };
var CL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.[A-Za-z0-9]{2,5}$/;
var EJ_ID_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
var EJ_VERLAUF_MAX = 3000;

// ---------- Helfer ----------
function clIstAdmin_(body){ return auth_(body.token).r === "admin"; }
function clOsData_(){
  var fid = dzFolderId_("DZ_OSDATA_FOLDER_ID", "os-data", ["agentic-os"]);
  return fid ? DriveApp.getFolderById(fid) : null;
}
// Liest eine JSON-Datei. Unterscheidet "fehlt/leer" (daten=null, kein Fehler) von "kaputt" (fehler):
// eine halb synchronisierte Datei darf weder als leer gelten noch ueberschrieben werden.
function clLies_(file){
  if (!file) return { daten:null, fehler:"" };
  var txt;
  try { txt = file.getBlob().getDataAsString("UTF-8"); }
  catch(e){ return { daten:null, fehler:"Datei nicht lesbar: " + String(e).slice(0, 120) }; }
  txt = String(txt || "").replace(/^\uFEFF/, "");
  if (!txt.trim()) return { daten:null, fehler:"" };
  try { return { daten: JSON.parse(txt), fehler:"" }; }
  catch(e){ return { daten:null, fehler:"Datei wird gerade synchronisiert – gleich nochmal." }; }
}
function clObj_(v){ return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }
function ejHeute_(){ return Utilities.formatDate(new Date(), "Europe/Berlin", "yyyy-MM-dd"); }

// ---------- Journal: Versionen + Status ----------
function ejRev_(e){ var r = Math.floor(Number(e && e.rev)); return r > 0 ? r : 1; }
function ejRbRev_(e){
  var rb = clObj_(e && e.rueckblick);
  if (!rb || !rb.ergebnis) return 0;                   // 0 = Rueckblick noch nicht ausgefuellt
  var r = Math.floor(Number(rb.rev)); return r > 0 ? r : 1;
}
// eintrag:    zu_bestaetigen | bestaetigt | kommentiert (= Claude ueberarbeitet)
// rueckblick: ohne | geplant | faellig | zu_bestaetigen | abgeschlossen | kommentiert
function ejStatus_(e, rm, heute){
  rm = clObj_(rm) || {};
  var st = {}, a = clObj_(rm.eintrag), rev = ejRev_(e);
  if (!a || Number(a.rev) !== rev) st.eintrag = "zu_bestaetigen";
  else st.eintrag = (a.art === "passt") ? "bestaetigt" : "kommentiert";
  var rbRev = ejRbRev_(e), b = clObj_(rm.rueckblick), datum = String(e.rueckblick_datum || "");
  if (rbRev){
    if (!b || Number(b.rev) !== rbRev) st.rueckblick = "zu_bestaetigen";
    else st.rueckblick = (b.art === "passt") ? "abgeschlossen" : "kommentiert";
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(datum) && datum <= heute) st.rueckblick = "faellig";
  else st.rueckblick = datum ? "geplant" : "ohne";
  return st;
}
function ejEintraege_(d){
  var arr = (d && Array.isArray(d.eintraege)) ? d.eintraege : [];
  return arr.filter(function(e){ return clObj_(e) && EJ_ID_RE.test(String(e.id || "")); });
}
function ejRueckmeldungen_(s){ return (s && clObj_(s.rueckmeldungen)) || {}; }
// Sandros Rueckmeldungen zu einem Eintrag: App-Tipps (Sandro-Datei) + muendliche Bestaetigung aus dem
// Eintrag selbst; je Teil gilt die neuere. Der Helfer (journal_lage) rechnet genauso.
function ejRm_(e, rm){
  var app = clObj_(rm) || {}, m = clObj_(e && e.muendlich) || {}, out = {};
  ["eintrag", "rueckblick"].forEach(function(t){
    var a = clObj_(app[t]), b = clObj_(m[t]);
    var tb = b ? Date.parse(String(b.ts || "")) : NaN;
    if (b && Number(b.rev) >= 1 && !isNaN(tb) && (!a || !(Date.parse(String(a.ts || "")) >= tb)))
      out[t] = { art: "passt", kommentar: "", rev: Math.floor(Number(b.rev)), ts: String(b.ts), muendlich: true,
                 wortlaut: String(b.wortlaut || "").slice(0, 300), via: String(b.via || "").slice(0, 40) };
    else if (a) out[t] = a;
  });
  return out;
}

// Zaehler fuer den Hinweis in Claude Live (faellige Rueckblicke, offene Bestaetigungen)
function ejLage_(os, heute){
  var j = clLies_(dzFileInFolder_("EJ_FILE_ID", os, EJ_DATEI));
  var s = clLies_(dzFileInFolder_("EJ_SANDRO_FILE_ID", os, EJ_SANDRO_DATEI));
  var eintraege = ejEintraege_(j.daten), rms = ejRueckmeldungen_(s.daten);
  var lage = { gesamt: eintraege.length, zu_bestaetigen: [], rueckblick_faellig: [],
               rueckblick_zu_bestaetigen: [], bei_claude: 0, fehler: j.fehler || s.fehler || "" };
  eintraege.forEach(function(e){
    var st = ejStatus_(e, ejRm_(e, rms[e.id]), heute);
    var kurz = { id: e.id, titel: String(e.titel || e.id), rueckblick_datum: String(e.rueckblick_datum || "") };
    if (st.eintrag === "zu_bestaetigen") lage.zu_bestaetigen.push(kurz);
    if (st.eintrag === "kommentiert" || st.rueckblick === "kommentiert") lage.bei_claude++;
    if (st.rueckblick === "faellig") lage.rueckblick_faellig.push(kurz);
    if (st.rueckblick === "zu_bestaetigen") lage.rueckblick_zu_bestaetigen.push(kurz);
  });
  return lage;
}

// ======================= Claude Live =======================
function clGet(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var t0 = Date.now();
  var os = clOsData_();
  if (!os) return { ok:false, error:"os-data-Ordner nicht im Drive gefunden." };
  var f = dzFileInFolder_("CL_FILE_ID", os, CL_DATEI);
  var l = clLies_(f);
  if (l.fehler) return { ok:false, weich:true, error:"claude-live.json: " + l.fehler };
  var d = clObj_(l.daten) || {}, heute = ejHeute_();
  var feed = Array.isArray(d.feed) ? d.feed.filter(clObj_) : [];
  var cfg = clObj_(d.config) || {};
  return { ok:true, jetzt: Date.now(), heute: heute,
           geaendert: d.geaendert || (f ? f.getLastUpdated().toISOString() : null),
           feed: feed.slice(0, CL_FEED_MAX), feed_gesamt: feed.length,
           aufgaben: clAufgabenMischen_(clObj_(d.aufgaben) || {}),   // + PC-Bruecke (claudelive_flaeche.gs)
           ausblenden: Array.isArray(cfg.ausblenden) ? cfg.ausblenden.map(String) : [],
           journal: ejLage_(os, heute), dauer_ms: Date.now() - t0 };   // dauer_ms: Messwert (v28)
}

// Ein Medium (Bild/Video/Anhang) aus os-data/claude-live-media holen. Kleine Bilder/Videos kommen
// direkt als base64 (die App macht eine Blob-URL daraus), alles andere als Drive-Link (Sandro ist
// Mitglied der geteilten Ablage, der Link oeffnet sich am Handy in Drive — nichts wird freigegeben).
function clMedia(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var name = String(body.name || "");
  if (!CL_NAME_RE.test(name)) return { ok:false, error:"Ungültiger Dateiname." };
  var f = clMedienDatei_(name);
  if (!f) return { ok:false, fehlt:true, error:"Datei noch nicht im Drive – der Sync läuft evtl. noch." };
  var ext = name.split(".").pop().toLowerCase(), mime = CL_MIME[ext] || "";
  var groesse = f.getSize(), link = f.getUrl();
  var grenze = /^image\//.test(mime) ? CL_INLINE_BILD : CL_INLINE_VIDEO;
  if (!mime || groesse > grenze || body.nur_link === true) return { ok:true, name:name, groesse:groesse, link:link };
  return { ok:true, name:name, groesse:groesse, link:link, mime:mime,
           b64: Utilities.base64Encode(f.getBlob().getBytes()) };
}
function clMedienOrdner_(os){
  var key = "CL_MEDIA_FOLDER_ID", id = props_().getProperty(key);
  if (id){
    try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch(e){}
    props_().deleteProperty(key);
  }
  var it = os.getFoldersByName(CL_MEDIEN_ORDNER);
  while (it.hasNext()){
    var g = it.next();
    if (g.isTrashed()) continue;
    props_().setProperty(key, g.getId());
    return g;
  }
  return null;
}
function clMedienDatei_(name){
  var c = cache_(), key = "clm_" + name, id = null;
  try { id = c.get(key); } catch(e){}
  if (id){ try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch(e){} }
  var os = clOsData_(); if (!os) return null;
  var mo = clMedienOrdner_(os); if (!mo) return null;
  var it = mo.getFilesByName(name);
  while (it.hasNext()){
    var g = it.next();
    if (g.isTrashed()) continue;
    try { c.put(key, g.getId(), 21600); } catch(e){}
    return g;
  }
  return null;
}

// ======================= Entscheidungs-Journal =======================
function ejGet(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var os = clOsData_();
  if (!os) return { ok:false, error:"os-data-Ordner nicht im Drive gefunden." };
  var j = clLies_(dzFileInFolder_("EJ_FILE_ID", os, EJ_DATEI));
  if (j.fehler) return { ok:false, error:"Journal: " + j.fehler };
  var s = clLies_(dzFileInFolder_("EJ_SANDRO_FILE_ID", os, EJ_SANDRO_DATEI));
  if (s.fehler) return { ok:false, error:"Rückmeldungen: " + s.fehler };
  return ejAntwort_(j.daten, s.daten);
}
function ejAntwort_(jDaten, sDaten){
  var heute = ejHeute_(), rms = ejRueckmeldungen_(sDaten);
  var eintraege = ejEintraege_(jDaten).map(function(e){
    var rm = ejRm_(e, rms[e.id]);
    return { e: e, rm: rm, st: ejStatus_(e, rm, heute) };
  });
  return { ok:true, heute: heute, jetzt: Date.now(), eintraege: eintraege };
}

// Sandros Rueckmeldung: {id, teil: eintrag|rueckblick, art: passt|kommentar|rueckgaengig, kommentar?, rev}
// rev = die Version, die Sandro gesehen hat; passt sie nicht mehr, wird nichts gespeichert (neu laden).
function ejAck(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var id = String(body.id || ""), teil = String(body.teil || ""), art = String(body.art || "");
  var kommentar = String(body.kommentar == null ? "" : body.kommentar).replace(/\s+$/, "").slice(0, 1500);
  var rev = Math.floor(Number(body.rev));
  if (!EJ_ID_RE.test(id)) return { ok:false, error:"Ungültige Eintrags-ID." };
  if (teil !== "eintrag" && teil !== "rueckblick") return { ok:false, error:"Unbekannter Teil." };
  if (["passt", "kommentar", "rueckgaengig"].indexOf(art) < 0) return { ok:false, error:"Unbekannte Rückmeldung." };
  if (art === "kommentar" && !kommentar.trim()) return { ok:false, error:"Kommentar ist leer." };
  if (!(rev >= 0)) return { ok:false, error:"Version fehlt – bitte neu laden." };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var os = clOsData_();
    if (!os) return { ok:false, error:"os-data-Ordner nicht im Drive gefunden." };
    var j = clLies_(dzFileInFolder_("EJ_FILE_ID", os, EJ_DATEI));
    if (j.fehler) return { ok:false, error:"Journal: " + j.fehler };
    var e = null;
    ejEintraege_(j.daten).forEach(function(x){ if (x.id === id) e = x; });
    if (!e) return { ok:false, veraltet:true, error:"Eintrag nicht gefunden – bitte neu laden." };
    var akt = (teil === "eintrag") ? ejRev_(e) : ejRbRev_(e);
    if (rev !== akt) return { ok:false, veraltet:true, error:"Der Eintrag wurde inzwischen geändert – bitte neu laden." };
    if (teil === "rueckblick" && art === "passt" && !akt)
      return { ok:false, error:"Der Rückblick ist noch nicht ausgefüllt – ein Kommentar geht schon." };

    var sf = dzFileInFolder_("EJ_SANDRO_FILE_ID", os, EJ_SANDRO_DATEI);
    var sl = clLies_(sf);
    if (sl.fehler) return { ok:false, error:"Rückmeldungen: " + sl.fehler };   // nie eine kaputte Datei ueberschreiben
    var s = clObj_(sl.daten) || {};
    if (!clObj_(s.rueckmeldungen)) s.rueckmeldungen = {};
    if (!Array.isArray(s.verlauf)) s.verlauf = [];
    s.version = 1;
    var ts = new Date().toISOString();
    var rm = s.rueckmeldungen[id] = clObj_(s.rueckmeldungen[id]) || {};
    if (art === "rueckgaengig"){
      if (!clObj_(rm[teil]) || Number(rm[teil].rev) !== akt) return { ok:false, error:"Da ist nichts zum Zurücknehmen." };
      delete rm[teil];
      if (!Object.keys(rm).length) delete s.rueckmeldungen[id];
    } else {
      rm[teil] = { art: art, kommentar: kommentar, rev: akt, ts: ts };
    }
    s.verlauf.push({ id: id, teil: teil, art: art, kommentar: kommentar, rev: akt, ts: ts });
    if (s.verlauf.length > EJ_VERLAUF_MAX) s.verlauf = s.verlauf.slice(-EJ_VERLAUF_MAX);
    s.geaendert = ts;
    var inhalt = JSON.stringify(s, null, 1);
    if (sf) sf.setContent(inhalt);
    else dzCreateInFolder_("EJ_SANDRO_FILE_ID", os, EJ_SANDRO_DATEI, inhalt);
    var r = ejAntwort_(j.daten, s);
    r.gespeichert = { id: id, teil: teil, art: art, rev: akt };
    return r;
  } finally { lock.releaseLock(); }
}
