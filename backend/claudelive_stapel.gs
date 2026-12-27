/* Claude Live — Review-Stapel (2026-12-22) = Entscheidungen fuer Sandro (seine Regel vom 27.12.2026).

   Oben in Claude Live steht NUR, was Sandro entscheiden muss: Eintraege (Video, Bild, Bildvergleich, Link, Tabelle,
   Text) mit einer Frage in einem Satz (Feld "frage"), optional mit Frist ("frist"). Reihenfolge: Frist zuerst
   (frueheste oben), dann ohne Frist (am laengsten wartend zuerst); nie nach Art oder Nummer.
   Entschieden (freigegeben/aendern), entfernt oder bei jemand anderem ("auf": Name) = faellt oben heraus.
   Eintraege OHNE Frage kommen nie nach oben; sie stehen bei ihrer Aufgabe und unter "Alle Dateien".
   "zeigen"/"springen" ("Zeig mir …") blendet einen Eintrag ohne Frage 15 Minuten ein, er zaehlt nicht als Entscheidung.

   Jeder Eintrag hat eine feste Nummer (M1, M2 …; seit 27.12.2026 fortlaufend ueber alle Projekte), einen Stand
   (offen | freigegeben | aendern + Notiz) und alle Fassungen (neue Fassung ersetzt die alte, die alte bleibt im Verlauf).
   Projekt: angegeben, sonst aus Nummer, Datei, Bereich oder Aufgabe (clStProjektFuer_), nie mehr "das zuletzt benutzte".
   Kennzeichen auf der Seite ist der Bereich; das Projekt steht dort nur, wenn es eine Nummer zweimal gibt (Altbestand M1, M2).

   Steuerung = Befehlsdateien im Drive-Ordner "Claude Code/PC-Bruecke/Live/" (die Claude-App legt einfach eine
   Datei an; PC-Sitzungen per claude_live.py stapel …). Das Backend liest neue Dateien in der Cloud (kein PC
   dazwischen), wendet sie der Reihe nach an und legt den Zustand lesbar ab:
       PC-Bruecke/Live/_stapel.json        ganzer Zustand (Nummern, Staende, Fassungen, letzte Fehlermeldungen);
                                           "entscheidungen" = was gerade oben steht, in dieser Reihenfolge
       PC-Bruecke/Live/_gerade-offen.json  welche Nummer gerade auf dem Handy offen ist (meldet die Seite)
   Dateien mit "_", "." oder "~" am Anfang sind keine Befehle. Nichts wird geloescht.
   Format + Befehle: PC-Bruecke/LIVE-FORMAT.md. Eine Freigabe ist nur eine Markierung (nichts wird gepostet).

   Ein Schreiber: nur dieses Backend schreibt _stapel.json/_gerade-offen.json (ScriptLock). */

var CL_ST_DATEI = "_stapel.json";
var CL_OFFEN_DATEI = "_gerade-offen.json";
var CL_ST_NACHLAUF = 15 * 60 * 1000;      // so weit zurueck nach spaet hochgeladenen Dateien suchen
var CL_ST_WARTEN = 10 * 60 * 1000;        // so lange auf eine noch nicht hochgeladene Datei warten (muss < CL_ST_NACHLAUF sein)
var CL_ST_ZEIGEN = 15 * 60 * 1000;        // so lange bleibt "Zeig mir …" ohne Entscheidung oben eingeblendet
var CL_ST_STAND = { offen:1, freigegeben:1, aendern:1 };

