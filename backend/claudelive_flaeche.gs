/* Claude Live — Live-Flaeche + Bruecken-Aufgaben (2026-12-22).

   Live-Flaeche: oben im Reiter "Claude Live" zeigt die App, was Claude gerade zeigen will (Video, Bild,
   Link, Tabelle, Text). Gesteuert ueber den Drive-Ordner "Claude Code/PC-Bruecke/Live/": die NEUESTE
   Datei dort (.json oder .md) ist der Inhalt. Die Claude-App am Handy legt dort einfach eine Datei an
   (direkt in der Cloud — kein PC, kein Sync, keine Claude-Sitzung dazwischen); Sitzungen am PC schreiben
   per claude_live.py zeigen in denselben Ordner (lokal, der Drive-Sync laedt hoch).
   Die App fragt cl_puls alle ~3 s, solange der Reiter sichtbar ist.

   Sicherheit: Inhalte werden nur als Daten gelesen (nie ausgefuehrt; die App setzt alles per textContent).
   Medien nur aus der geteilten Ablage "Claude Code", nur freigegebene Endungen, nie aus .credentials
   oder aus Ordnern/Dateien mit "privat" im Namen (KONTEXT-PRIVAT u. a.). Links nur https.
   cl_datei liefert nur Dateien, die vorher als Medium der Live-Flaeche geprueft wurden.

   Bruecken-Aufgaben: cl_get haengt die Auftraege der PC-Bruecke als Zeilen an (Status aus
   PC-Bruecke/Ergebnisse/<id>.md: letzte "Status:"-Zeile = laeuft | fertig | FEHLER; wartende Auftraege
   in Auftraege/ = laeuft "startet gleich"). Meldet die Brueckensitzung selbst (claude_live.py status
   --id pc-<id> ...), gewinnt ihre Meldung, wenn sie neuer ist; "wartet" bleibt stehen, bis eine neue
   Runde (Rueckmeldung) startet. Kein Status wird geraten. */

