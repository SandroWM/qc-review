/* QC-Review-App — Front-end. Vanilla JS, kein Build-Schritt. V2 (W2-Haertung + Typ-Tabs, 2026-07-02).
   Demo-Modus laeuft ohne Backend; fuer live CONFIG.BACKEND_URL setzen + DEMO_MODE=false.
   Reviewer entscheidet NUR approve/reject (OK/nicht-OK) + Grund. Ob revision/neu erstellt wird,
   entscheidet das System (sop-09-05), nicht der Mensch.
   V2: Typ-Tabs (Board je Content-Typ inkl. Skript — Sandro-Vorgabe D22), XSS-sichere DOM-Erzeugung
   (kein innerHTML mit Sheet-Daten), try/catch um alle API-Aufrufe (Button haengt nicht mehr),
   Skript-Items als Text, Tastatur (A/R, 1-5, Enter), Verdienst als Basis-Stuecklohn gelabelt,
   Screening via Test-Ref (?test=...) mit Server-Scoring. */

const CONFIG = {
  BACKEND_URL: "https://script.google.com/macros/s/AKfycbzMz2-tgzHRm_aPddPpAUiTW1I4NzZNtyF79LDPrkIU2WXfOc7639otJIcpTD1NTy46/exec",
  DEMO_MODE: false,
  QUOTA_PCT: 30,          // qc-begruendung-quote-prozent (Default; live aus sheet-48)
  RATE: { Bild: 0.025, Video: 0.06, "editiertes-Video": 0.06, Skript: 0.05, Plan: 0.10, Konzept: 0.10 }
};
const TYPES = ["Bild","Video","editiertes-Video","Skript","Plan","Konzept"];

const $ = (id) => document.getElementById(id);
const state = { token:null, testRef:null, role:null, name:null, vaId:null, mode:"review", typ:null,
                item:null, decision:null, rating:0, busy:false,
                done:0, described:0, agree:0, agreeBase:0, earn:0,
                scrTotal:0, scrCorrect:0, scrServer:null };