function clStLeer_(){
  return { version: 1, projekt: "Allgemein", projekte: {}, stapel: [], sprung: null, seq: 0,
           bis_ms: 0, verarbeitet: [], meldungen: [], geaendert: "" };
}
function clLiveOrdner_(){
  var br = clBruecke_();
  return br ? clOrdnerKind_("CL_LIVE_FOLDER_ID", br, "Live") : null;
}
function clStLaden_(){
  var c = cache_(), roh = null;
  try { roh = c.get("cl_st"); } catch(e){}
  if (roh){ try { return JSON.parse(roh); } catch(e){} }
  var live = clLiveOrdner_(), st = null;
  if (live){
    var it = live.getFilesByName(CL_ST_DATEI);
    while (it.hasNext()){
      var f = it.next(); if (f.isTrashed()) continue;
      try { st = JSON.parse(f.getBlob().getDataAsString("UTF-8")); } catch(e){ st = null; }
      props_().setProperty("CL_ST_FILE_ID", f.getId());
      break;
    }
  }
  st = clObj_(st) || clStLeer_();
  try { var t = JSON.stringify(st); if (t.length < 95000) c.put("cl_st", t, 21600); } catch(e){}
  return st;
}
function clStSpeichern_(st){
  st.geaendert = new Date().toISOString();
  var ent = clStEntscheidungen_(st);
  st.entscheidungen = ent.map(function(x){               // lesbar fuer App und PC: was gerade oben steht
    return { projekt: x.projekt, nr: x.nr, titel: x.e.stapeltitel || x.e.titel || "", frage: x.e.frage, frist: x.e.frist || "",
             frist_geschaetzt: !!x.e.frist_ca, seit: x.e.frage_ts || "", aufgabe: x.e.aufgabe || "" };
  });
  st.stapel = ent.filter(function(x){ return x.projekt === st.projekt; }).map(function(x){ return x.nr; });
  var txt = JSON.stringify(st, null, 1);
  try { if (txt.length < 95000) cache_().put("cl_st", JSON.stringify(st), 21600); else cache_().remove("cl_st"); } catch(e){}
  var id = props_().getProperty("CL_ST_FILE_ID"), f = null;
  if (id){ try { f = DriveApp.getFileById(id); if (f.isTrashed()) f = null; } catch(e){ f = null; } }
  if (f) f.setContent(txt);
  else {
    var live = clLiveOrdner_();
    if (live){ f = live.createFile(CL_ST_DATEI, txt, "application/json"); props_().setProperty("CL_ST_FILE_ID", f.getId()); }
  }
}
function clStMeldung_(st, datei, text){
  st.meldungen = (st.meldungen || []).concat([{ ts: new Date().toISOString(), datei: clKurz_(datei, 80), text: clKurz_(text, 200) }]).slice(-20);
}
function clStNr_(v){
  var s = String(v == null ? "" : v).trim().toUpperCase().replace(/\s+/g, "");
  if (/^\d{1,4}$/.test(s)) s = "M" + s;
  return /^[A-Z0-9][A-Z0-9-]{0,7}$/.test(s) ? s : "";
}
function clStNrListe_(v){
  var arr = Array.isArray(v) ? v : String(v == null ? "" : v).split(/[,;\s]+/);
  return arr.map(clStNr_).filter(function(x){ return x; });
}
function clStProjekt_(st, name){
  var n = clKurz_(String(name || st.projekt || "Allgemein").trim() || "Allgemein", 60);
  if (!clObj_(st.projekte)) st.projekte = {};
  if (!st.projekte[n]) st.projekte[n] = { naechste: 1, schluessel: {}, eintraege: {} };
  return { name: n, p: st.projekte[n] };
}
// Projekt wechseln. Offene Entscheidungen anderer Projekte bleiben oben stehen.
function clStWechsel_(st, name){
  var pr = clStProjekt_(st, name);
  st.projekt = pr.name;
  return pr;
}
// Neue Nummern laufen ueber alle Projekte weiter: "M28" gibt es im Anruf nur einmal.
function clStNaechste_(st){
  var hoch = 0;
  Object.keys(st.projekte || {}).forEach(function(pn){
    var P = st.projekte[pn];
    hoch = Math.max(hoch, (Number(P.naechste) || 1) - 1);
    Object.keys(P.eintraege || {}).forEach(function(nr){ var m = /^M(\d+)$/.exec(nr); if (m) hoch = Math.max(hoch, Number(m[1])); });
  });
  return hoch + 1;
}
// Steht eine Nummer oder Datei in mehreren Projekten: das Projekt, in dem sich zuletzt etwas getan hat.
function clStJuengstes_(st, namen, nrVon){
  var best = "", ts = "";
  namen.forEach(function(pn){
    var e = (st.projekte[pn].eintraege || {})[nrVon(st.projekte[pn])];
    if (!e) return;
    var f = e.fassungen[e.fassungen.length - 1] || {}, t = [e.angelegt, e.stand_ts, f.ts].map(function(x){ return String(x || ""); }).sort().pop();
    if (!best || t > ts){ best = pn; ts = t; }
  });
  return best;
}
// Projekt fuer einen Eintrag ohne Angabe (27.12.2026). Frueher das zuletzt benutzte: so stand "Exasync fuer Bodo" an Karten zu
// Bewerbung und Einkauf. Jetzt der Reihe nach: Nummer oder Datei gibt es schon -> dort; Bereich -> wo die meisten Karten dieses
// Bereichs stehen, sonst heisst das Projekt wie der Bereich; Aufgabe -> wie ihre neueste Karte; nichts bekannt -> "Allgemein".
function clStProjektFuer_(st, nr, schluessel, bereich, aufgabe){
  var pn = Object.keys(st.projekte || {}), klein = function(s, n){ return clKurz_(String(s == null ? "" : s).trim(), n).toLowerCase(); };
  if (nr){ var z = clStFinde_(st, nr, ""); if (!z.fehler) return z.projekt; }
  var da = clStJuengstes_(st, pn, function(P){ return (P.schluessel || {})[schluessel]; });
  if (da) return da;
  var ber = klein(bereich, 40), auf = klein(aufgabe, 80), meiste = 0, best = "", ts = "";
  pn.forEach(function(n){
    var E = st.projekte[n].eintraege || {}, treffer = Object.keys(E).filter(function(k){ return ber ? klein(E[k].bereich, 40) === ber : auf && klein(E[k].aufgabe, 80) === auf; });
    if (!treffer.length) return;
    var neu = treffer.map(function(k){ return String(E[k].angelegt || ""); }).sort().pop(), zahl = ber ? treffer.length : 1;
    if (zahl > meiste || (zahl === meiste && neu > ts)){ meiste = zahl; best = n; ts = neu; }
  });
  return best || clKurz_(String(bereich == null ? "" : bereich).trim(), 40) || "Allgemein";
}
function clStStand_(v){
  var w = String(v || "").trim().toLowerCase().replace("ä", "ae");
  if (/^(frei|ok|passt|gut|fertig|erledigt|freigegeben)/.test(w)) return "freigegeben";
  if (/^(aender|korr|nochmal|ueberarb)/.test(w)) return "aendern";
  if (/^offen/.test(w)) return "offen";
  return "";
}

// ---------- Entscheidungen (27.12.2026): was oben steht und in welcher Reihenfolge ----------
// im_stapel = soll oben stehen; "entfernen" und jede Entscheidung nehmen es zurueck.
function clStOben_(e){
  return !!(e && e.frage && e.im_stapel && (e.stand || "offen") === "offen" && !e.auf);
}
function clStEntscheidungen_(st){
  var out = [];
  Object.keys(st.projekte || {}).forEach(function(pn){
    var E = st.projekte[pn].eintraege || {};
    Object.keys(E).forEach(function(nr){ if (clStOben_(E[nr])) out.push({ projekt: pn, nr: nr, e: E[nr] }); });
  });
  var dran = function(x){ return (x.e.frist || "9999-12-31") + "|" + (x.e.frage_ts || x.e.stand_ts || ""); };
  return out.sort(function(a, b){ var x = dran(a), y = dran(b); return x < y ? -1 : x > y ? 1 : 0; });
}
// Per "zeigen"/"springen" eingeblendet: ohne Entscheidung, nur kurze Zeit
function clStGezeigt_(st){
  var g = clObj_(st.gezeigt);
  if (!g || Date.now() - Number(g.ts || 0) > CL_ST_ZEIGEN) return [];
  return (g.liste || []).map(function(x){
    var P = (st.projekte || {})[x.projekt];
    return { projekt: x.projekt, nr: x.nr, e: P ? P.eintraege[x.nr] : null };
  }).filter(function(x){ return x.e && !clStOben_(x.e); });
}
function clStSprung_(st, liste){                     // zum ersten springen; was keine Entscheidung ist, wird eingeblendet
  if (!liste.length) return;
  clStSprungSeq_(st);
  st.sprung_seq++;
  st.sprung = { nr: liste[0].nr, projekt: liste[0].projekt, seq: st.sprung_seq, ts: Date.now() };
  var nur = liste.filter(function(x){ return !clStOben_(st.projekte[x.projekt].eintraege[x.nr]); });
  st.gezeigt = nur.length ? { ts: Date.now(), liste: nur.slice(0, 30) } : null;
}
function clStAusblenden_(st, projekt, nr){
  if (clObj_(st.gezeigt)) st.gezeigt.liste = (st.gezeigt.liste || []).filter(function(x){ return x.nr !== nr || x.projekt !== projekt; });
}
function clStSprungSeq_(st){ st.sprung_seq = Math.max(Number(st.sprung_seq) || 0, st.sprung ? Number(st.sprung.seq) || 0 : 0); }