var CL_ABLAGE_ID = "0AHInzLKh1ScFUk9PVA";              // geteilte Ablage "Claude Code"
var CL_BRUECKE_ID = "1eHUWy9Yxw7H5R7lGGru4A_pX14PGNbIg"; // Claude Code/PC-Bruecke
var CL_TEIL = 6 * 1024 * 1024;                           // cl_datei: Rohbytes je Teil (base64 ~8 MB)
var CL_DATEI_MAX = 48 * 1024 * 1024;                     // groesser = nur Drive-Link
var CL_TYPEN = { video:1, bild:1, link:1, tabelle:1, text:1, leer:1 };
var CL_ENDUNG = {
  video:   { mp4:"video/mp4", m4v:"video/mp4", mov:"video/quicktime", webm:"video/webm" },
  bild:    { png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp", gif:"image/gif" },
  tabelle: { csv:"text/csv" },
  text:    { md:"text/markdown", txt:"text/plain" }
};

function clOrdnerKind_(propKey, eltern, name){
  var id = props_().getProperty(propKey);
  if (id){
    try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch(e){}
    props_().deleteProperty(propKey);
  }
  if (!eltern) return null;
  var it = eltern.getFoldersByName(name);
  while (it.hasNext()){
    var g = it.next();
    if (g.isTrashed()) continue;
    props_().setProperty(propKey, g.getId());
    return g;
  }
  return null;
}
function clBruecke_(){ try { return DriveApp.getFolderById(CL_BRUECKE_ID); } catch(e){ return null; } }
function clRfc_(ms){ return Utilities.formatDate(new Date(ms), "UTC", "yyyy-MM-dd'T'HH:mm:ss"); }
function clPrivat_(name){
  var n = String(name || "").toLowerCase();
  return n.indexOf("privat") >= 0 || n === ".credentials" || n.indexOf("credential") >= 0 || n.indexOf("secret") >= 0;
}
function clKurz_(s, n){ s = String(s == null ? "" : s).trim(); return s.length <= n ? s : s.slice(0, n - 1) + "…"; }

// ---------- Freigabe-Pruefung fuer eine Datei: liegt in der Ablage, nicht privat ----------
// Ergebnis 6 h im Cache (Datei-ID -> "ok" | Grund).
function clFreigabe_(file){
  var c = cache_(), key = "clok_" + file.getId(), v = null;
  try { v = c.get(key); } catch(e){}
  if (v) return v;
  var grund = "", tiefe = 0, f = file, oben = false;
  if (clPrivat_(file.getName())) grund = "privat";
  while (!grund && tiefe++ < 20){
    var it = f.getParents();
    if (!it.hasNext()) break;
    var p = it.next();
    if (p.getId() === CL_ABLAGE_ID){ oben = true; break; }
    if (clPrivat_(p.getName())){ grund = "privat"; break; }
    f = p;
  }
  if (!grund && !oben) grund = "nicht in der Ablage Claude Code";
  v = grund || "ok";
  try { c.put(key, v, 21600); } catch(e){}
  return v;
}

// Pfad relativ zur Ablage ("full-ai-marketing-build/x/y.mp4", auch "G:\Geteilte Ablagen\Claude Code\..."
// oder "Claude Code/...") oder Drive-Datei-ID -> File | Fehlertext
function clDateiFinden_(ref){
  ref = String(ref || "").trim();
  if (!ref) return "Keine Datei angegeben.";
  if (/^[A-Za-z0-9_-]{25,}$/.test(ref)){
    try { var f = DriveApp.getFileById(ref); if (!f.isTrashed()) return f; } catch(e){}
    return "Datei-ID nicht gefunden.";
  }
  var p = ref.replace(/\\/g, "/");
  var i = p.toLowerCase().indexOf("claude code/");
  if (i >= 0) p = p.slice(i + "claude code/".length);
  var teile = p.split("/").filter(function(x){ return x && x !== "."; });
  if (!teile.length || teile.some(function(x){ return x === ".."; })) return "Ungültiger Pfad.";
  if (teile.some(clPrivat_)) return "Privater Ort – wird nicht angezeigt.";
  var ordner;
  try { ordner = DriveApp.getFolderById(CL_ABLAGE_ID); } catch(e){ return "Ablage nicht erreichbar."; }
  for (var k = 0; k < teile.length - 1; k++){
    var it = ordner.getFoldersByName(teile[k]), next = null;
    while (it.hasNext()){ var g = it.next(); if (!g.isTrashed()){ next = g; break; } }
    if (!next) return "Ordner nicht gefunden: " + teile[k];
    ordner = next;
  }
  var fi = ordner.getFilesByName(teile[teile.length - 1]);
  while (fi.hasNext()){ var h = fi.next(); if (!h.isTrashed()) return h; }
  return "Datei nicht gefunden (evtl. noch nicht hochgeladen): " + teile[teile.length - 1];
}

// ---------- Live-Datei lesen ----------
// JSON: {"typ":"video","titel":"…","datei":"<Pfad|ID>","text":"…","link":"https://…","tabelle":{head,rows}}
// MD:   Kopfzeilen "typ: …", "titel: …", "datei: …", "link: …" bis zur ersten Leerzeile, Rest = Text
//       (bei typ tabelle: Markdown-Tabelle |a|b| im Rest).
function clLiveParsen_(txt){
  txt = String(txt || "").replace(/^\uFEFF/, "");
  var t = txt.trim(), d = {};
  if (t.charAt(0) === "{"){
    try { d = JSON.parse(t); } catch(e){ return { fehler: "Live-Datei ist kein gültiges JSON." }; }
    if (!clObj_(d)) return { fehler: "Live-Datei: Objekt erwartet." };
    return d;
  }
  var zeilen = t.split(/\r?\n/), i = 0;
  for (; i < zeilen.length; i++){
    var z = zeilen[i];
    if (!z.trim()){ i++; break; }
    var m = /^\s*([A-Za-zäöüÄÖÜ_]+)\s*:\s*(.*)$/.exec(z);
    if (!m){ break; }
    var k = m[1].toLowerCase().replace("ä", "ae");
    d[k] = m[2].trim();
  }
  var rest = zeilen.slice(i).join("\n").trim();
  if (rest) d.text = d.text ? d.text + "\n" + rest : rest;
  return d;
}
function clMdTabelle_(txt){
  var rows = String(txt || "").split(/\r?\n/).filter(function(z){ return /^\s*\|.*\|\s*$/.test(z); })
    .filter(function(z){ return !/^\s*\|[\s:|-]+\|\s*$/.test(z); })
    .map(function(z){ return z.trim().replace(/^\||\|$/g, "").split("|").map(function(c){ return c.trim(); }); });
  return rows.length ? { head: rows[0], rows: rows.slice(1) } : null;
}
function clCsv_(txt){
  var zeilen = String(txt || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(function(z){ return z.trim(); });
  if (!zeilen.length) return null;
  var sep = (zeilen[0].split(";").length > zeilen[0].split(",").length) ? ";" : ",";
  var rows = zeilen.map(function(z){ return Utilities.parseCsv(z, sep)[0] || []; });
  return { head: rows[0], rows: rows.slice(1) };
}
function clTabNorm_(t){
  var head = [], rows = [];
  if (Array.isArray(t)){ head = Array.isArray(t[0]) ? t[0] : []; rows = t.slice(1); }
  else if (clObj_(t)){ head = Array.isArray(t.head) ? t.head : []; rows = Array.isArray(t.rows) ? t.rows : []; }
  var z = function(c){ return clKurz_(c, 200); };
  return { head: head.slice(0, 10).map(z),
           rows: rows.slice(0, 60).map(function(r){ return (Array.isArray(r) ? r : [r]).slice(0, 10).map(z); }) };
}
function clLink_(l){
  var url = clObj_(l) ? l.url : l, label = clObj_(l) ? l.label : "";
  url = String(url || "").trim();
  if (!/^https:\/\/[^\s]+$/.test(url)) return null;
  return { url: url, label: clKurz_(label || url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""), 90) };
}

// Live-Datei -> Anzeige-Objekt fuer die App (nur Daten, alles geprueft)
function clFlaecheBauen_(file){
  var out = { id: file.getId(), ts: file.getLastUpdated().getTime(), quelle: file.getName() };
  if (clPrivat_(file.getName())) { out.typ = "text"; out.fehler = "Privater Inhalt – wird nicht angezeigt."; return out; }
  if (file.getSize() > 200 * 1024){ out.typ = "text"; out.fehler = "Live-Datei zu groß (max. 200 KB)."; return out; }
  var d = clLiveParsen_(file.getBlob().getDataAsString("UTF-8"));
  if (d.fehler){ out.typ = "text"; out.fehler = d.fehler; return out; }
  var typ = String(d.typ || "").trim().toLowerCase();
  if (typ === "webseite" || typ === "url") typ = "link";
  if (typ === "foto" || typ === "image") typ = "bild";
  if (typ === "tabelle" || typ === "table") typ = "tabelle";
  if (!typ) typ = d.datei ? "" : (d.link ? "link" : "text");
  var datei = d.datei || d.datei_id || d.file || "";
  if (!typ && datei){
    var e0 = String(datei).split(".").pop().toLowerCase();
    typ = CL_ENDUNG.video[e0] ? "video" : CL_ENDUNG.bild[e0] ? "bild" : CL_ENDUNG.tabelle[e0] ? "tabelle" : "text";
  }
  if (!CL_TYPEN[typ]){ out.typ = "text"; out.fehler = "Unbekannter Typ „" + clKurz_(typ, 20) + "“ (erlaubt: video, bild, link, tabelle, text, leer)."; return out; }
  out.typ = typ;
  out.titel = clKurz_(d.titel || d.title || "", 140);
  if (d.text) out.text = clKurz_(d.text, 4000);
  var l = d.link ? clLink_(d.link) : null;
  if (d.link && !l) out.fehler = "Link verworfen – nur https://-Links.";
  if (l) out.link = l;
  if (typ === "tabelle" && d.tabelle) out.tabelle = clTabNorm_(d.tabelle);
  if (typ === "tabelle" && !out.tabelle && !datei && out.text){
    var mt = clMdTabelle_(out.text);
    if (mt){ out.tabelle = clTabNorm_(mt); delete out.text; }
  }
  if (datei && (typ === "video" || typ === "bild" || typ === "tabelle" || typ === "text")){
    var f = clDateiFinden_(datei);
    if (typeof f === "string"){ out.fehler = f; return out; }
    var name = f.getName(), ext = name.split(".").pop().toLowerCase(), mime = (CL_ENDUNG[typ] || {})[ext];
    if (!mime){ out.fehler = "Dateityp ." + ext + " ist für " + typ + " nicht freigegeben."; return out; }
    var fr = clFreigabe_(f);
    if (fr !== "ok"){ out.fehler = fr === "privat" ? "Privater Ort – wird nicht angezeigt." : ("Nicht freigegeben: " + fr); return out; }
    if (typ === "tabelle" || typ === "text"){
      if (f.getSize() > 300 * 1024){ out.fehler = "Datei zu groß für die Anzeige."; return out; }
      var inhalt = f.getBlob().getDataAsString("UTF-8");
      if (typ === "tabelle") out.tabelle = clTabNorm_(clCsv_(inhalt));
      else out.text = clKurz_(inhalt, 4000);
    } else {
      out.medium = { id: f.getId(), name: clKurz_(name, 120), mime: mime, groesse: f.getSize(),
                     teile: Math.max(1, Math.ceil(f.getSize() / CL_TEIL)), link: f.getUrl() };
      if (f.getSize() > CL_DATEI_MAX) out.medium.nur_link = true;
      try { cache_().put("clmed_" + f.getId(), "1", 21600); } catch(e){}
    }
  }
  return out;
}

// Neueste Live-Datei: schneller Weg ueber den Cache + Suche nach Neuerem (modifiedDate > letzter Stand)
function clFlaeche_(){
  var c = cache_(), roh = null, st = null;
  try { roh = c.get("cl_fl"); } catch(e){}
  if (roh){ try { st = JSON.parse(roh); } catch(e){ st = null; } }
  var br = clBruecke_(); if (!br) return { fehler: "PC-Bruecke-Ordner nicht gefunden." };
  var live = clOrdnerKind_("CL_LIVE_FOLDER_ID", br, "Live");
  if (!live) return st ? st.fl : null;
  var neu = null, neuMs = st ? st.ms : 0;
  var q = st ? ("modifiedDate > '" + clRfc_(st.ms - 1000) + "' and trashed = false") : "trashed = false";
  var it = live.searchFiles(q);
  while (it.hasNext()){
    var f = it.next(), n = f.getName().toLowerCase();
    if (!/\.(json|md|txt)$/.test(n) || n.charAt(0) === "." || n.charAt(0) === "~") continue;
    var ms = f.getLastUpdated().getTime();
    if (ms > neuMs || (!st && !neu)){ neu = f; neuMs = ms; }
  }
  if (!neu) return st ? st.fl : null;
  if (st && neu.getId() === st.id && neuMs === st.ms) return st.fl;
  var fl;
  try { fl = clFlaecheBauen_(neu); } catch(e){ fl = { id: neu.getId(), ts: neuMs, typ: "text", fehler: "Nicht lesbar: " + String(e).slice(0, 120) }; }
  try { c.put("cl_fl", JSON.stringify({ id: neu.getId(), ms: neuMs, fl: fl }), 21600); } catch(e){}
  return fl;
}

function clPuls(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var out = { ok:true, jetzt: Date.now() };
  try { out.flaeche = clFlaeche_(); } catch(e){ out.fehler = String(e).slice(0, 160); }
  if (out.flaeche && out.flaeche.medium){ try { cache_().put("clmed_" + out.flaeche.medium.id, "1", 21600); } catch(e){} }
  try {                                                    // Aenderung an claude-live.json -> App laedt cl_get nach
    var id = props_().getProperty("CL_FILE_ID");
    if (id) out.cl_stand = DriveApp.getFileById(id).getLastUpdated().getTime();
  } catch(e){}
  return out;
}

// Teil eines geprueften Mediums als base64. {id, teil} -> {ok, teil, teile, groesse, mime, b64}
function clDatei(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  return clDateiTeil_(String(body.id || ""), Math.floor(Number(body.teil) || 0));
}
function clDateiTeil_(id, teil){
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) return { ok:false, error:"Ungültige Datei." };
  var ok = null; try { ok = cache_().get("clmed_" + id); } catch(e){}
  if (!ok) return { ok:false, error:"Datei ist nicht für die Live-Fläche freigegeben." };
  var f; try { f = DriveApp.getFileById(id); } catch(e){ return { ok:false, error:"Datei nicht gefunden." }; }
  var groesse = f.getSize(), teile = Math.max(1, Math.ceil(groesse / CL_TEIL));
  if (groesse > CL_DATEI_MAX) return { ok:false, error:"Zu groß für die direkte Anzeige.", link: f.getUrl() };
  if (teil < 0 || teil >= teile) return { ok:false, error:"Teil außerhalb." };
  var bytes = f.getBlob().getBytes();
  var stueck = (teile === 1) ? bytes : bytes.slice(teil * CL_TEIL, Math.min(groesse, (teil + 1) * CL_TEIL));
  return { ok:true, teil: teil, teile: teile, groesse: groesse, b64: Utilities.base64Encode(stueck) };
}