/* ---------- Platzhalter-Bilder (nur Demo) ---------- */
function ph(label, hue){
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='380'>
    <rect width='300' height='380' fill='hsl(${hue} 32% 86%)'/>
    <circle cx='150' cy='140' r='58' fill='hsl(${hue} 30% 70%)'/>
    <rect x='70' y='214' width='160' height='150' rx='70' fill='hsl(${hue} 30% 70%)'/>
    <text x='150' y='360' font-family='sans-serif' font-size='15' fill='hsl(${hue} 25% 38%)' text-anchor='middle'>${label}</text>
  </svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

/* ---------- Demo-Backend (in-JS) ---------- */
const DEMO = {
  users: {
    sandro:  { pass:"demo", role:"admin", name:"Sandro", vaId:"" },
    "va-007":{ pass:"demo", role:"va",    name:"Maria",  vaId:"va-007" }
  },
  creators: {
    luna:{ name:"Luna", hue:265 }, mia:{ name:"Mia", hue:165 },
    aria:{ name:"Aria", hue:18 }, nora:{ name:"Nora", hue:330 }
  },
  queue:[
    { creator:"luna", typ:"Bild",   src:"sop-05-05 · PPV",  vaDecision:"approve" },
    { creator:"mia",  typ:"Bild",   src:"sop-02-01 · Feed", vaDecision:"approve" },
    { creator:"aria", typ:"Video",  src:"sop-03-01 · Reel", vaDecision:"reject"  },
    { creator:"luna", typ:"Skript", src:"sop-01-32 · Reel-Skript", vaDecision:"approve",
      text:"Reel reel-00412 · reel\n\nHOOK (0-1s): \"POV: dein Gym-Crush merkt, dass du seine Playlist hoerst\" — Close-up, direkter Blick.\n\nBODY: 3 Cuts auf Beat. Cut 1: Kopfhoerer rein, Blick zur Seite. Cut 2: Lip-sync Zeile 1, Haare zurueck. Cut 3: Lachen, Kamera-Schwenk.\n\nENDPART: Text-Overlay \"folg mir fuer Teil 2\" + Zwinkern.\n\n— Caption —\ner hat es gemerkt... 🙈 #gymtok #playlist" },
    { creator:"nora", typ:"Bild",   src:"sop-02-01 · Feed", vaDecision:"approve" },
    { creator:"mia",  typ:"Skript", src:"sop-01-32 · Carousel", vaDecision:"reject",
      text:"Reel reel-00415 · carousel\n\n[Slide 1/4 · Hook] \"3 Dinge, die ich vor 10k Followern gern gewusst haette\" — Bild: Spiegel-Selfie, Text-Overlay gross.\n\n[Slide 2/4 · Value] Konsistenz schlaegt Perfektion — Bild: Schreibtisch-Szene.\n\n[Slide 3/4 · Value] Hooks entscheiden alles — Bild: Nahaufnahme.\n\n[Slide 4/4 · CTA] \"Speichern + folgen fuer mehr\" — Bild: Winken." },
    { creator:"aria", typ:"Video",  src:"sop-05-05 · PPV",  vaDecision:"approve" }
  ],
  golden:[
    { creator:"luna", typ:"Bild", gt:"approve" }, { creator:"mia",  typ:"Bild", gt:"reject"  },
    { creator:"aria", typ:"Bild", gt:"approve" }, { creator:"nora", typ:"Bild", gt:"reject"  },
    { creator:"luna", typ:"Video",gt:"reject"  }, { creator:"mia",  typ:"Bild", gt:"approve" }
  ],
  gIdx:0, done:new Set()
};
function demoRef(cKey){
  const c = DEMO.creators[cKey];
  return Array.from({length:4}, (_,i) => ({ url: ph(c.name.toLowerCase()+" #"+(i+1), c.hue), label:c.name }));
}
function demoItem(raw, idx, prefix){
  const c = DEMO.creators[raw.creator];
  const asset = raw.typ === "Skript"
    ? { kind:"text", text: raw.text || "Skript-Text (Demo)" }
    : { kind:"image", url: ph(c.name.toLowerCase()+" · "+(raw.typ==="Video"?"clip":"img")+"-"+(idx%9+1), c.hue) };
  return {
    itemId: prefix + String(4821+idx),
    contentTyp: raw.typ, sourceSop: raw.src || "golden-set",
    creatorId: raw.creator, creatorName: c.name,
    asset, vaDecision: raw.vaDecision || null,
    reference: demoRef(raw.creator),
    _gt: raw.gt || null, _idx: idx
  };
}
function demoSummary(){
  const out = {}; TYPES.forEach(t=>out[t]=0);
  DEMO.queue.forEach((q,i)=>{ if(!DEMO.done.has(i)) out[q.typ]++; });
  return out;
}

/* ---------- API (Demo oder echt) ---------- */
// Apps Script beantwortet /exec nicht direkt, sondern leitet auf script.googleusercontent.com um.
// Diese Weiterleitung faellt sporadisch aus: am 04.08. gemessen 1 Ausfall in 6 Anfragen, in einer
// zweiten Reihe 0 in 10 — mal trifft es einen, mal keinen. Beim Nutzer kam das bisher als
// "Netzwerk-/Serverfehler: HTTP 404" an, obwohl am Backend nichts fehlt. Darum wiederholen.
// Nur 404/5xx werden wiederholt; 4xx sonst sind echte Antworten (z. B. Rechte) und bleiben stehen.
async function api(action, body){
  if (CONFIG.DEMO_MODE) return demoApi(action, body);
  if (!CONFIG.BACKEND_URL) return { ok:false, error:"Backend nicht konfiguriert (CONFIG.BACKEND_URL)." };
  const payload = JSON.stringify(Object.assign({ action }, body));
  let last = "unbekannter Fehler";
  for (let versuch = 0; versuch < 3; versuch++){
    if (versuch) await new Promise(r => setTimeout(r, 400 * versuch));
    let res;
    try {
      res = await fetch(CONFIG.BACKEND_URL, {
        method:"POST", headers:{ "Content-Type":"text/plain;charset=utf-8" }, body: payload });
    } catch(e){ last = (e && e.message) || String(e); continue; }
    if (res.ok){
      const j = await res.json();
      // Zentraler Sitzungs-Waechter: gemerkte Sitzung (localStorage) ist abgelaufen/revoked ->
      // nicht in jeder View einzeln scheitern, sondern einmal sauber zum Login zurueck.
      if (j && !j.ok && /Sitzung abgelaufen/.test(String(j.error||"")) && state.token && action !== "login"){
        sessionExpired(); return j;
      }
      return j;
    }
    last = "HTTP " + res.status;
    if (res.status !== 404 && res.status < 500) break;
  }
  throw new Error(last);
}
function demoApi(action, body){
  if (action === "login"){
    const u = DEMO.users[(body.username||"").toLowerCase()];
    if (!u || u.pass !== body.password) return { ok:false, error:"Falsche Zugangsdaten." };
    return { ok:true, token:"demo", role:u.role, name:u.name, vaId:u.vaId };
  }
  if (action === "next"){
    if (body.mode === "screening"){
      if (DEMO.gIdx >= DEMO.golden.length)
        return { ok:true, item:null, stats:{ done:DEMO.gIdx, total:DEMO.golden.length, finished:true,
          scorePct: state.scrTotal ? Math.round(state.scrCorrect/state.scrTotal*100) : 0 } };
      const it = demoItem(DEMO.golden[DEMO.gIdx], DEMO.gIdx, "gold-");
      return { ok:true, item:it, reference:[], stats:{ done:DEMO.gIdx, total:DEMO.golden.length } };
    }
    const idx = DEMO.queue.findIndex((q,i)=> !DEMO.done.has(i) && (!body.typ || q.typ===body.typ));
    if (idx < 0) return { ok:true, item:null, stats:demoStats(body.mode), queueSummary:demoSummary() };
    const it = demoItem(DEMO.queue[idx], idx, "qc-00");
    return { ok:true, item:it, reference:it.reference, stats:demoStats(body.mode), queueSummary:demoSummary() };
  }
  if (action === "ci_get" || action === "ci_save"){
    // Demo-Check-in: gleiche 04:00-Wanduhr-Grenze wie live (lokale Zeit ~ Berlin im Demo ausreichend)
    const now = new Date();
    const eff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < 4 ? 1 : 0));
    const heute = eff.getFullYear() + "-" + String(eff.getMonth()+1).padStart(2,"0") + "-" + String(eff.getDate()).padStart(2,"0");
    if (!DEMO.ci){
      DEMO.ci = {};
      const tag = (n) => new Date(Date.parse(heute+"T00:00:00Z") - n*86400000).toISOString().slice(0,10);
      [[1,"gruen"],[2,"gruen"],[3,"joker"],[4,"rot"],[5,"gruen"],[7,"gruen"],[8,"rot"],[9,"rot"],[10,"gruen"]]
        .forEach(([n,s]) => DEMO.ci[tag(n)] = { status:s, kernblock:s==="gruen", musik:n%2===0, sport:n%3===0, notiz:n===4?"DHL-Doppelschicht, nichts gegangen":"", gespeichert:new Date().toISOString() });
    }
    if (action === "ci_save"){
      DEMO.ci[body.datum] = { status:body.status, kernblock:body.kernblock===true, musik:body.musik===true,
        sport:body.sport===true, notiz:String(body.notiz||""), gespeichert:new Date().toISOString() };
    }
    return { ok:true, days:Object.assign({}, DEMO.ci), heute };
  }
  if (action === "submit"){
    if (body.mode === "screening"){
      const gt = (state.item && state.item._gt);
      state.scrTotal++; if (gt && gt === body.decision) state.scrCorrect++;
      DEMO.gIdx++;
      return { ok:true, stats:{ done:DEMO.gIdx, total:DEMO.golden.length } };
    }
    state.done++;
    if ((body.begruendung||"").trim()) state.described++;
    state.earn += CONFIG.RATE[body.contentTyp] || 0.025;
    if (body.mode === "spotcheck"){ state.agreeBase++; if (body.decision === body.vaDecision) state.agree++; }
    if (state.item && state.item._idx != null) DEMO.done.add(state.item._idx);
    return { ok:true, stats:demoStats(body.mode) };
  }
  return { ok:false, error:"unknown action" };
}
function demoStats(mode){
  const need = Math.ceil(state.done * CONFIG.QUOTA_PCT/100);
  const agreePct = mode==="spotcheck" && state.agreeBase ? Math.round(state.agree/state.agreeBase*100) : 92;
  return { done:state.done, agreementPct:agreePct, describedToday:state.described,
           neededToday:need, earningsToday:state.earn };
}

