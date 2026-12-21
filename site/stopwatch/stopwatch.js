/* Puzzullu — /stopwatch/: a big stopwatch for the phone, with one large Start / Pauze / Verder button.
   It does not count ticks: it keeps the moment it started (localStorage pz-stopwatch), so the time stays right when
   the screen goes off, the page is closed or the phone restarts. While it runs the screen is kept on (Wake Lock).
   Klaar, then "Log je tijd" opens /loggen/ with the time (and day, name or box) filled in.
   Two kinds: advent (a day of the calendar: ?soort=advent, default 1–24 December) and puzzel (?soort=puzzel, or
   ?doos=<exemplaar id>&wie=Naam,Naam from the generator). "Tijd om te verslaan" shows times to beat while it runs. */
(function () {
  "use strict";

  const { esc, tijd, data } = window.PZ;
  const A = window.PZA, R = window.PZR;
  const $ = (id) => document.getElementById(id);
  const KEY = "pz-stopwatch";          // {ms, start, klaar, ctx}
  const IK_KEY = "pz-stopwatch-ik";    // who does the advent day on this device (default: the kraslot's name)
  const HOUD = 900;                    // ms to hold Opnieuw
  const AFTEL_KEY = "pz-stopwatch-aftellen"; // "1": Start first counts down 3, 2, 1, GO! (a setting of this device)

  const opslag = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private window */ } },
  };

  // ---------------------------------------------------------------- state

  const nieuw = () => ({ ms: 0, start: null, klaar: false });
  let st = nieuw();
  try { st = { ...nieuw(), ...JSON.parse(opslag.get(KEY) || "{}") }; } catch (e) { /* keep new */ }
  const bewaar = () => opslag.set(KEY, JSON.stringify(st));
  const verstreken = () => st.ms + (st.start ? Math.max(0, Date.now() - st.start) : 0);
  let aftel = null;   // the countdown before the start: {timers, piepjes}; not kept, a reload during it is back at zero
  let goTot = 0;      // until when "GO!" is shown over the running time
  const stand = () => (aftel ? "aftel" : st.klaar ? "klaar" : st.start ? "loopt" : st.ms > 0 ? "pauze" : "nul");

  // what is being timed: from the link, else what was timed last, else advent in December and a puzzle otherwise
  const q = new URLSearchParams(location.search);
  if (q.has("soort") || q.has("doos")) {
    st.ctx = { soort: q.get("doos") ? "puzzel" : q.get("soort") === "advent" ? "advent" : "puzzel",
      doos: q.get("doos") || null, wie: (q.get("wie") || "").split(",").map((x) => x.trim()).filter(Boolean) };
    // the calendar's year (the advent page and Loggen send the year shown there); like a chosen day, for today only
    if (Number(q.get("jaar"))) Object.assign(st.ctx, { jaar: Number(q.get("jaar")), jaarOp: A.vandaagIso() });
    bewaar();
    history.replaceState(null, "", location.pathname);
  }
  if (!st.ctx) st.ctx = { soort: A.vandaagDag() ? "advent" : "puzzel", doos: null, wie: [] };
  const ctx = () => st.ctx;

  // ---------------------------------------------------------------- the clock

  // 4:12 under an hour, 1:04:12 from an hour; the tenth small after it. Always rounded down (2:33,9 is 2:33).
  // Every character in a cell of its own fixed width, so the digits never shift when they change
  const cellen = (t) => [...t].map((c) => `<span class="${/\d/.test(c) ? "c" : "p"}">${c}</span>`).join("");
  function toonTijd(ms) {
    const sec = Math.floor(ms / 1000), tiende = Math.floor(ms / 100) % 10;
    const t = sec < 3600 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : tijd(sec);
    $("sw-tijd").classList.toggle("lang", t.length > 5);
    return `${cellen(t)}<small>${cellen(`,${tiende}`)}</small>`;
  }
  const kort = (sec) => (sec < 3600 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : tijd(sec));

  let vorigeSec = -1;
  function tik() {
    if (aftel) return; // the countdown draws its own numbers
    const ms = verstreken();
    if (Date.now() < goTot) $("sw-tijd").innerHTML = '<span class="sw-aftel-getal go">GO!</span>';
    else $("sw-tijd").innerHTML = toonTijd(ms);
    const sec = Math.floor(ms / 1000);
    if (sec !== vorigeSec) {
      vorigeSec = sec;
      document.title = st.start ? `${kort(sec)} · Stopwatch` : "Stopwatch · Puzzullu";
      tekenDoelen(sec);
    }
    if (st.start) requestAnimationFrame(tik);
  }

  const STATUS = { nul: "Druk op Start als je begint", aftel: "Op je plaatsen…", loopt: "Loopt…", pauze: "Gepauzeerd", klaar: "Klaar! 🎉" };
  const HOOFD = { nul: "Start", aftel: "Stop", loopt: "Pauze", pauze: "Klaar ✓" };

  function teken() {
    const s = stand();
    $("sw").dataset.stand = s;
    $("sw-status").textContent = STATUS[s];
    $("sw-hoofd").textContent = HOOFD[s] || "";
    $("sw-hoofd").hidden = s === "klaar";
    $("sw-rij").hidden = s !== "pauze";
    $("sw-log").hidden = s !== "klaar";
    $("sw-uitleg").hidden = s !== "pauze" && s !== "klaar";
    $("sw-aftel-keuze").hidden = s !== "nul";
    if (s === "klaar") tekenLog();
    vorigeSec = -1;
    tik();
    wakker();
  }

  const tril = () => { if (navigator.vibrate) navigator.vibrate(35); };

  let gepauzeerd = 0; // when Pauze was pressed: the big button is Klaar from then on, but not for a quick second tap
  function hoofd() {
    if (st.klaar) return;
    if (stand() === "pauze") return klaar();
    if (aftel) return stopAftel();
    if (!st.start && st.ms === 0 && opslag.get(AFTEL_KEY) === "1") return startAftel();
    if (st.start) { st.ms = verstreken(); st.start = null; gepauzeerd = Date.now(); }
    else st.start = Date.now();
    tril();
    bewaar();
    teken();
  }
  // act on the touch itself (no waiting for the finger to lift); a keyboard press comes as a click without a pointer
  // Klaar (the big button while paused) waits for the finger to lift, like any button
  $("sw-hoofd").addEventListener("pointerdown", (ev) => { if (ev.button === 0 && stand() !== "pauze") { ev.preventDefault(); hoofd(); } });
  $("sw-hoofd").addEventListener("click", (ev) => { if (ev.detail === 0 || stand() === "pauze") hoofd(); });

  // ---------------------------------------------------------------- the countdown: 3, 2, 1, GO!
  // Three short low beeps, then a long high one on GO; the time starts at GO. The sound is made in the browser
  // (Web Audio), started from the tap itself, which phones require. An iPhone on silent plays no sound.

  let audio = null;
  function geluid() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audio) audio = new AC();
      if (audio.state === "suspended") audio.resume();
      return audio;
    } catch (e) { return null; }
  }
  function piep(a, wanneer, toon, duur) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = "triangle";
    o.frequency.value = toon;
    g.gain.setValueAtTime(0.0001, wanneer);
    g.gain.exponentialRampToValueAtTime(0.6, wanneer + 0.01);
    g.gain.setValueAtTime(0.6, wanneer + duur - 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, wanneer + duur);
    o.connect(g);
    g.connect(a.destination);
    o.start(wanneer);
    o.stop(wanneer + duur + 0.02);
    return o;
  }

  function startAftel() {
    const a = geluid();
    const piepjes = [];
    if (a) {
      const t = a.currentTime + 0.05;
      for (let i = 0; i < 3; i++) piepjes.push(piep(a, t + i, 520, 0.15));   // 3, 2, 1: short and low
      piepjes.push(piep(a, t + 3, 1040, 0.6));                              // GO: long and an octave higher
    }
    const toon = (n) => {
      $("sw-tijd").innerHTML = `<span class="sw-aftel-getal">${n}</span>`;
      if (navigator.vibrate) navigator.vibrate(40);
    };
    aftel = { piepjes, timers: [] };
    teken();
    toon(3);
    aftel.timers.push(setTimeout(() => toon(2), 1000), setTimeout(() => toon(1), 2000), setTimeout(() => {
      aftel = null;
      st.start = Date.now();
      goTot = st.start + 700;
      if (navigator.vibrate) navigator.vibrate(150);
      bewaar();
      teken();
    }, 3000));
  }
  function stopAftel() {
    for (const t of aftel.timers) clearTimeout(t);
    for (const o of aftel.piepjes) { try { o.stop(); } catch (e) { /* already done */ } }
    aftel = null;
    teken();
  }

  $("sw-aftellen").checked = opslag.get(AFTEL_KEY) === "1";
  $("sw-aftellen").addEventListener("change", () => opslag.set(AFTEL_KEY, $("sw-aftellen").checked ? "1" : null));

  function klaar() {
    if (st.start || verstreken() < 1000 || Date.now() - gepauzeerd < 600) return;
    st.klaar = true;
    tril();
    bewaar();
    teken();
  }
  // Verder (paused) and Toch verder (after Klaar): the time runs on
  const verder = () => {
    st.klaar = false;
    st.start = Date.now();
    tril();
    bewaar();
    teken();
  };
  $("sw-door").addEventListener("click", verder);
  $("sw-verder").addEventListener("click", verder);

  // Opnieuw: hold it down (a ring fills up), so one wrong tap never loses a time
  for (const knop of [$("sw-opnieuw"), $("sw-opnieuw2")]) {
    let timer = null;
    const los = () => { clearTimeout(timer); timer = null; knop.classList.remove("houd"); };
    knop.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      knop.classList.add("houd");
      timer = setTimeout(() => { los(); opnieuw(); }, HOUD);
    });
    for (const t of ["pointerup", "pointerleave", "pointercancel"]) knop.addEventListener(t, los);
    knop.addEventListener("contextmenu", (ev) => ev.preventDefault());
    knop.addEventListener("click", (ev) => { if (ev.detail === 0 && confirm("De stopwatch op nul zetten?")) opnieuw(); });
  }
  function opnieuw() {
    st = { ...nieuw(), ctx: st.ctx };
    if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
    bewaar();
    teken();
  }

  // another tab or window changed it
  window.addEventListener("storage", (ev) => {
    if (ev.key !== KEY) return;
    try { st = { ...nieuw(), ...JSON.parse(ev.newValue || "{}") }; } catch (e) { st = nieuw(); }
    if (!st.ctx) st.ctx = { soort: "puzzel", doos: null, wie: [] };
    teken();
  });

  // ---------------------------------------------------------------- keep the screen on while it runs

  let lock = null;
  async function wakker() {
    const nodig = (!!st.start || !!aftel) && document.visibilityState === "visible";
    if (nodig && !lock) {
      if (!("wakeLock" in navigator)) { $("sw-scherm").hidden = false; return; }
      try {
        lock = await navigator.wakeLock.request("screen");
        lock.addEventListener("release", () => { lock = null; });
        $("sw-scherm").hidden = true;
      } catch (e) { $("sw-scherm").hidden = false; }
    } else if (!nodig && lock) {
      const l = lock; lock = null;
      l.release().catch(() => {});
    }
    if (!st.start) $("sw-scherm").hidden = true;
  }
  // the lock ends when the page is hidden; ask again when it comes back (and redraw: time went on meanwhile)
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") teken(); else wakker(); });

  // ---------------------------------------------------------------- tijd om te verslaan

  let D = null, PD = null;
  let doelen = [];   // [{naam, sec}]
  let adv = null;    // advent: {J, dag, ik}
  const GROEP = { 1: "solo", 2: "duo", 3: "met z'n drieën", 4: "team" };

  const ik = () => opslag.get(IK_KEY) || opslag.get("pz-advent-ik") || "";

  function bereken() {
    doelen = [];
    adv = null;
    $("sw-wie").hidden = true;
    if (ctx().soort !== "advent") $("sw-dagen").hidden = true;
    if (!D) return;
    const c = ctx();
    if (c.soort === "advent") return berekenAdvent();
    if (!c.doos || !PD) { $("sw-wat").textContent = "Stopwatch"; return; }
    const e = PD.ex[c.doos], a = e && PD.afb[e.afbeelding];
    if (!e || !a) { $("sw-wat").textContent = "Stopwatch"; return; }
    const wie = c.wie || [];
    $("sw-wat").innerHTML = `<b>${esc(R.naam(a))}</b> · ${e.stukjes || "?"} stukjes${wie.length ? ` · ${esc(wie.join(", "))}` : ""}`;
    const versie = PD.getimed.filter((l) => l.versie === `${e.afbeelding}|${e.stukjes}`);
    const snelst = (ls) => ls.reduce((b, l) => (!b || l.sec < b.sec ? l : b), null);
    if (wie.length) {
      const team = [...wie].sort((x, y) => x.localeCompare(y, "nl")).join("|");
      const eigen = snelst(versie.filter((l) => l.team === team));
      if (eigen) doelen.push({ naam: wie.length === 1 ? `${wie[0]} op deze puzzel` : "Jullie op deze puzzel", sec: eigen.sec });
      const v = R.voorspel(PD, e.afbeelding, e.stukjes, wie);
      if (v && !v.geen) doelen.push({ naam: "🔮 Voorspelling", sec: v.sec });
      const zelfde = snelst(versie.filter((l) => l.makers.length === wie.length && l.team !== team));
      if (zelfde) doelen.push({ naam: `Record ${GROEP[wie.length] || `met ${wie.length}`} (${zelfde.makers.join(", ")})`, sec: zelfde.sec });
    }
    const rec = snelst(versie);
    if (rec && !doelen.some((d) => d.sec === rec.sec)) doelen.push({ naam: `Snelste ooit (${rec.makers.join(", ")})`, sec: rec.sec });
    doelen.sort((x, y) => x.sec - y.sec); // the fastest first: those go by first while it runs
  }

  function berekenAdvent() {
    const K = A.jaren(D), ditJaar = new Date().getFullYear(), c = ctx();
    const gekozen = c.jaar && c.jaarOp === A.vandaagIso() ? c.jaar : 0;
    const J = K.lijst.find((x) => x.jaar === gekozen) || K.lijst.find((x) => x.jaar === ditJaar) || K.lijst[0] || null;
    if (!J) { $("sw-wat").textContent = "Adventskalender"; return; }
    // who: the names with a day time this year, plus this device's own name
    const namen = [...new Set(J.rijen.map((r) => r.maker).concat(J.dozen.flatMap((e) => e.eigenaren)).concat(ik() ? [ik()] : []))]
      .sort((x, y) => x.localeCompare(y, "nl"));
    const naam = namen.find((n) => n.toLowerCase() === ik().toLowerCase()) || "";
    $("sw-wie").innerHTML = namen.map((n) => `<button type="button" class="chip" data-v="${esc(n)}" aria-pressed="${n === naam}">${esc(n)}</button>`).join("");
    $("sw-wie").hidden = !namen.length;
    $("sw-wie").classList.toggle("kies", !naam); // nobody chosen yet: the names stay in view, also while it runs
    // the day: today, or when that is done already the first day not done (as Loggen > Advent does)
    // the days this person did in their newest run; with all 24 the next day starts a new run (as Loggen does)
    let klaar = new Set(J.rijen.filter((r) => r.maker === naam).map((r) => r.dag));
    if (klaar.size >= A.DAGEN) klaar = new Set();
    const vandaag = J.jaar === ditJaar ? A.vandaagDag() : 0; // a calendar of another year: the first day not done
    const auto = vandaag && !klaar.has(vandaag) ? vandaag
      : Array.from({ length: A.DAGEN }, (_, i) => i + 1).find((d) => !klaar.has(d)) || A.DAGEN;
    // a day chosen by hand counts for today only, and only while this person has not done it
    const dag = c.dag && c.dagOp === A.vandaagIso() && c.dagJaar === J.jaar && !klaar.has(c.dag) ? c.dag : auto;
    adv = { J, dag, ik: naam };
    $("sw-wat").innerHTML = `<button type="button" class="sw-dag-knop" id="sw-dag-knop" aria-expanded="${!$("sw-dagen").hidden}" aria-controls="sw-dagen">`
      + `<b>Advent ${J.jaar} · ${dag} december</b> <span class="pijl" aria-hidden="true">▾</span></button>`
      + (naam ? ` · ${esc(naam)}` : ' · <span class="muted">wie legt?</span>');
    $("sw-jaren").innerHTML = K.lijst.length > 1
      ? K.lijst.map((x) => `<button type="button" class="chip" data-jaar="${x.jaar}" aria-pressed="${x.jaar === J.jaar}">${x.jaar}</button>`).join("") : "";
    $("sw-vakjes").innerHTML = Array.from({ length: A.DAGEN }, (_, i) => i + 1).map((d) =>
      `<button type="button" class="adv-vakje${klaar.has(d) ? " klaar" : ""}" data-dag="${d}" aria-pressed="${d === dag}"`
      + ` title="${d} december${klaar.has(d) ? ", al gelogd" : ""}"${klaar.has(d) ? " disabled" : ""}>${d}</button>`).join("");
    const stand = A.jaarStand(J), m = naam && stand.mensen.find((x) => x.naam === naam);
    if (m && m.gem != null) doelen.push({ naam: "Jouw gemiddelde", sec: Math.round(m.gem) });
    const vandaagRijen = J.rijen.filter((r) => r.dag === dag && r.sec != null && r.maker !== naam).sort((x, y) => x.sec - y.sec);
    if (vandaagRijen.length) doelen.push({ naam: `Snelste op ${dag} dec (${vandaagRijen[0].maker})`, sec: vandaagRijen[0].sec });
    if (m) {
      const best = [...m.dagen.values()].filter((r) => r.sec != null).sort((x, y) => x.sec - y.sec)[0];
      if (best && m.n > 1) doelen.push({ naam: "Jouw snelste dag", sec: best.sec });
    }
    doelen.sort((x, y) => x.sec - y.sec);
  }

  // the day: tap "Advent 14 december" for the 24 little doors, the ones done already ticked off
  const herteken = () => { bereken(); vorigeSec = -1; tik(); if (st.klaar) tekenLog(); };
  $("sw-wat").addEventListener("click", (ev) => {
    if (!ev.target.closest("#sw-dag-knop")) return;
    $("sw-dagen").hidden = !$("sw-dagen").hidden;
    $("sw-dag-knop").setAttribute("aria-expanded", String(!$("sw-dagen").hidden));
  });
  $("sw-dagen").addEventListener("click", (ev) => {
    const j = ev.target.closest(".chip[data-jaar]");
    if (j) { // another calendar: its first day not done (or today in this year's), the doors stay open
      st.ctx = { ...ctx(), jaar: +j.dataset.jaar, jaarOp: A.vandaagIso(), dag: null };
      bewaar();
      return herteken();
    }
    const b = ev.target.closest(".adv-vakje");
    if (!b || b.disabled) return;
    st.ctx = { ...ctx(), dag: +b.dataset.dag, dagOp: A.vandaagIso(), dagJaar: adv && adv.J.jaar };
    bewaar();
    $("sw-dagen").hidden = true;
    herteken();
  });

  $("sw-wie").addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip");
    if (!b) return;
    opslag.set(IK_KEY, b.dataset.v);
    bereken();
    vorigeSec = -1;
    tik();
    if (st.klaar) tekenLog();
  });

  // each time to beat: how much is left ("nog 1:05"), or by how much it is past ("+0:12"), or ✓ beaten when Klaar
  function tekenDoelen(sec) {
    const ul = $("sw-doelen");
    ul.hidden = !doelen.length;
    if (!doelen.length) return;
    ul.innerHTML = `<li class="sw-doelen-kop">Tijd om te verslaan</li>` + doelen.map((d) => {
      const over = d.sec - sec;
      const nog = st.klaar
        ? (sec < d.sec ? `<b class="gehaald">✓ ${kort(d.sec - sec)} sneller</b>` : sec === d.sec ? "precies gelijk" : `${kort(sec - d.sec)} langzamer`)
        : stand() === "nul" ? ""
        : over > 0 ? `nog ${kort(over)}` : over === 0 ? "nu!" : `+${kort(-over)}`;
      return `<li class="${!st.klaar && over < 0 ? "voorbij" : ""}"><span>${esc(d.naam)}</span> <b class="t">${kort(d.sec)}</b> <span class="nog">${nog}</span></li>`;
    }).join("");
  }

  // ---------------------------------------------------------------- after Klaar: log it

  function tekenLog() {
    const sec = Math.floor(verstreken() / 1000), c = ctx();
    const advLink = () => {
      const p = new URLSearchParams({ tab: "advent", tijd: sec, sw: 1 });
      if (adv && adv.ik) p.set("naam", adv.ik);
      if (adv) { p.set("dag", adv.dag); p.set("jaar", adv.J.jaar); }
      return `/loggen/?${p}`;
    };
    const puzLink = () => {
      const p = new URLSearchParams({ tijd: sec, sw: 1 });
      if (c.doos) p.set("doos", c.doos);
      if (c.wie && c.wie.length) p.set("makers", c.wie.join(","));
      return `/loggen/?${p}`;
    };
    const isAdv = c.soort === "advent";
    $("sw-log-knop").href = isAdv ? advLink() : puzLink();
    $("sw-log-knop").textContent = isAdv ? "Log als adventsdag" : "Log je tijd";
    // a loose puzzle timed in December may have been an advent day after all; an advent day is never a puzzle log
    const ander = !isAdv && !c.doos && A.vandaagDag() > 0;
    $("sw-log-ander").hidden = !ander;
    if (ander) {
      $("sw-log-ander").href = advLink();
      $("sw-log-ander").textContent = "of log het als adventsdag";
    }
  }

  // ---------------------------------------------------------------- start

  teken();
  data().then((d) => {
    D = d;
    PD = R ? R.voorbereiden(d) : null;
    bereken();
    teken();
  }).catch(() => { /* no data: the stopwatch works anyway, only without times to beat */ });
})();