// Eintrag zu einer Nummer. Ohne Projektangabe gilt der, den Sandro gerade sieht, sonst der mit der juengsten Aenderung.
function clStFinde_(st, nr, projekt){
  var alle = Object.keys(st.projekte || {}).filter(function(pn){ return (st.projekte[pn].eintraege || {})[nr]; }), z = "";
  if (projekt){
    projekt = clKurz_(String(projekt), 60);
    z = alle.indexOf(projekt) >= 0 ? projekt : "";
  } else if (alle.length > 1){
    var gez = clStGezeigt_(st);
    var sicht = alle.filter(function(pn){
      return clStOben_(st.projekte[pn].eintraege[nr]) || gez.some(function(x){ return x.projekt === pn && x.nr === nr; });
    });
    if (sicht.length > 1) return { fehler: nr + " steht zweimal oben (" + sicht.join(", ") + "). Bitte projekt dazuschreiben." };
    z = sicht[0] || clStJuengstes_(st, alle, function(){ return nr; });
  } else z = alle[0] || "";
  if (!z) return { fehler: nr + " gibt es " + (projekt ? "im Projekt „" + projekt + "“ " : "") + "nicht." };
  return { projekt: z, p: st.projekte[z], e: st.projekte[z].eintraege[nr] };
}

// Frage in einem Satz. true/"ja" = "In Ordnung so?", leer oder "-" = keine Frage.
function clStFrageText_(v){
  if (v == null || v === false) return "";
  var s = String(v).replace(/\s+/g, " ").trim();
  if (v === true || /^(ja|true|1)$/i.test(s)) return "In Ordnung so?";
  return /^(-|nein|keine|false|0)?$/i.test(s) ? "" : clKurz_(s, 200);
}
// Frist: JJJJ-MM-TT, TT.MM.JJJJ, TT.MM., heute, morgen; "~" davor = geschaetzt; leer oder "-" = keine.
function clStFrist_(v){
  var s = String(v == null ? "" : v).trim().toLowerCase(), ca = /^(~|ca\.?\s|etwa\s)/.test(s), m, j, mo, t;
  s = s.replace(/^(~|ca\.?\s|etwa\s)\s*/, "");
  if (/^(-|keine|kein)?$/.test(s)) return { tag: "", ca: false };
  var heute = Utilities.formatDate(new Date(), "Europe/Berlin", "yyyy-MM-dd"), h = Date.parse(heute + "T00:00:00Z");
  var iso = function(ms){ return new Date(ms).toISOString().slice(0, 10); };
  var echt = function(y, a, b){ var d = new Date(Date.UTC(y, a - 1, b)); return d.getUTCMonth() === a - 1 && d.getUTCDate() === b ? d.getTime() : null; };
  if (s === "heute") return { tag: heute, ca: ca };
  if (s === "morgen") return { tag: iso(h + 864e5), ca: ca };
  if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[t ].*)?$/.exec(s))){ j = +m[1]; mo = +m[2]; t = +m[3]; }
  else if ((m = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})?(?:[ ,].*)?$/.exec(s))){ t = +m[1]; mo = +m[2]; j = m[3] ? (m[3].length === 2 ? 2000 : 0) + +m[3] : 0; }
  else return { fehler: "Frist „" + clKurz_(s, 30) + "“ nicht verstanden (TT.MM.JJJJ, JJJJ-MM-TT, heute, morgen)." };
  var y0 = +heute.slice(0, 4), best = null;           // ohne Jahr: das Jahr, in dem das Datum heute am naechsten liegt
  (j ? [j] : [y0 - 1, y0, y0 + 1]).forEach(function(y){
    var ms = echt(y, mo, t);
    if (ms !== null && (best === null || Math.abs(ms - h) < Math.abs(best - h))) best = ms;
  });
  return best === null ? { fehler: "Frist „" + clKurz_(s, 30) + "“ ist kein gültiges Datum." } : { tag: iso(best), ca: ca };
}
// Felder aus dem Eintrag, sonst aus dem ganzen Befehl
function clStFrageFelder_(x, b){
  var o = {};
  [["frage", "entscheidung"], ["frist", "bis"], ["auf", "liegt_bei"]].forEach(function(namen){
    [x, b].forEach(function(q){
      namen.forEach(function(n){ if (q && o[namen[0]] === undefined && q[n] !== undefined && q[n] !== null) o[namen[0]] = q[n]; });
    });
  });
  return o;
}
// Frage, Frist und "liegt bei" eintragen; was nicht im Befehl steht, bleibt. neu = neue Fassung: die alte Frage gilt wieder.
function clStFrageSetzen_(st, e, f, neu, jetzt, datei){
  var alt = e.frage || "", oben = clStOben_(e), gefragt = false;
  if (f.frage !== undefined){
    var fr = clStFrageText_(f.frage);
    if (fr){ e.frage = fr; gefragt = true; }
    else if (alt){                                    // Frage zurueckgenommen: Wortlaut bleibt in der Historie
      e.staende = (e.staende || []).concat([{ stand: e.stand, notiz: "Frage zurückgenommen", ts: jetzt, fassung: e.fassungen.length, frage: alt }]).slice(-30);
      delete e.frage; delete e.frage_ts; delete e.frist; delete e.frist_ca; e.im_stapel = false;
    }
  } else if (neu && alt && !e.auf) gefragt = true;
  if (f.frist !== undefined){
    var d = clStFrist_(f.frist);
    if (d.fehler) clStMeldung_(st, datei, e.nr + ": " + d.fehler);
    else {
      if (d.tag) e.frist = d.tag; else delete e.frist;
      if (d.tag && d.ca) e.frist_ca = true; else delete e.frist_ca;
    }
  }
  if (gefragt){
    if (!oben || neu || e.frage !== alt) e.frage_ts = jetzt;
    if ((e.stand || "offen") !== "offen"){ e.stand = "offen"; e.notiz = ""; e.stand_ts = jetzt; }
    e.im_stapel = true;
    if (f.auf === undefined) delete e.auf;
  }
  if (f.auf !== undefined){                           // liegt bei jemand anderem -> oben heraus; "-" = wieder bei Sandro
    var a = clKurz_(String(f.auf), 60);
    if (a && !/^(-|sandro|mich|dich|ich|du)$/i.test(a)) e.auf = a;
    else if (e.auf){ delete e.auf; if (e.frage){ e.im_stapel = true; e.frage_ts = jetzt; } }
  }
  if (!e.frage){
    e.im_stapel = false;
    if (f.frist !== undefined && e.frist) clStMeldung_(st, datei, e.nr + ": Frist ohne Frage, steht deshalb nicht oben (Feld frage fehlt).");
  }
}