/* ---------- Render (XSS-sicher: nur createElement/textContent fuer dynamische Daten) ---------- */
function initials(s){ return (s||"?").replace(/[^a-zA-ZäöüÄÖÜ ]/g,"").split(/\s|-/).map(w=>w[0]).join("").slice(0,2).toUpperCase(); }
function clear(el){ while (el.firstChild) el.removeChild(el.firstChild); }

function renderTabs(summary, item){
  const bar = $("typ-tabs");
  if (!bar) return;
  clear(bar);
  if (!summary || state.mode === "screening"){ bar.hidden = true; return; }
  // D27: nur die Typen anzeigen, die das Backend fuer diese Rolle liefert (VA-Rollen ohne Skript/Plan/Konzept).
  // In der TYPES-Reihenfolge, aber gefiltert auf die tatsaechlich vorhandenen Summary-Keys.
  const entries = TYPES.filter(t => Object.prototype.hasOwnProperty.call(summary, t)).map(t => [t, summary[t]||0]);
  const total = entries.reduce((s,[,n])=>s+n,0);
  bar.hidden = false;
  const mk = (label, count, typVal) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tbtn" + ((state.typ||null)===typVal ? " active" : "");
    const lab = document.createElement("span"); lab.textContent = label;
    const cnt = document.createElement("span"); cnt.className = "tcount"; cnt.textContent = String(count);
    b.appendChild(lab); b.appendChild(cnt);
    b.onclick = () => { state.typ = typVal; loadNext(); };
    bar.appendChild(b);
  };
  mk("Alle", total, null);
  entries.forEach(([t,n]) => { if (n > 0 || state.typ === t) mk(t, n, t); });

  // Ueberspringen (Bugfix 2026-08-31): apiNext liefert per .find() IMMER nur das erste
  // in-review-Item des Reviewers (Code.gs "row = t.rows.find(... QC-Status==='in-review' ...)").
  // Ein Item, das der Reviewer gerade nicht entscheiden kann, verdeckt damit im Tab "Alle"
  // dauerhaft alle dahinterliegenden offenen Items. Der Sprung setzt den Typ-Filter auf den
  // naechsten Typ mit offenen Items und macht sie so erreichbar.
  const offen = entries.filter(([,n]) => n > 0).map(([t]) => t);
  if (offen.length > 1){
    const cur = (item && item.contentTyp) ? item.contentTyp : state.typ;
    const ziel = offen[(offen.indexOf(cur) + 1) % offen.length];   // nicht gefunden (-1) -> offen[0]
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tbtn tbtn-skip";
    b.title = "Dieses Item zurueckstellen und das naechste offene Item eines anderen Typs zeigen";
    b.textContent = "Überspringen → " + ziel;
    b.onclick = () => { state.typ = ziel; loadNext(); };
    bar.appendChild(b);
  }
}