// ======================= Bruecken-Aufgaben =======================
function clBrTitel_(txt, id){
  var m = /^#\s+(.+)$/m.exec(String(txt || ""));
  var t = m ? m[1] : "";
  t = t.replace(/^Auftrag( vom Handy)?(,\s*[\d.]+)?\s*[:–-]\s*/i, "").replace(/[„“"]/g, "").trim();
  if (!t){
    t = String(id).replace(/^\d{8}-\d{4,6}-?/, "").replace(/-/g, " ").trim();
    t = t ? t.charAt(0).toUpperCase() + t.slice(1) : String(id);
  }
  return clKurz_(t, 90);
}
// "22.12. 07:57:24" -> ms (Jahr aus dem Bezug, Berliner Zeit)
function clBrZeit_(s, bezugMs){
  var m = /(\d{1,2})\.(\d{1,2})\.\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(s || ""));
  if (!m) return 0;
  var jahr = Number(Utilities.formatDate(new Date(bezugMs || Date.now()), "Europe/Berlin", "yyyy"));
  var iso = jahr + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2) + "T" + ("0" + m[3]).slice(-2) + ":" + m[4] + ":" + (m[5] || "00");
  var off = Utilities.formatDate(new Date(bezugMs || Date.now()), "Europe/Berlin", "XXX");
  var ms = Date.parse(iso + off);
  return isNaN(ms) ? 0 : ms;
}
function clBrErgebnis_(txt, upd){
  var zeilen = String(txt || "").replace(/\r/g, "").split("\n"), status = "", runde = 0, fehlerZeile = "", letzteStatus = -1;
  for (var i = 0; i < zeilen.length; i++){
    var z = zeilen[i];
    var g = /^##\s+.*gestartet\s+(.+)$/.exec(z);
    if (g){ runde = clBrZeit_(g[1], upd) || runde; continue; }
    var s = /^Status:\s*(\S+)(.*)$/.exec(z);
    if (s){
      var w = s[1].toLowerCase();
      status = w.indexOf("fertig") === 0 ? "fertig" : w.indexOf("fehler") === 0 ? "fehler" : w.indexOf("laeuft") === 0 ? "laeuft" : status;
      if (status === "fehler") fehlerZeile = clKurz_(s[2].replace(/^[\s(-]+|\)$/g, ""), 80);
      letzteStatus = i;
    }
  }
  var stand = "";
  if (status === "fertig" && letzteStatus >= 0){
    var rest = zeilen.slice(letzteStatus + 1).join("\n").trim().split(/\n\s*\n/);
    for (var k = rest.length - 1; k >= 0; k--){
      var absatz = rest[k].replace(/^[#>*\-\s]+/gm, "").replace(/\*\*/g, "").replace(/`/g, "").trim();
      if (absatz && !/^\|/.test(absatz)){ stand = clKurz_(absatz.replace(/\s+/g, " "), 240); break; }
    }
  } else if (status === "laeuft"){
    stand = "läuft seit " + (runde ? Utilities.formatDate(new Date(runde), "Europe/Berlin", "HH:mm") : "kurzem");
  } else if (status === "fehler"){
    stand = "Fehler" + (fehlerZeile ? " (" + fehlerZeile + ")" : "") + " – Details in der Ergebnisdatei.";
  }
  return { status: status, runde: runde, stand: stand };
}
function clBrueckenAufgaben_(){
  var c = cache_(), roh = null;
  try { roh = c.get("cl_br"); } catch(e){}
  if (roh){ try { return JSON.parse(roh); } catch(e){} }
  var out = {}, br = clBruecke_();
  if (!br) return out;
  var erg = clOrdnerKind_("CL_BR_ERG_ID", br, "Ergebnisse");
  var auf = clOrdnerKind_("CL_BR_AUF_ID", br, "Auftraege");
  var erl = auf ? clOrdnerKind_("CL_BR_ERL_ID", auf, "erledigt") : null;
  var seit = Date.now() - 8 * 864e5;
  var titelVon = function(id){
    var k = "clbt_" + id, t = null;
    try { t = c.get(k); } catch(e){}
    if (t) return t;
    var txt = "";
    [auf, erl].forEach(function(o){
      if (txt || !o) return;
      var it = o.getFilesByName(id + ".md");
      if (it.hasNext()) txt = it.next().getBlob().getDataAsString("UTF-8").slice(0, 3000);
    });
    t = clBrTitel_(txt, id);
    try { c.put(k, t, 21600); } catch(e){}
    return t;
  };
  if (erg){
    var it = erg.searchFiles("modifiedDate > '" + clRfc_(seit) + "' and trashed = false");
    while (it.hasNext()){
      var f = it.next(), n = f.getName();
      if (!/\.md$/.test(n) || n.indexOf("--") >= 0) continue;
      var id = n.replace(/\.md$/, ""), upd = f.getLastUpdated().getTime();
      if (!/^[A-Za-z0-9_.-]{3,80}$/.test(id)) continue;
      var pk = "clbe_" + f.getId() + "_" + upd, p = null;
      try { p = JSON.parse(c.get(pk) || "null"); } catch(e){ p = null; }
      if (!p){
        var txt = f.getBlob().getDataAsString("UTF-8");
        if (!/^#\s*Auftrag\s/.test(txt)) continue;
        p = clBrErgebnis_(txt, upd);
        try { c.put(pk, JSON.stringify(p), 21600); } catch(e){}
      }
      if (!p.status) continue;
      out["pc-" + id] = { thema: titelVon(id), chat: "PC-Brücke", status: p.status, stand: p.stand,
                          ts: new Date(upd).toISOString(), runde: p.runde, quelle: "bruecke" };
    }
  }
  if (auf){                                                // noch nicht gestartet (Watcher holt sie gleich)
    var it2 = auf.getFiles();
    while (it2.hasNext()){
      var g = it2.next(), gn = g.getName();
      if (!/\.(md|txt)$/.test(gn) || /^[.~]/.test(gn) || g.isTrashed()) continue;
      var am = /^antwort--(.+?)--/.exec(gn), aid = am ? am[1] : gn.replace(/\.(md|txt)$/, "");
      var key = "pc-" + aid, alt = out[key];
      out[key] = { thema: alt ? alt.thema : titelVon(aid), chat: "PC-Brücke", status: "laeuft",
                   stand: am ? "Deine Rückmeldung ist angekommen, wird gleich bearbeitet." : "Auftrag ist angekommen, startet gleich.",
                   ts: g.getLastUpdated().toISOString(), runde: g.getLastUpdated().getTime(), quelle: "bruecke" };
    }
  }
  try { c.put("cl_br", JSON.stringify(out), 15); } catch(e){}
  return out;
}
// Bruecken-Zeilen in die Aufgaben aus claude-live.json einmischen (die eigene Meldung der Sitzung gewinnt,
// wenn sie neuer ist; "wartet" bleibt bis zur naechsten Runde stehen).
function clAufgabenMischen_(auf){
  var br; try { br = clBrueckenAufgaben_(); } catch(e){ return auf; }
  var out = {};
  Object.keys(auf || {}).forEach(function(k){ out[k] = auf[k]; });
  Object.keys(br).forEach(function(k){
    var b = br[k], eigen = clObj_(out[k]);
    if (eigen){
      var te = Date.parse(String(eigen.ts || "")) || 0, tb = Date.parse(b.ts) || 0;
      var st = String(eigen.status || "");
      if (st === "wartet" && te >= (b.runde || 0)) return;          // Sitzung hat "wartet auf Sandro" gemeldet
      if (te > tb) return;
      if (eigen.thema && b.status !== "fehler") b.thema = String(eigen.thema);
    }
    var z = { thema: b.thema, chat: b.chat, status: b.status, stand: b.stand, ts: b.ts, quelle: b.quelle };
    out[k] = z;
  });
  return out;
}

// Selbsttest im Editor (liest nur, schreibt nichts): Live-Flaeche, Bruecken-Zeilen, Zeit fuer einen Video-Teil.
function clSelbsttest(){
  var t0 = Date.now();
  try { cache_().remove("cl_fl"); cache_().remove("cl_br"); } catch(e){}
  var fl = clFlaeche_(); var t1 = Date.now();
  Logger.log("Flaeche (kalt, %s ms): %s", t1 - t0, JSON.stringify(fl));
  var fl2 = clFlaeche_(); var t2 = Date.now();
  Logger.log("Flaeche (warm, %s ms)", t2 - t1);
  var br = clBrueckenAufgaben_(); var t3 = Date.now();
  Logger.log("Bruecke (%s ms): %s", t3 - t2, JSON.stringify(br));
  if (fl && fl.medium && !fl.medium.nur_link){
    var r = clDateiTeil_(fl.medium.id, 0);
    Logger.log("Teil 0 (%s ms): ok=%s teile=%s laenge=%s", Date.now() - t3, r.ok, r.teile, r.b64 ? r.b64.length : r.error);
  }
}
