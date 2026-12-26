/* Claude Live — gemeinsame Helfer (Datei finden/pruefen, Parsen) + Bruecken-Aufgaben (2026-12-22).
   Der Review-Stapel oben in Claude Live steht in claudelive_stapel.gs (cl_puls / cl_datei).

   Sicherheit: Inhalte werden nur als Daten gelesen (nie ausgefuehrt; die App setzt alles per textContent).
   Medien nur aus der geteilten Ablage "Claude Code", nur freigegebene Endungen, nie aus .credentials
   oder aus Ordnern/Dateien mit "privat" im Namen (KONTEXT-PRIVAT u. a.). Links nur https.

   Bruecken-Aufgaben: cl_get haengt die Auftraege der PC-Bruecke als Zeilen an (Status aus
   PC-Bruecke/Ergebnisse/<id>.md: letzte "Status:"-Zeile = laeuft | fertig | FEHLER; wartende Auftraege
   in Auftraege/ = laeuft "startet gleich"). Meldet die Brueckensitzung selbst (claude_live.py status
   --id pc-<id> ...), gewinnt ihre Meldung, wenn sie neuer ist; "wartet" bleibt stehen, bis eine neue
   Runde (Rueckmeldung) startet. Kein Status wird geraten. */

var CL_ABLAGE_ID = "0AHInzLKh1ScFUk9PVA";              // geteilte Ablage "Claude Code"
var CL_BRUECKE_ID = "1eHUWy9Yxw7H5R7lGGru4A_pX14PGNbIg"; // Claude Code/PC-Bruecke
var CL_TEIL = 6 * 1024 * 1024;                           // cl_datei: Rohbytes je Teil (base64 ~8 MB)
var CL_DATEI_MAX = 48 * 1024 * 1024;                     // groesser = nur Drive-Link
var CL_TYPEN = { video:1, bild:1, vergleich:1, link:1, tabelle:1, text:1 };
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
  var ordner = null, c = cache_(), pfad = teile.slice(0, -1).join("/"), fid = null;
  try { fid = c.get("clpf_" + pfad); } catch(e){}                 // Ordner-ID je Pfad 6 h merken (spart den Weg durch die Ordner)
  if (fid){ try { ordner = DriveApp.getFolderById(fid); if (ordner.isTrashed()) ordner = null; } catch(e){ ordner = null; } }
  if (!ordner){
    try { ordner = DriveApp.getFolderById(CL_ABLAGE_ID); } catch(e){ return "Ablage nicht erreichbar."; }
    for (var k = 0; k < teile.length - 1; k++){
      var it = ordner.getFoldersByName(teile[k]), next = null;
      while (it.hasNext()){ var g = it.next(); if (!g.isTrashed()){ next = g; break; } }
      if (!next) return "Ordner nicht gefunden: " + teile[k];
      ordner = next;
    }
    try { c.put("clpf_" + pfad, ordner.getId(), 21600); } catch(e){}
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
// v28 (2026-12-27): alle Zwischenspeicher-Abfragen in einem Rutsch (getAll/putAll statt 2 Abfragen je Datei),
// Gesamtergebnis 60 s merken, fertige Auftraege nur 3 Tage zurueck (laufende/Fehler weiter 8 Tage).
// Treffer werden bei jeder Neuberechnung neu abgelegt, damit der 6-h-Zwischenspeicher nicht auf einmal ablaeuft.
var CL_BR_MERKEN_S = 60;
var CL_BR_TAGE = 8, CL_BR_TAGE_FERTIG = 3;
function clBrueckenAufgaben_(){
  var c = cache_(), roh = null;
  try { roh = c.get("cl_br"); } catch(e){}
  if (roh){ try { return JSON.parse(roh); } catch(e){} }
  var out = {}, br = clBruecke_();
  if (!br) return out;
  var erg = clOrdnerKind_("CL_BR_ERG_ID", br, "Ergebnisse");
  var auf = clOrdnerKind_("CL_BR_AUF_ID", br, "Auftraege");
  var erl = auf ? clOrdnerKind_("CL_BR_ERL_ID", auf, "erledigt") : null;
  var jetzt = Date.now(), seit = jetzt - CL_BR_TAGE * 864e5, seitFertig = jetzt - CL_BR_TAGE_FERTIG * 864e5;

  // 1) Dateilisten holen (ohne Zwischenspeicher-Abfragen)
  var ergF = [], aufF = [];
  if (erg){
    var it = erg.searchFiles("modifiedDate > '" + clRfc_(seit) + "' and trashed = false");
    while (it.hasNext()){
      var f = it.next(), n = f.getName();
      if (!/\.md$/.test(n) || n.indexOf("--") >= 0) continue;
      var id = n.replace(/\.md$/, "");
      if (!/^[A-Za-z0-9_.-]{3,80}$/.test(id)) continue;
      var upd = f.getLastUpdated().getTime();
      ergF.push({ f: f, id: id, upd: upd, pk: "clbe_" + f.getId() + "_" + upd });
    }
  }
  if (auf){                                                // noch nicht gestartet (Watcher holt sie gleich)
    var it2 = auf.getFiles();
    while (it2.hasNext()){
      var g = it2.next(), gn = g.getName();
      if (!/\.(md|txt)$/.test(gn) || /^[.~]/.test(gn) || g.isTrashed()) continue;
      var am = /^antwort--(.+?)--/.exec(gn);
      aufF.push({ id: am ? am[1] : gn.replace(/\.(md|txt)$/, ""), antwort: !!am, upd: g.getLastUpdated().getTime() });
    }
  }

  // 2) Alles, was der Zwischenspeicher schon weiss, in EINER Abfrage
  var keys = [];
  ergF.forEach(function(x){ keys.push(x.pk, "clbt_" + x.id); });
  aufF.forEach(function(x){ keys.push("clbt_" + x.id); });
  var hit = {};
  for (var i = 0; i < keys.length; i += 100){
    try { var teil = c.getAll(keys.slice(i, i + 100)); Object.keys(teil).forEach(function(k){ hit[k] = teil[k]; }); } catch(e){}
  }
  var neuAblegen = {};
  var titelVon = function(id){
    var k = "clbt_" + id;
    if (hit[k]){ neuAblegen[k] = hit[k]; return hit[k]; }
    var txt = "";
    [auf, erl].forEach(function(o){
      if (txt || !o) return;
      var it3 = o.getFilesByName(id + ".md");
      if (it3.hasNext()) txt = it3.next().getBlob().getDataAsString("UTF-8").slice(0, 3000);
    });
    var t = clBrTitel_(txt, id);
    hit[k] = neuAblegen[k] = t;
    return t;
  };

  // 3) Ergebnisdateien: nur bei unbekanntem Stand die Datei lesen
  ergF.forEach(function(x){
    var p = null;
    if (hit[x.pk]){ try { p = JSON.parse(hit[x.pk]); } catch(e){ p = null; } }
    if (!p){
      var txt = x.f.getBlob().getDataAsString("UTF-8");
      p = /^#\s*Auftrag\s/.test(txt) ? clBrErgebnis_(txt, x.upd) : { status: "" };
    }
    neuAblegen[x.pk] = JSON.stringify(p);
    if (!p.status) return;
    if (p.status === "fertig" && x.upd < seitFertig) return;   // alte fertige Auftraege nicht mehr zeigen
    out["pc-" + x.id] = { thema: titelVon(x.id), chat: "PC-Brücke", status: p.status, stand: p.stand,
                          ts: new Date(x.upd).toISOString(), runde: p.runde, quelle: "bruecke" };
  });
  aufF.forEach(function(x){
    var key = "pc-" + x.id, alt = out[key];
    out[key] = { thema: alt ? alt.thema : titelVon(x.id), chat: "PC-Brücke", status: "laeuft",
                 stand: x.antwort ? "Deine Rückmeldung ist angekommen, wird gleich bearbeitet." : "Auftrag ist angekommen, startet gleich.",
                 ts: new Date(x.upd).toISOString(), runde: x.upd, quelle: "bruecke" };
  });

  // 4) Einzelstaende (neu + Treffer, verlaengert die Haltezeit) und Gesamtergebnis ablegen
  try { if (Object.keys(neuAblegen).length) c.putAll(neuAblegen, 21600); } catch(e){}
  try { c.put("cl_br", JSON.stringify(out), CL_BR_MERKEN_S); } catch(e){}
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