function renderAsset(asset, contentTyp){
  const box = $("asset");
  clear(box);
  if (!asset){ const d=document.createElement("div"); d.className="asset-empty"; d.textContent="Kein Asset."; box.appendChild(d); return; }
  if (asset.kind === "text"){
    box.classList.add("asset-text");
    const pre = document.createElement("pre");
    pre.className = "skript-text";
    pre.textContent = asset.text || "";
    box.appendChild(pre);
  } else {
    box.classList.remove("asset-text");
    const img = document.createElement("img");
    img.alt = "Zu pruefendes " + (contentTyp||"Item");
    img.onerror = () => { clear(box); const d=document.createElement("div"); d.className="asset-empty";
      d.textContent = "Asset konnte nicht geladen werden — Link pruefen."; box.appendChild(d); };
    img.src = asset.url || "";
    box.appendChild(img);
  }
}

function renderItem(item, reference, stats, summary){
  state.item = item; state.decision = null; state.rating = 0;
  $("review-hint").textContent = "";
  $("just").value = ""; $("just").classList.remove("req");
  document.querySelectorAll(".dbtn").forEach(b=>b.className="dbtn");
  updateJustLabel(); renderStars(); renderTabs(summary, item);

  if (!item){
    if (state.mode === "screening") return showScreeningResult(stats);
    clear($("asset"));
    const d = document.createElement("div"); d.className = "asset-empty";
    d.textContent = state.typ ? ("Keine Items im Tab „"+state.typ+"“.") : "Keine Items in der Queue. ✓";
    $("asset").appendChild(d);
    $("item-id").textContent="–"; $("item-typ").textContent="–"; $("item-source").textContent="–";
    $("va-original").hidden = true; $("next-btn").disabled = true; clear($("ref-grid"));
    applyStats(stats);
    return;
  }
  $("next-btn").disabled = false;
  $("item-id").textContent = item.itemId;
  $("item-typ").textContent = item.contentTyp;
  $("item-source").textContent = item.sourceSop;
  renderAsset(item.asset, item.contentTyp);

  // Spot-Check: die VA-Entscheidung zeigen (textContent — kein innerHTML mit Sheet-Daten)
  const vo = $("va-original");
  if (state.mode === "spotcheck" && item.vaDecision){
    vo.hidden = false; clear(vo);
    vo.appendChild(document.createTextNode("VA-Entscheidung: "));
    const strong = document.createElement("strong"); strong.textContent = String(item.vaDecision);
    vo.appendChild(strong);
    vo.appendChild(document.createTextNode(" — stimmst du zu? (bei Abweichung Begründung Pflicht)"));
  } else vo.hidden = true;

  // Referenz-Galerie (nicht im Screening)
  const grid = $("ref-grid");
  clear(grid);
  $("ref-name").textContent = item.creatorName ? "Creator: "+item.creatorName : "–";
  $("ref-avatar").textContent = initials(item.creatorName);
  if (state.mode !== "screening" && reference && reference.length){
    reference.forEach(r => {
      const th = document.createElement("div"); th.className = "thumb";
      const img = document.createElement("img");
      img.alt = "Approved " + String(r.label||""); img.src = String(r.url||"");
      img.onerror = () => { th.remove(); };
      const ok = document.createElement("span"); ok.className = "ok"; ok.textContent = "✓";
      th.appendChild(img); th.appendChild(ok); grid.appendChild(th);
    });
  }
  applyStats(stats);
}