// ---------- Inhalt eines Eintrags (eine Fassung) pruefen ----------
var clStFehlt_ = false;                              // in diesem Befehl fehlte eine Datei (evtl. noch nicht hochgeladen)
function clStMedium_(ref, typ){
  var f = clDateiFinden_(ref);
  if (typeof f === "string"){ if (/nicht (gefunden|erreichbar)/.test(f)) clStFehlt_ = true; return { fehler: f }; }
  var name = f.getName(), ext = name.split(".").pop().toLowerCase(), mime = (CL_ENDUNG[typ] || {})[ext];
  if (!mime) return { fehler: name + ": Dateityp ." + ext + " ist für " + typ + " nicht freigegeben." };
  var fr = clFreigabe_(f);
  if (fr !== "ok") return { fehler: fr === "privat" ? "Privater Ort – wird nicht angezeigt." : ("Nicht freigegeben: " + fr) };
  var m = { id: f.getId(), name: clKurz_(name, 120), mime: mime, groesse: f.getSize(),
            teile: Math.max(1, Math.ceil(f.getSize() / CL_TEIL)), link: f.getUrl() };
  if (f.getSize() > CL_DATEI_MAX) m.nur_link = true;
  return { m: m, f: f };
}
function clStInhalt_(x){
  var typ = String(x.typ || "").trim().toLowerCase();
  typ = { webseite:"link", url:"link", foto:"bild", image:"bild", table:"tabelle", bildvergleich:"vergleich", vorher_nachher:"vergleich" }[typ] || typ;
  var datei = x.datei || x.datei_id || x.file || "";
  var bilder = Array.isArray(x.bilder) ? x.bilder : (x.datei_b ? [datei, x.datei_b] : null);
  if (!typ){
    if (bilder && bilder.length >= 2) typ = "vergleich";
    else if (datei){
      var e0 = String(datei).split(".").pop().toLowerCase();
      typ = CL_ENDUNG.video[e0] ? "video" : CL_ENDUNG.bild[e0] ? "bild" : CL_ENDUNG.tabelle[e0] ? "tabelle" : "text";
    } else typ = x.link ? "link" : "text";
  }
  if (!CL_TYPEN[typ]) return { fehler: "Unbekannter Typ „" + clKurz_(typ, 20) + "“ (erlaubt: video, bild, vergleich, link, tabelle, text)." };
  var o = { typ: typ, ts: new Date().toISOString(), medien: [] }, schluessel = [];
  if (x.titel || x.title) o.titel = clKurz_(x.titel || x.title, 120);
  if (x.text) o.text = clKurz_(x.text, 4000);
  if (x.link){ var l = clLink_(x.link); if (!l) return { fehler: "Link verworfen – nur https://-Links." }; o.link = l; schluessel.push("l:" + l.url); }
  if (typ === "vergleich"){
    if (!bilder || bilder.length < 2) return { fehler: "Bildvergleich braucht zwei Bilder (bilder: [A, B])." };
    for (var i = 0; i < 2; i++){
      var r = clStMedium_(bilder[i], "bild");
      if (r.fehler) return { fehler: (i ? "Bild B: " : "Bild A: ") + r.fehler };
      o.medien.push(r.m); schluessel.push(r.m.id);
    }
    o.anzeige = /nach|seite|getrennt/.test(String(x.anzeige || "").toLowerCase()) ? "nacheinander" : "nebeneinander";
  } else if (typ === "video" || typ === "bild"){
    if (!datei) return { fehler: "Typ " + typ + " braucht datei (Pfad in der Ablage oder Drive-ID)." };
    var r2 = clStMedium_(datei, typ);
    if (r2.fehler) return { fehler: r2.fehler };
    o.medien.push(r2.m); schluessel.push(r2.m.id);
  } else if (typ === "tabelle"){
    if (x.tabelle) o.tabelle = clTabNorm_(x.tabelle);
    else if (datei){
      var r3 = clStMedium_(datei, "tabelle");
      if (r3.fehler) return { fehler: r3.fehler };
      if (r3.f.getSize() > 300 * 1024) return { fehler: "Tabelle zu groß." };
      o.tabelle = clTabNorm_(clCsv_(r3.f.getBlob().getDataAsString("UTF-8")));
      o.medien.push(r3.m); schluessel.push(r3.m.id);
    } else if (o.text){ var mt = clMdTabelle_(o.text); if (mt){ o.tabelle = clTabNorm_(mt); delete o.text; } }
    if (!o.tabelle) return { fehler: "Tabelle fehlt (tabelle: {head, rows} oder datei: …csv)." };
  } else if (typ === "text"){
    if (datei){
      var r4 = clStMedium_(datei, "text");
      if (r4.fehler) return { fehler: r4.fehler };
      if (r4.f.getSize() > 300 * 1024) return { fehler: "Text-Datei zu groß." };
      o.text = clKurz_(r4.f.getBlob().getDataAsString("UTF-8"), 4000);
      o.medien.push(r4.m); schluessel.push(r4.m.id);
    }
    if (!o.text) return { fehler: "Text fehlt." };
  } else if (typ === "link" && !o.link) return { fehler: "Typ link braucht link: https://…" };
  if (!schluessel.length) schluessel.push("t:" + (o.titel || "") + "|" + String(o.text || "").slice(0, 60));
  o.schluessel = schluessel.join("+");
  return o;
}