function renderStars(){
  const wrap = $("rating-stars"); clear(wrap);
  for (let i=1;i<=5;i++){
    const s=document.createElement("span");
    s.className="star"+(i<=state.rating?" on":""); s.textContent="★";
    s.setAttribute("role","radio"); s.setAttribute("aria-checked", i===state.rating);
    s.tabIndex = 0;
    s.onclick=()=>{ state.rating=i; renderStars(); };
    s.onkeydown=(e)=>{ if(e.key===" "||e.key==="Enter"){ e.preventDefault(); state.rating=i; renderStars(); } };
    wrap.appendChild(s);
  }
}
function applyStats(st){
  if (!st) return;
  if (state.mode === "screening"){
    $("st-done").textContent = (st.done!=null? st.done : state.scrTotal) + (st.total? "/"+st.total : "");
    $("st-agree").textContent = "Test läuft";
    $("st-quota").textContent = "—"; $("st-earn").textContent = "—";
    return;
  }
  $("st-done").textContent = st.done;
  $("st-agree").textContent = (st.agreementPct!=null?st.agreementPct+"%":"–");
  $("st-quota").textContent = st.describedToday + "/" + st.neededToday;
  $("st-earn").textContent = (st.earningsToday||0).toFixed(2).replace(".",",") + " €";
  const pct = st.neededToday ? Math.min(100, Math.round(st.describedToday/st.neededToday*100)) : 100;
  const bar = $("quota-bar");
  bar.style.width = pct+"%";
  bar.classList.toggle("under", st.describedToday < st.neededToday);
  $("quota-text").textContent = st.describedToday + " / " + st.neededToday + " nötig (" + CONFIG.QUOTA_PCT + "%)";
}

/* ---------- Interaktion ---------- */
function selectDecision(d, btn){
  state.decision = d;
  document.querySelectorAll(".dbtn").forEach(b=>b.className="dbtn");
  if (btn) btn.classList.add("sel-"+d);
  else { const b=document.querySelector('.dbtn[data-d="'+d+'"]'); if (b) b.classList.add("sel-"+d); }
  updateJustLabel(); $("review-hint").textContent=""; $("just").classList.remove("req");
}
function updateJustLabel(){
  const lbl = $("just-label");
  const mustReject = (state.decision==="reject");
  const mustDisagree = (state.mode==="spotcheck" && state.item && state.decision && state.decision!==state.item.vaDecision);
  if (mustReject || mustDisagree)
    lbl.innerHTML = 'Begründung <span class="req">* Pflicht</span>';
  else
    lbl.innerHTML = 'Begründung <span class="opt">(optional — zählt zur '+CONFIG.QUOTA_PCT+'%-Quote)</span>';
}

async function onNext(){
  if (state.busy) return;
  if (!state.item){ return; }
  if (!state.decision){ $("review-hint").textContent = "Bitte zuerst Approve oder Reject wählen."; return; }
  const just = $("just").value.trim();
  const needReject = (state.decision==="reject");
  const needDisagree = (state.mode==="spotcheck" && state.item && state.decision!==state.item.vaDecision);
  let needQuota = false;
  // 2026-09-01: Begruendungs-Quote gilt nur fuer VA-Rollen. Serverseitig war das mit v12 schon
  // korrigiert, die Client-Pruefung blockte aber vorher und kannte die Rolle nicht.
  if (state.mode==="review" && state.role !== "admin"){
    const describedAfter = state.described + (just?1:0);
    needQuota = state.done >= 1 && (describedAfter/(state.done+1)) < (CONFIG.QUOTA_PCT/100);
  }
  // 2026-09-03: VA-Rolle braucht beim Approve ein Rating (sop-09-05 V9); Admin nicht.
  if (state.decision==="approve" && state.role !== "admin" && !(state.rating >= 1)){
    $("review-hint").textContent = "Bitte ein Rating (1-5 Sterne) setzen."; return;
  }
  if ((needReject || needDisagree || needQuota) && !just){
    $("review-hint").textContent = (needReject || needDisagree)
      ? "Begründung ist Pflicht (Reject bzw. Abweichung)."
      : "Begründungs-Quote: mind. "+CONFIG.QUOTA_PCT+"% — bitte dieses Item kurz begründen.";
    $("just").classList.add("req"); $("just").focus(); return;
  }
  state.busy = true; $("next-btn").disabled = true;
  try {
    const r = await api("submit", { token:state.token, test:state.testRef, mode:state.mode,
      itemId:state.item.itemId, typ:state.typ||"",
      decision:state.decision, rating:state.rating, begruendung:just,
      contentTyp:state.item.contentTyp, vaDecision:state.item.vaDecision });
    if (!r || !r.ok){
      $("review-hint").textContent = (r && r.error) || "Fehler beim Speichern.";
      if (r && r.quota){ $("just").classList.add("req"); $("just").focus(); }
      state.busy=false; $("next-btn").disabled=false; return;
    }
    if (state.mode==="review" && !CONFIG.DEMO_MODE && r.stats){ state.done=r.stats.done; state.described=r.stats.describedToday; }
    if (r.stats && r.stats.finished) state.scrServer = r.stats;
    state.busy = false;
    await loadNext();
  } catch(err){
    $("review-hint").textContent = "Netzwerk-/Serverfehler: " + (err && err.message ? err.message : err);
    state.busy=false; $("next-btn").disabled=false;
  }
}

async function loadNext(){
  try {
    const r = await api("next", { token:state.token, test:state.testRef, mode:state.mode, typ:state.typ||"" });
    if (!r || !r.ok){ $("review-hint").textContent = (r && r.error)||"Fehler beim Laden."; return; }
    if (state.mode==="review" && !CONFIG.DEMO_MODE && r.stats){ state.done=r.stats.done||0; state.described=r.stats.describedToday||0; }
    renderItem(r.item, r.reference, r.stats, r.queueSummary);
  } catch(err){
    $("review-hint").textContent = "Netzwerk-/Serverfehler: " + (err && err.message ? err.message : err);
    $("next-btn").disabled = false;
  }
}

function showScreeningResult(stats){
  document.querySelector(".workspace").hidden = true;
  document.querySelector(".statbar").hidden = true;
  const tb = $("typ-tabs"); if (tb) tb.hidden = true;
  const server = state.scrServer || stats || {};
  const pct = (server.scorePct!=null) ? server.scorePct
            : (state.scrTotal ? Math.round(state.scrCorrect/state.scrTotal*100) : 0);
  const pass = pct >= 85;
  const box = $("screening-done"); box.hidden=false;
  clear(box);
  const h = document.createElement("h2"); h.textContent = "Test abgeschlossen"; box.appendChild(h);
  const p1 = document.createElement("p");
  p1.appendChild(document.createTextNode("Übereinstimmung mit der Ground-Truth: "));
  const strong = document.createElement("strong"); strong.textContent = pct + "%"; p1.appendChild(strong);
  box.appendChild(p1);
  const p2 = document.createElement("p"); p2.style.color = "var(--text-2)";
  p2.textContent = pass ? "Über der Schwelle (85%) — im Live-Betrieb folgt das Angebot per Mail."
                        : "Unter der Schwelle (85%).";
  box.appendChild(p2);
}