// ---------- Befehle ----------
function clStBefehl_(st, b, datei){
  var befehl = String(b.befehl || b.aktion || "").trim().toLowerCase().replace("ü", "ue").replace("ä", "ae");
  if (!befehl) befehl = b.typ === "leer" ? "leeren" : "zeigen";
  befehl = { add:"hinzufuegen", neu:"hinzufuegen", hinzu:"hinzufuegen", replace:"ersetzen", status:"stand",
             remove:"entfernen", weg:"entfernen", zurueck:"zurueckholen", wieder:"zurueckholen", jump:"springen",
             zu:"springen", clear:"leeren", leer:"leeren", entscheidung:"frage", frist:"frage" }[befehl] || befehl;
  var pr, nrn, ja = function(v){ return v === true || v === "ja"; };
  if (befehl === "stapel"){                          // neue Runde: hinzufuegen + zum ersten; offene Entscheidungen bleiben stehen
    if (b.projekt) clStWechsel_(st, b.projekt);
    return clStBefehl_(st, Object.assign({}, b, { befehl: "hinzufuegen", eintraege: b.eintraege || [], springen: true }), datei);
  }
  if (befehl === "leeren"){                          // Eingeblendetes weg; Entscheidungen nur mit alle: true (auf Sandros Wort)
    if (b.projekt) clStWechsel_(st, b.projekt);
    clStSprungSeq_(st);
    st.sprung = null; st.gezeigt = null;
    var offen = clStEntscheidungen_(st);
    if (ja(b.alle)) offen.forEach(function(x){ x.e.im_stapel = false; });
    else if (offen.length) clStMeldung_(st, datei, "leeren: " + offen.length + (offen.length === 1 ? " offene Entscheidung bleibt" : " offene Entscheidungen bleiben") +
                                        " stehen (" + offen.map(function(x){ return x.nr; }).join(", ") + ").");
    return;
  }
  if (befehl === "hinzufuegen" || befehl === "zeigen"){
    var liste = Array.isArray(b.eintraege) ? b.eintraege : [b], dran = [];
    liste.forEach(function(x){
      if (!clObj_(x)) return;
      var inh = clStInhalt_(x), ff = clStFrageFelder_(x, b);
      if (inh.fehler){
        clStMeldung_(st, datei, (x.titel ? x.titel + ": " : "") + inh.fehler);
        if (!clStFrageText_(ff.frage)) return;
        // Eine Entscheidung geht auch ohne Datei nicht verloren: Eintrag mit Frage, der Grund steht darin
        var tt = clKurz_(x.titel || x.stapeltitel || "Datei fehlt", 120);
        inh = { typ: "text", ts: new Date().toISOString(), medien: [], titel: tt, text: "Die Datei dazu fehlt: " + inh.fehler, schluessel: "t:" + tt + "|fehlt" };
      }
      var bx = x.bereich !== undefined ? x.bereich : b.bereich;          // 26.12.: Bereich je Eintrag (Wuensche Management, Einkauf …)
      pr = clStWechsel_(st, x.projekt || b.projekt || clStProjektFuer_(st, clStNr_(x.nr), inh.schluessel, bx, x.aufgabe || b.aufgabe));
      var P = pr.p, nr = clStNr_(x.nr) || P.schluessel[inh.schluessel] || "M" + clStNaechste_(st);
      var m = /^M(\d+)$/.exec(nr); if (m && Number(m[1]) >= P.naechste) P.naechste = Number(m[1]) + 1;
      var e = P.eintraege[nr], neu = false;
      if (!e){
        e = P.eintraege[nr] = { nr: nr, angelegt: inh.ts, stand: "offen", notiz: "", stand_ts: inh.ts, staende: [], fassungen: [inh] };
      } else if (e.fassungen[e.fassungen.length - 1].schluessel !== inh.schluessel){
        e.fassungen.push(inh); e.stand = "offen"; e.notiz = ""; e.stand_ts = inh.ts; neu = true;   // andere Datei unter derselben Nummer = neue Fassung
      } else {                                       // gleiche Datei noch einmal: Stand und offene Frage bleiben, wie sie sind
        e.fassungen[e.fassungen.length - 1].titel = inh.titel || e.fassungen[e.fassungen.length - 1].titel;
      }
      if (x.aufgabe || b.aufgabe) e.aufgabe = clKurz_(x.aufgabe || b.aufgabe, 80);
      e.titel = inh.titel || e.titel || "";
      if (x.stapeltitel || b.stapeltitel) e.stapeltitel = clKurz_(x.stapeltitel || b.stapeltitel, 120);
      if (bx !== undefined && bx !== null) e.bereich = clKurz_(String(bx).trim(), 40);
      P.schluessel[inh.schluessel] = nr;
      clStFrageSetzen_(st, e, ff, neu, inh.ts, datei);  // nur mit Frage nach oben
      dran.push({ projekt: pr.name, nr: nr });
    });
    if (befehl === "zeigen" || ja(b.springen)) clStSprung_(st, dran);
    return;
  }
  nrn = clStNrListe_(b.nr || b.nummer || b.nrn);
  if (!nrn.length){ clStMeldung_(st, datei, befehl + ": Nummer fehlt (nr: \"M3\")."); return; }
  var zeig = [];
  nrn.forEach(function(nr){
    var z = clStFinde_(st, nr, befehl === "projekt" ? b.von : b.projekt), e = z.e;
    if (z.fehler){ clStMeldung_(st, datei, befehl + ": " + z.fehler); return; }
    var jetzt = new Date().toISOString(), hier = { projekt: z.projekt, nr: nr }, fragen = clStFrageFelder_(b, null);
    if (befehl === "ersetzen"){
      var inh = clStInhalt_(Object.assign({ typ: e.fassungen[e.fassungen.length - 1].typ, titel: e.titel }, b, { nr: nr }));
      if (inh.fehler){ clStMeldung_(st, datei, "ersetzen " + nr + ": " + inh.fehler); return; }
      e.fassungen.push(inh); e.titel = inh.titel || e.titel;
      if (b.stapeltitel) e.stapeltitel = clKurz_(b.stapeltitel, 120);   // sonst bleibt der Stapel-Titel stehen
      e.stand = "offen"; e.notiz = ""; e.stand_ts = jetzt;
      z.p.schluessel[inh.schluessel] = nr;
      clStFrageSetzen_(st, e, fragen, true, jetzt, datei);   // die Frage gilt auch fuer die neue Fassung, also wieder nach oben
    } else if (befehl === "stand"){
      var s = clStStand_(b.stand || b.status);
      if (!s){ clStMeldung_(st, datei, "stand " + nr + ": erlaubt sind offen, freigegeben, aendern."); return; }
      e.stand = s; e.notiz = clKurz_(b.notiz || "", 300); e.stand_ts = jetzt; delete e.auf;
      e.staende = (e.staende || []).concat([{ stand: s, notiz: e.notiz, ts: jetzt, fassung: e.fassungen.length, frage: e.frage }]).slice(-30);
      e.im_stapel = false;                            // entschieden = faellt oben heraus
      if (s !== "offen") clStAusblenden_(st, z.projekt, nr);
      else clStFrageSetzen_(st, e, Object.assign({ frage: e.frage }, fragen), false, jetzt, datei);
    } else if (befehl === "frage"){                  // Frage stellen/aendern, Frist setzen, "liegt bei" (auf)
      if (fragen.frage === undefined && b.text) fragen.frage = b.text;
      if (!Object.keys(fragen).length){ clStMeldung_(st, datei, "frage " + nr + ": Feld frage, frist oder auf fehlt."); return; }
      clStFrageSetzen_(st, e, fragen, false, jetzt, datei);
      if (e.auf) clStAusblenden_(st, z.projekt, nr);
    } else if (befehl === "entfernen"){
      e.im_stapel = false; clStAusblenden_(st, z.projekt, nr);
    } else if (befehl === "zurueckholen"){           // mit Frage: wieder nach oben; ohne Frage: nur einblenden
      clStFrageSetzen_(st, e, Object.assign({ frage: e.frage }, fragen), false, jetzt, datei);
      if (!clStOben_(e) || ja(b.springen)) zeig.push(hier);
    } else if (befehl === "titel"){                  // nur der Titel im Stapel; Fassungen + interner Name bleiben im Verlauf
      var t = clKurz_(b.stapeltitel || b.titel || "", 120);
      if (!t){ clStMeldung_(st, datei, "titel " + nr + ": Titel fehlt."); return; }
      e.stapeltitel = t;
    } else if (befehl === "bereich"){               // 26.12.: Kennzeichnung oben rechts; leer = keine (statt falsch)
      e.bereich = clKurz_(String(b.bereich || b.titel || "").trim(), 40);
    } else if (befehl === "projekt"){               // 27.12.: umhaengen; Nummer, Frage, Frist, Stand und Fassungen bleiben
      var ziel = clKurz_(String(b.projekt || b.nach || "").trim(), 60);
      if (!ziel){ clStMeldung_(st, datei, "projekt " + nr + ": Zielprojekt fehlt (Feld projekt)."); return; }
      if (ziel === z.projekt) return;
      if (((st.projekte[ziel] || {}).eintraege || {})[nr]){ clStMeldung_(st, datei, "projekt " + nr + ": Die Nummer gibt es in „" + ziel + "“ schon."); return; }
      var Z = clStProjekt_(st, ziel).p, zahl = /^M(\d+)$/.exec(nr);
      Z.eintraege[nr] = e; delete z.p.eintraege[nr];
      Object.keys(z.p.schluessel || {}).forEach(function(k){
        if (z.p.schluessel[k] !== nr) return;
        if (!Z.schluessel[k]) Z.schluessel[k] = nr;
        delete z.p.schluessel[k];
      });
      if (zahl) Z.naechste = Math.max(Z.naechste, Number(zahl[1]) + 1);
      [st.sprung].concat((st.gezeigt || {}).liste || []).forEach(function(x){ if (x && x.nr === nr && x.projekt === z.projekt) x.projekt = ziel; });
    } else if (befehl === "springen") zeig.push(hier);
    else clStMeldung_(st, datei, "Unbekannter Befehl „" + clKurz_(befehl, 20) + "“.");
  });
  clStSprung_(st, zeig);
}
// Fehlt nur die gezeigte Datei (kleiner Befehl kommt vor dem grossen Video im Drive an): Rueckgabe = Name, sonst "".
function clStDatei_(st, f){
  var name = f.getName();
  clStFehlt_ = false;
  if (f.getSize() > 200 * 1024){ clStMeldung_(st, name, "Datei zu groß (max. 200 KB)."); return; }
  var d = clLiveParsen_(f.getBlob().getDataAsString("UTF-8"));
  if (d.fehler){ clStMeldung_(st, name, d.fehler); return; }
  var liste = Array.isArray(d.befehle) ? d.befehle : [d];
  liste.forEach(function(b){
    if (!clObj_(b)) return;
    try { clStBefehl_(st, b, name); } catch(e){ clStMeldung_(st, name, "Fehler: " + String(e).slice(0, 120)); }
  });
  return clStFehlt_ && liste.length === 1 && clObj_(d) && !Array.isArray(d.eintraege) ? String(d.stapeltitel || d.titel || name) : "";
}
var clStWartet_ = [];                                // Befehle, die gerade auf ihre Datei warten (nur fuer die Anzeige)