/* ---------- Modus + Login ---------- */
function modesForRole(role){
  // Entscheidungen + Cockpit + Check-in sind admin-only (Sandro) — VAs sehen nur ihre Review-Queue.
  // Reihenfolge = Sandro 2026-07-23: Cockpit ist Startansicht, dann Entscheidungen, Review, Spot-Check.
  // Claude Live (2026-12-21) direkt hinter dem Cockpit: Ergebnisse + laufende Aufgaben der Claude-Chats.
  if (role==="admin") return [["cockpit","Cockpit"],["live","Claude Live"],["dz","Entscheidungen"],["checkin","Check-in"],["tablet","Tablet"],["tablet2","Tablet neu"],["review","Review"],["spotcheck","Spot-Check"]];
  return [["review","Review"]];
}
function startApp(){
  $("login-view").hidden = true; $("app-view").hidden = false;
  $("user-name").textContent = state.name + (state.vaId?(" · "+state.vaId):"");
  $("user-avatar").textContent = initials(state.name);
  const sel = $("mode-select"); clear(sel);
  modesForRole(state.role).forEach(([v,l])=>{ const o=document.createElement("option"); o.value=v; o.textContent=l; sel.appendChild(o); });
  sel.onchange = ()=>{ state.mode=sel.value; state.typ=null; dzSwitchMode(); };
  // Direktlink auf eine Ansicht: #checkin (Kalender-Reminder) o. #dz/#cockpit — nur rollenerlaubte Modi.
  let wunsch = (location.hash||"").replace(/^#/,"");
  // Startbildschirm-Link #tablet oeffnet die zuletzt gewaehlte Tablet-Variante (Umschalter in ci.js/t2.js, seit 24.10.2026)
  if (wunsch === "tablet"){ try { if (localStorage.getItem("qc_tb_variante") === "neu") wunsch = "tablet2"; } catch(e){} }
  if (wunsch && modesForRole(state.role).some(([v])=>v===wunsch)) sel.value = wunsch;
  state.mode = sel.value || "review";
  dzSwitchMode();   // routet: review/spotcheck -> QC-Workspace, dz/cockpit/checkin -> eigene Views
}

/* ---------- Sitzung merken (localStorage) ----------
   Grund: der taegliche Check-in (~00:30 vom Handy, Kalender-Link) darf kein Passwort pro Tag
   kosten. Der Token selbst ist serverseitig begrenzt (admin 30 T, VA 12 h) und revokebar
   (bumpTokenVersion / "alle Sitzungen beenden"). Logout loescht die gemerkte Sitzung. */
const SESSION_KEY = "qc_session_v1";
function saveSession(){
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token:state.token, role:state.role, name:state.name, vaId:state.vaId })); }
  catch(e){ /* Speichern optional (Private-Mode etc.) */ }
}
function clearSession(){ try { localStorage.removeItem(SESSION_KEY); } catch(e){} }
function restoreSession(){
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (s && s.token && s.role){ Object.assign(state, { token:s.token, role:s.role, name:s.name||"", vaId:s.vaId||"" }); return true; }
  } catch(e){}
  return false;
}
// Abgelaufene/revokte Sitzung: gemerkte Daten verwerfen und sauber zum Login zurueck.
function sessionExpired(){ clearSession(); location.reload(); }

/* ---------- Passwortwechsel ---------- */
function openPwDialog(){
  $("pw-hint").textContent = "";
  $("pw-form").reset();
  $("pw-user").textContent = state.name || "";
  $("pw-all-wrap").hidden = state.role !== "admin";
  $("pw-overlay").hidden = false;
  $("pw-alt").focus();
}
async function doChangePw(e){
  e.preventDefault();
  const alt = $("pw-alt").value, neu = $("pw-neu").value, neu2 = $("pw-neu2").value;
  const hint = $("pw-hint");
  if (neu !== neu2){ hint.textContent = "Die beiden neuen Passwörter stimmen nicht überein."; return; }
  if (neu.length < 12){ hint.textContent = "Neues Passwort: mindestens 12 Zeichen."; return; }
  $("pw-save").disabled = true; hint.textContent = "Speichere …";
  try {
    const r = await api("change_password", { token:state.token, alt, neu,
                                             alleAbmelden: $("pw-all").checked === true });
    if (!r || !r.ok){ hint.textContent = (r && r.error) || "Änderung fehlgeschlagen."; return; }
    if (r.token){ state.token = r.token; saveSession(); }   // sonst sperrt "alle abmelden" die eigene Sitzung aus
    $("pw-form").reset();                        // Klartext nicht im Formular stehen lassen
    $("pw-overlay").hidden = true;
    alert("Passwort geändert." + (r.abgemeldet ? " Alle anderen Sitzungen sind beendet." : ""));
  } catch(err){
    // Google-Weiterleitung ausgefallen (s. api()). Der Wechsel kann trotzdem geschrieben worden sein —
    // deshalb hier nicht "fehlgeschlagen" behaupten, sondern den einen Test nennen, der es klaert.
    hint.textContent = "Verbindung zu Google gestört (" + (err && err.message ? err.message : err)
      + "). Bitte abmelden und mit dem NEUEN Passwort anmelden — der Wechsel kann trotzdem geklappt haben.";
  } finally { $("pw-save").disabled = false; }
}

async function doLogin(e){
  e.preventDefault();
  $("login-hint").textContent="";
  try {
    const r = await api("login", { username:$("login-user").value, password:$("login-pass").value });
    if (!r || !r.ok){ $("login-hint").textContent = (r && r.error) || "Login fehlgeschlagen."; return; }
    Object.assign(state, { token:r.token, role:r.role, name:r.name, vaId:r.vaId });
    saveSession();
    startApp();
  } catch(err){
    $("login-hint").textContent = "Fehler beim Login: " + (err && err.message ? err.message : err);
  }
}

/* ---------- Tastatur (A/R, 1-5 Sterne, Enter = weiter) ---------- */
function onKey(e){
  if ($("app-view").hidden) return;
  if (["dz","cockpit","checkin","tablet","tablet2","live"].indexOf(state.mode) >= 0) return;   // A/R/Enter nur im QC-Workspace
  const tag = (e.target && e.target.tagName || "").toLowerCase();
  if (tag === "textarea" || tag === "input" || tag === "select") return;
  const k = e.key.toLowerCase();
  if (k === "a"){ selectDecision("approve", null); }
  else if (k === "r"){ selectDecision("reject", null); }
  else if (k >= "1" && k <= "5"){ state.rating = Number(k); renderStars(); }
  else if (k === "enter"){ e.preventDefault(); onNext(); }
}

/* ---------- Bootstrap ---------- */
function boot(){
  if (CONFIG.DEMO_MODE) $("demo-note").hidden = false;
  $("login-form").addEventListener("submit", doLogin);
  $("logout-btn").addEventListener("click", ()=>{ clearSession(); location.reload(); });
  $("pw-btn").addEventListener("click", openPwDialog);
  $("pw-form").addEventListener("submit", doChangePw);
  $("pw-cancel").addEventListener("click", ()=>{ $("pw-form").reset(); $("pw-overlay").hidden = true; });
  $("next-btn").addEventListener("click", onNext);
  document.querySelectorAll(".dbtn").forEach(b=> b.addEventListener("click", ()=>selectDecision(b.dataset.d, b)));
  document.addEventListener("keydown", onKey);

  // Screening-Direkteinstieg (Bewerber, kein Login): ?mode=screening&test=<Test-Ref aus sheet-63>
  const params = new URLSearchParams(location.search);
  if (params.get("mode")==="screening"){
    Object.assign(state, { token:"", testRef: params.get("test")||"demo",
      role:"applicant", name:"Bewerber", vaId:"", mode:"screening" });
    $("login-view").hidden=true; $("app-view").hidden=false;
    $("mode-select").hidden=true; $("user-name").textContent="Eignungstest";
    $("user-avatar").textContent="?"; loadNext();
    return;
  }

  // Gemerkte Sitzung (z. B. Kalender-Link ~00:30 auf #checkin, Tablet-Link #tablet): direkt rein, ohne
  // Passwort. Ist der Token abgelaufen, faengt der Sitzungs-Waechter in api() das ab -> Login.
  // WICHTIG: erst nach dem Laden ALLER Scripts starten. boot() laeuft synchron am Ende von app.js —
  // dz.js (dzSwitchMode), os.js und ci.js sind da noch nicht geladen. Ein sofortiger startApp() brach
  // in dzSwitchMode mit ReferenceError ab, die Ansichten wurden nie umgeschaltet und es blieb der
  // HTML-Standardzustand stehen (Review-Workspace, leeres Menue) — Sandros Bug-Meldung 13.09.2026,
  // dieselbe Erscheinung hatte er zuvor am PC. Beim Login per Formular ist laengst alles geladen.
  if (!CONFIG.DEMO_MODE && restoreSession()){
    const starten = () => { if (typeof dzSwitchMode === "function") startApp(); else clearSession(); };
    if (document.readyState === "complete") starten();
    else window.addEventListener("load", starten, { once:true });
  }
}
boot();