// Neue Befehlsdateien anwenden (unter ScriptLock). Gibt den (ggf. neuen) Zustand zurueck.
function clStAktualisieren_(){
  var st = clStLaden_(), live = clLiveOrdner_();
  if (!live) return st;
  var q = st.bis_ms ? ("modifiedDate > '" + clRfc_(st.bis_ms - CL_ST_NACHLAUF) + "' and trashed = false") : "trashed = false";
  var it = live.searchFiles(q), neu = [], schon = {};
  (st.verarbeitet || []).forEach(function(id){ schon[id] = 1; });
  while (it.hasNext()){
    var f = it.next(), n = f.getName();
    if (!/\.(json|md|txt)$/i.test(n) || /^[._~]/.test(n) || schon[f.getId()]) continue;
    neu.push({ f: f, ms: f.getLastUpdated().getTime(), n: n });
  }
  if (!neu.length) return st;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return st;
  try {
    try { cache_().remove("cl_st"); } catch(e){}
    st = clStLaden_();                                   // frisch unter Sperre
    (st.verarbeitet || []).forEach(function(id){ schon[id] = 1; });
    neu = neu.filter(function(x){ return !schon[x.f.getId()]; });
    if (!neu.length) return st;
    neu.sort(function(a, b){ return (a.ms - b.ms) || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    var getan = 0;
    clStWartet_ = [];
    neu.forEach(function(x){
      var vorher = JSON.stringify(st), fehlt = clStDatei_(st, x.f);
      if (fehlt && Date.now() - x.ms < CL_ST_WARTEN){   // noch nicht hochgeladen: Zustand zurueck, naechster Puls versucht es wieder
        st = JSON.parse(vorher); clStWartet_.push(fehlt);
        return;
      }
      getan++;
      st.verarbeitet = (st.verarbeitet || []).concat([x.f.getId()]).slice(-400);
      if (x.ms > st.bis_ms) st.bis_ms = x.ms;
    });
    if (getan){
      st.seq = (st.seq || 0) + 1;
      clStSpeichern_(st);
    }
  } finally { lock.releaseLock(); }
  return st;
}

// ---------- Sicht fuer die App ----------
function clStSicht_(e, projekt){
  var f = e.fassungen[e.fassungen.length - 1] || {};
  var o = { nr: e.nr, projekt: projekt, typ: f.typ, titel: e.stapeltitel || e.titel || f.titel || "", stand: e.stand || "offen",
            notiz: e.notiz || "", stand_ts: e.stand_ts || "", fassung: e.fassungen.length,
            v: e.nr + ":" + e.fassungen.length + ":" + (f.ts || ""), aufgabe: e.aufgabe || "", bereich: e.bereich || "",
            frage: clStOben_(e) ? e.frage : "", frist: e.frist || "", frist_ca: !!e.frist_ca, seit: e.frage_ts || "" };
  ["text", "link", "tabelle", "anzeige"].forEach(function(k){ if (f[k]) o[k] = f[k]; });
  o.medien = (f.medien || []).map(function(m){ return m; });
  return o;
}
function clStAlle_(st){
  var out = [];
  Object.keys(st.projekte || {}).forEach(function(pn){
    var P = st.projekte[pn];
    Object.keys(P.eintraege || {}).forEach(function(nr){
      var e = P.eintraege[nr];                        // alle Projekte: nichts faellt aus der Liste, nur weil ein anderes Projekt aktiv ist
      out.push({ nr: nr, projekt: pn, titel: e.stapeltitel || e.titel || "", intern: e.stapeltitel ? (e.titel || "") : "", stand: e.stand, notiz: e.notiz || "", im_stapel: clStOben_(e),
                 frage: e.frage || "", frist: e.frist || "", frist_ca: !!e.frist_ca, auf: e.auf || "",
                 aufgabe: e.aufgabe || "", bereich: e.bereich || "", ts: e.stand_ts || e.angelegt || "", angelegt: e.angelegt || "",
                 fassungen: e.fassungen.map(function(f, i){
                   return { n: i + 1, ts: f.ts, typ: f.typ, titel: f.titel || "",
                            dateien: (f.medien || []).map(function(m){ return { name: m.name, link: m.link }; }),
                            link: f.link ? f.link.url : "" };
                 }) });
    });
  });
  out.sort(function(a, b){ return (b.im_stapel - a.im_stapel) || String(b.ts).localeCompare(String(a.ts)); });
  return out.slice(0, 200);
}
function clStErlaubt_(st, id){
  var ok = false;
  Object.keys(st.projekte || {}).forEach(function(pn){
    var P = st.projekte[pn];
    Object.keys(P.eintraege || {}).forEach(function(nr){
      P.eintraege[nr].fassungen.forEach(function(f){ (f.medien || []).forEach(function(m){ if (m.id === id) ok = true; }); });
    });
  });
  return ok;
}

// Welche Nummer gerade offen ist (meldet die Seite) -> _gerade-offen.json, nur bei Aenderung schreiben
function clStOffenMelden_(st, offen){
  if (!clObj_(offen)) return;
  var nr = clStNr_(offen.nr);
  var P = (st.projekte || {})[String(offen.projekt || st.projekt)] || {}, e = nr ? (P.eintraege || {})[nr] : null;
  var frage = clStOben_(e) ? e.frage : "";
  var sig = (nr || "-") + "|" + String(offen.projekt || "") + "|" + String(offen.v || "") + "|" + frage;
  var c = cache_(), alt = null;
  try { alt = c.get("cl_offen"); } catch(e){}
  if (alt === sig) return;
  try { c.put("cl_offen", sig, 21600); } catch(e){}
  var inhalt = JSON.stringify({ nr: nr || null, projekt: String(offen.projekt || st.projekt), titel: e ? (e.titel || "") : "",
                                fassung: e ? e.fassungen.length : null, stand: e ? e.stand : null, frage: frage,
                                seit: new Date().toISOString(),
                                hinweis: "Von der Seite Claude Live gemeldet, solange sie offen ist. Älter als 1 Minute = evtl. veraltet." }, null, 1);
  var id = props_().getProperty("CL_OFFEN_FILE_ID"), f = null;
  if (id){ try { f = DriveApp.getFileById(id); if (f.isTrashed()) f = null; } catch(err){ f = null; } }
  if (f) f.setContent(inhalt);
  else {
    var live = clLiveOrdner_();
    if (live){ f = live.createFile(CL_OFFEN_DATEI, inhalt, "application/json"); props_().setProperty("CL_OFFEN_FILE_ID", f.getId()); }
  }
}

function clPuls(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var out = { ok:true, jetzt: Date.now() }, st;
  try { st = clStAktualisieren_(); }
  catch(e){ out.fehler = String(e).slice(0, 160); try { st = clStLaden_(); } catch(e2){ st = clStLeer_(); } }
  var meld = (st.meldungen || []).filter(function(m){ return Date.now() - Date.parse(m.ts) < 10 * 60 * 1000; });
  out.stapel = { projekt: st.projekt, seq: st.seq || 0, sprung: st.sprung || null,
                 eintraege: clStEntscheidungen_(st).map(function(x){ return clStSicht_(x.e, x.projekt); }),       // nach Dringlichkeit
                 gezeigt: clStGezeigt_(st).map(function(x){ var o = clStSicht_(x.e, x.projekt); o.nur_zeigen = true; return o; }),
                 wartet: clStWartet_.length ? clKurz_(clStWartet_.join(", "), 160) : "",
                 meldung: meld.length ? meld[meld.length - 1] : null };
  if (Number(body.seq) !== Number(st.seq || 0)) out.alle = clStAlle_(st);
  try { clStOffenMelden_(st, body.offen); } catch(e){}
  try {
    var id = props_().getProperty("CL_FILE_ID");
    if (id) out.cl_stand = DriveApp.getFileById(id).getLastUpdated().getTime();
  } catch(e){}
  return out;
}

function clDatei(body){
  if (!clIstAdmin_(body)) return { ok:false, error:"Nur Admin." };
  var id = String(body.id || "");
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) return { ok:false, error:"Ungültige Datei." };
  var ok = null; try { ok = cache_().get("clmed_" + id); } catch(e){}
  if (!ok){
    if (!clStErlaubt_(clStLaden_(), id)) return { ok:false, error:"Datei ist nicht für Claude Live freigegeben." };
    try { cache_().put("clmed_" + id, "1", 21600); } catch(e){}
  }
  return clDateiTeil_(id, Math.floor(Number(body.teil) || 0));
}
function clDateiTeil_(id, teil){
  var f; try { f = DriveApp.getFileById(id); } catch(e){ return { ok:false, error:"Datei nicht gefunden." }; }
  var groesse = f.getSize(), teile = Math.max(1, Math.ceil(groesse / CL_TEIL));
  if (groesse > CL_DATEI_MAX) return { ok:false, error:"Zu groß für die direkte Anzeige.", link: f.getUrl() };
  if (teil < 0 || teil >= teile) return { ok:false, error:"Teil außerhalb." };
  var bytes = f.getBlob().getBytes();
  var stueck = (teile === 1) ? bytes : bytes.slice(teil * CL_TEIL, Math.min(groesse, (teil + 1) * CL_TEIL));
  return { ok:true, teil: teil, teile: teile, groesse: groesse, b64: Utilities.base64Encode(stueck) };
}

// Selbsttest im Editor: wendet neue Befehlsdateien an (wie ein Puls) und protokolliert Zeiten + Stapel.
function clStSelbsttest(){
  var t0 = Date.now();
  var st = clStAktualisieren_(), t1 = Date.now(), ent = clStEntscheidungen_(st);
  Logger.log("Aktualisieren %s ms · Projekt %s · seq %s · Entscheidungen oben %s", t1 - t0, st.projekt, st.seq, ent.length);
  ent.forEach(function(x){
    Logger.log("%s | %s | Frist %s | %s | %s", x.nr, x.projekt, x.e.frist || "-", x.e.frage, x.e.stapeltitel || x.e.titel);
  });
  Logger.log("Meldungen: %s", JSON.stringify((st.meldungen || []).slice(-5).map(function(m){ return m.text; })));
  var t2 = Date.now(); clStAktualisieren_(); Logger.log("Puls ohne Neues: %s ms", Date.now() - t2);
}

// ---------- Zeitausloeser (v28, 2026-12-27): Befehle alle 5 min einlesen, auch wenn Claude Live nirgends offen ist ----------
// Kein doppeltes Verarbeiten: clStAktualisieren_ arbeitet unter ScriptLock und fuehrt "verarbeitet" (Datei-IDs),
// egal ob der Puls der Seite oder dieser Ausloeser zuerst kommt. Waermt nebenbei die Aufgabenliste vor.
// EINRICHTEN (einmalig, braucht die Google-Freigabe "script.scriptapp" = Ausloeser verwalten):
//   1. appsscript.json: "https://www.googleapis.com/auth/script.scriptapp" in oauthScopes ergaenzen, clasp push
//   2. im Apps-Script-Editor clStTaktEinrichten ausfuehren und "Zulassen" klicken
//   3. neue Web-App-Version bereitstellen (gleiche Bereitstellungs-ID, Live-URL bleibt)
// Abschalten: clStTaktAus ausfuehren.
function clStTakt(){
  try { clStAktualisieren_(); } catch(e){ console.warn("clStTakt Stapel: " + e); }
  try { cache_().remove("cl_br"); clBrueckenAufgaben_(); } catch(e){ console.warn("clStTakt Aufgaben: " + e); }
}
function clStTaktEinrichten(){
  clStTaktAus();
  ScriptApp.newTrigger("clStTakt").timeBased().everyMinutes(5).create();
  Logger.log("Zeitausloeser clStTakt alle 5 min eingerichtet.");
}
function clStTaktAus(){
  ScriptApp.getProjectTriggers().forEach(function(t){
    if (t.getHandlerFunction() === "clStTakt") ScriptApp.deleteTrigger(t);
  });
}
