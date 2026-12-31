/* Puzzullu — Loggen & beheer (/loggen/, behind the password): log a time, add or remove boxes, missing pieces,
   video links, ratings, and fetch the Sheet now. Every change goes through the API to the Sheet (Apps Script);
   the sync then updates data.json, and this page updates its own copy at once. */
(function () {
  "use strict";

  const { esc, tijd, datum, sterren, data, admin } = window.PZ;
  const $ = (id) => document.getElementById(id);
  const VAAK = 5; // as on the overview: names with more than 5 logs first, the rest behind "Meer namen"
  const JUICH = ["Goed gedaan!", "Wat een tempo!", "Kampioenswaardig!", "Puzzelpracht!", "Stukje voor stukje, top!",
    "Daar kan Jan van Haasteren trots op zijn!", "Lekker gelegd!", "Weer eentje af!"];

  let D = null;             // data.json, kept up to date after each save
  let schrijven = false;    // can the API save to the Sheet?

  // ---------------------------------------------------------------- start: password, then data

  const auth = () => ({ Authorization: `Bearer ${admin.get()}`, "Content-Type": "application/json" });

  async function start() {
    if (!admin.get()) return toonLogin();
    const r = await fetch("/api/auth", { headers: auth(), cache: "no-store" }).catch(() => null);
    if (r && r.status === 401) { admin.clear(); return toonLogin("Het wachtwoord klopt niet meer. Log opnieuw in."); }
    if (r && r.ok) schrijven = !!(await r.json()).schrijven;
    $("niet-schrijven").hidden = schrijven || !r;
    D = voorbereiden(await data());
    $("beheer").hidden = false;
    $("tijd-datum").value = vandaag();
    tekenMakers();
    tekenVideos();
    tekenLaatste();
    vanGenerator();
    vanStopwatch();
  }

  function toonLogin(fout) {
    $("login").hidden = false;
    $("login-fout").textContent = fout || "";
    $("wachtwoord").focus();
  }

  $("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const t = $("wachtwoord").value.trim();
    const r = await fetch("/api/auth", { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" }).catch(() => null);
    if (!r) return ($("login-fout").textContent = "De server is niet bereikbaar.");
    if (!r.ok) return ($("login-fout").textContent = (await r.json().catch(() => ({}))).error || "Dat lukte niet.");
    admin.set(t);
    location.reload(); // so the menu shows "Loggen" too
  });

  // ---------------------------------------------------------------- data

  function voorbereiden(d) {
    const afb = Object.fromEntries(d.afbeeldingen.map((a) => [a.id, { ...a, naam: a.en || a.nl, zoek: `${a.en} ${a.nl} ${(a.namen || []).join(" ")}`.toLowerCase() }]));
    const keer = {};
    for (const l of d.logs) for (const m of l.makers) keer[m] = (keer[m] || 0) + 1;
    return { ...d, afb, keer };
  }

  const exVan = (afbId) => D.exemplaren.filter((e) => e.afbeelding === afbId);
  const doosNaam = (e) => `${e.stukjes || "?"}${e.volgnummer > 1 ? ` (doos ${e.volgnummer})` : ""} · ${PZ.eigenaar(e)}`;
  const namen = (l) => l.makers.join(", ") + (l.anderen ? " en anderen" : "");
  const vandaag = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const reqId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
  const personen = () => Object.keys(D.keer).concat(D.personen || [], (D.advent || []).map((a) => a.maker)).filter((v) => v).filter((v, i, a) => a.indexOf(v) === i)
    .sort((x, y) => (D.keer[y] || 0) - (D.keer[x] || 0) || x.localeCompare(y, "nl"));

  async function bewaar(pad, body) {
    if (!schrijven) throw new Error("Opslaan in de Sheet is nog niet ingesteld.");
    const r = await fetch(pad, { method: "POST", headers: auth(), body: JSON.stringify({ id: reqId(), ...body }) })
      .catch(() => { throw new Error("De server is niet bereikbaar. Probeer het zo nog een keer."); });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { admin.clear(); throw new Error("Het wachtwoord klopt niet meer. Herlaad de pagina en log opnieuw in."); }
    if (!r.ok || !j.ok) throw new Error(j.error || "Opslaan lukte niet.");
    return j;
  }

  // ---------------------------------------------------------------- tabs

  for (const b of document.querySelectorAll(".tabs [role=tab]")) {
    b.addEventListener("click", () => {
      for (const x of document.querySelectorAll(".tabs [role=tab]")) x.setAttribute("aria-selected", x === b);
      for (const p of document.querySelectorAll(".paneel")) p.hidden = p.dataset.paneel !== b.dataset.tab;
      if (b.dataset.tab === "videos") tekenVideos();
      if (b.dataset.tab === "advent") advent.teken();
    });
  }

  // ---------------------------------------------------------------- search with suggestions (picture)

  function zoeker(inputId, lijstId, filter, kies, voorkeur = () => true) {
    const input = $(inputId), lijst = $(lijstId);
    const toon = () => {
      const q = input.value.trim().toLowerCase();
      const hits = q ? Object.values(D.afb).filter((a) => a.zoek.includes(q) && filter(a))
        .sort((x, y) => (voorkeur(x) ? 0 : 1) - (voorkeur(y) ? 0 : 1)
          || (x.naam.toLowerCase().startsWith(q) ? 0 : 1) - (y.naam.toLowerCase().startsWith(q) ? 0 : 1)
          || x.naam.localeCompare(y.naam, "nl")).slice(0, 8) : [];
      lijst.innerHTML = hits.map((a) => `<li><button type="button" data-id="${esc(a.id)}"><b>${esc(a.naam)}</b>${a.nl && a.nl !== a.naam ? `<small>${esc(a.nl)}</small>` : ""}</button></li>`).join("")
        || (q ? '<li class="geen">Niets gevonden</li>' : "");
      lijst.hidden = !q;
    };
    input.addEventListener("input", toon);
    input.addEventListener("focus", toon);
    lijst.addEventListener("click", (ev) => {
      const b = ev.target.closest("button[data-id]");
      if (!b) return;
      input.value = D.afb[b.dataset.id].naam;
      lijst.hidden = true;
      kies(D.afb[b.dataset.id]);
    });
    document.addEventListener("click", (ev) => { if (!ev.target.closest(".zoekveld")) lijst.hidden = true; });
  }

  // name chips with "Meer namen" and a field for a new name; enkel: only one name at a time,
  // eerst(): names that are always shown (not behind "Meer namen")
  function namenKiezer(boxId, nieuwId, knopId, bijWijzig = () => {}, { enkel = false, eerst = () => new Set() } = {}) {
    const gekozen = new Set();
    let alle = false;
    const box = $(boxId);
    const teken = () => {
      const lijst = personen();
      const voor = eerst();
      const vaak = lijst.filter((n) => (D.keer[n] || 0) > VAAK || gekozen.has(n) || voor.has(n));
      const toon = alle ? lijst : vaak;
      box.innerHTML = toon.map((n) => `<button type="button" class="chip" data-v="${esc(n)}" aria-pressed="${gekozen.has(n)}">${esc(n)}</button>`).join("")
        + (lijst.length > vaak.length ? `<button type="button" class="chip meer">${alle ? "Minder namen" : `Meer namen (${lijst.length - vaak.length})`}</button>` : "");
    };
    box.addEventListener("click", (ev) => {
      const b = ev.target.closest(".chip");
      if (!b) return;
      if (b.classList.contains("meer")) alle = !alle;
      else if (gekozen.has(b.dataset.v)) gekozen.delete(b.dataset.v);
      else { if (enkel) gekozen.clear(); gekozen.add(b.dataset.v); }
      teken();
      bijWijzig();
    });
    const voegToe = () => {
      let n = $(nieuwId).value.replace(/\s+/g, " ").trim().replace(/,/g, "");
      if (!n) return;
      n = n.charAt(0).toUpperCase() + n.slice(1);
      const bekend = personen().find((p) => p.toLowerCase() === n.toLowerCase());
      if (!bekend) (D.personen = D.personen || []).push(n);
      if (enkel) gekozen.clear();
      gekozen.add(bekend || n);
      alle = alle || !((D.keer[bekend || n] || 0) > VAAK);
      $(nieuwId).value = "";
      teken();
      bijWijzig();
    };
    $(knopId).addEventListener("click", voegToe);
    $(nieuwId).addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); voegToe(); } });
    // choose these names (from a link), adding names not known yet
    const zet = (namen) => {
      gekozen.clear();
      for (const n of namen) {
        const bekend = personen().find((p) => p.toLowerCase() === n.toLowerCase());
        if (!bekend) (D.personen = D.personen || []).push(n);
        gekozen.add(bekend || n);
        if (enkel) break;
      }
      alle = alle || [...gekozen].some((n) => !((D.keer[n] || 0) > VAAK) && !eerst().has(n));
      teken();
      bijWijzig();
    };
    return { teken, zet, gekozen: () => [...gekozen], leeg: () => { gekozen.clear(); teken(); bijWijzig(); } };
  }

  // ---------------------------------------------------------------- A. a time

  const makers = namenKiezer("tijd-makers", "tijd-nieuw", "tijd-nieuw-knop", () => voorspelling());

  // the prediction, as soon as a box and the people are chosen (PD: data.json made ready by rekenen.js)
  let PD = null, laatsteVoorspelling = null;
  function voorspelling() {
    laatsteVoorspelling = null;
    const wie = makers.gekozen();
    if (!window.PZR || !tijdDoos || !wie.length) {
      // once a box is chosen: a hint that the people give the prediction
      $("voorspelling").hidden = !tijdAfb;
      $("voorspelling").innerHTML = `<span class="muted">🔮 Kies ${!tijdDoos ? "de doos" : ""}${!tijdDoos && !wie.length ? " en " : ""}${!wie.length ? "wie hem gelegd heeft" : ""}, dan zie je de voorspelde tijd.</span>`;
      return;
    }
    if ($("tijd-anderen").checked) {
      $("voorspelling").hidden = false;
      $("voorspelling").innerHTML = '<span class="muted">🔮 Geen voorspelling met "En anderen": je weet niet met hoeveel mensen het was. De tijd telt ook niet mee voor records.</span>';
      return;
    }
    PD = PD || window.PZR.voorbereiden(D);
    const v = window.PZR.voorspel(PD, tijdDoos.afbeelding, tijdDoos.stukjes, wie);
    $("voorspelling").hidden = !v;
    if (!v) return;
    if (v.geen) {
      $("voorspelling").innerHTML = `<span class="muted">🔮 ${window.PZR.voorspelUitleg(v, wie, tijdDoos.stukjes)}</span>`;
      return;
    }
    laatsteVoorspelling = { ...v, doos: tijdDoos.id, team: [...wie].sort((x, y) => x.localeCompare(y, "nl")).join("|") };
    $("voorspelling").innerHTML = `<span>🔮 Voorspelling: ${window.PZR.voorspelTekst(v)}</span>`
      + `<small class="muted">${window.PZR.voorspelUitleg(v, wie, tijdDoos.stukjes)}</small>`;
  }
  $("tijd-anderen").addEventListener("change", () => voorspelling());
  const tekenMakers = () => makers.teken();
  let tijdAfb = null, tijdDoos = null;

  // a box to log a time on: not gone, and not a box of someone else that was done already (a one-off: the holiday home)
  const logbaar = (e) => !e.weg && !(e.extern && D.logs.some((l) => l.exemplaar === e.id));
  // every puzzle can be logged ("Niet van ons (eenmalig)"); the ones with a box of ours come first
  zoeker("tijd-zoek", "tijd-sugg", () => true, kiesPuzzel, (a) => exVan(a.id).some(logbaar));

  // "Niet van ons (eenmalig)": a box of someone outside the group, made in the Sheet when the time is saved
  let extern = null;   // { stukjes, van } while that choice is on
  function kiesPuzzel(a) {
    tijdAfb = a;
    tijdDoos = null;
    extern = null;
    voorspelling();
    const exs = exVan(a.id).filter(logbaar).sort((x, y) => (x.stukjes || 0) - (y.stukjes || 0));
    $("tijd-doos").hidden = false;
    $("tijd-extern").hidden = true;
    $("tijd-dozen").innerHTML = exs.map((e) => `<label><input type="radio" name="doos" value="${esc(e.id)}"${exs.length === 1 ? " checked" : ""}> ${esc(doosNaam(e))}${missendTekst(e)}</label>`).join("")
      + `<label><input type="radio" name="doos" value="extern"> Niet van ons (eenmalig)</label>`;
    $("tijd-ext-versies").innerHTML = (a.versies || []).map((v) => `<button type="button" class="chip" data-v="${v}" aria-pressed="false">${v}</button>`).join("");
    $("tijd-ext-stukjes").value = "";
    $("tijd-ext-van").value = "";
    if (exs.length === 1) kiesDoos(exs[0]);
  }

  // the chosen piece count and "van wie" become a box that is not in the Sheet yet (no id)
  function kiesExtern() {
    const stukjes = extern.stukjes;
    for (const x of $("tijd-ext-versies").querySelectorAll(".chip")) x.setAttribute("aria-pressed", Number(x.dataset.v) === stukjes);
    extern.van = $("tijd-ext-van").value.replace(/\s+/g, " ").trim().replace(/,/g, "");
    tijdDoos = stukjes ? { id: null, afbeelding: tijdAfb.id, stukjes, eigenaren: [], extern: true, van: extern.van, volgnummer: 1, missend: 0, weg: false } : null;
    if (tijdDoos) kiesDoos(tijdDoos); else voorspelling();
  }
  $("tijd-ext-versies").addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip");
    if (!b) return;
    extern.stukjes = extern.stukjes === Number(b.dataset.v) ? null : Number(b.dataset.v);
    $("tijd-ext-stukjes").value = "";
    kiesExtern();
  });
  $("tijd-ext-stukjes").addEventListener("input", () => { extern.stukjes = Number($("tijd-ext-stukjes").value) || null; kiesExtern(); });
  $("tijd-ext-van").addEventListener("input", () => { if (tijdDoos) tijdDoos.van = extern.van = $("tijd-ext-van").value.replace(/\s+/g, " ").trim().replace(/,/g, ""); });

  // the last log entered (highest number), so you can see what is in already
  function tekenLaatste() {
    const nr = (l) => Number(String(l.id).replace(/\D/g, "")) || 0;
    const l = D.logs.reduce((x, y) => (!x || nr(y) > nr(x) ? y : x), null);
    const e = l && D.exemplaren.find((x) => x.id === l.exemplaar);
    $("laatst-log").hidden = !e;
    if (!e) return;
    const a = D.afb[e.afbeelding];
    // the name opens the same pop-up as on the statistics (every time of this puzzle, this log marked)
    PD = PD || window.PZR.voorbereiden(D);
    const pl = PD.logs.find((x) => x.id === l.id);
    const naam = pl ? `<b>${window.PZR.puzzelKnop(pl)}</b>` : `<b>${esc(a ? a.naam : e.afbeelding)}</b>`;
    // when it was entered (column ingevoerd_op; older logs don't have it)
    const [dag, uur] = (l.ingevoerd || "").split("T");
    $("laatst-log").innerHTML = `<span class="muted">Laatst gelogd:</span> `
      + naam
      + ` <span class="muted">(${esc(doosNaam(e))})</span><br>`
      + [l.sec != null ? tijd(l.sec) : "zonder tijd", namen(l), datum(l.datum)].filter(Boolean).map(esc).join(" · ")
      + (dag ? `<small class="muted">Ingevoerd op ${esc(datum(dag))}${uur ? ` om ${esc(uur)}` : ""}</small>` : "");
  }

  // from the generator: /loggen/?doos=<id> chooses that box
  function vanGenerator() {
    const e = D.exemplaren.find((x) => x.id === new URLSearchParams(location.search).get("doos") && !x.weg);
    if (!e || !D.afb[e.afbeelding]) return;
    $("tijd-zoek").value = D.afb[e.afbeelding].naam;
    kiesPuzzel(D.afb[e.afbeelding]);
    const r = document.querySelector(`input[name=doos][value="${CSS.escape(e.id)}"]`);
    if (r) { r.checked = true; kiesDoos(e); }
  }

  // from the stopwatch: /loggen/?tijd=<seconds>[&tab=advent&naam=..&dag=..][&doos=..&makers=a,b]&sw=1 fills in the time.
  // After saving that time the stopwatch is set back to zero (it was only kept for this)
  let vanSw = false;
  function vanStopwatch() {
    const q = new URLSearchParams(location.search);
    const sec = Number(q.get("tijd"));
    if (!q.has("tijd") || !Number.isInteger(sec) || sec <= 0) return;
    vanSw = q.get("sw") === "1";
    const u = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    if (q.get("tab") === "advent") {
      document.querySelector('.tabs [data-tab="advent"]').click();
      advent.vanLink(q.get("naam"), Number(q.get("dag")) || 0, Number(q.get("jaar")) || 0);
      $("a-m").value = Math.floor(sec / 60);
      $("a-s").value = s;
    } else {
      $("t-u").value = u || "";
      $("t-m").value = m;
      $("t-s").value = s;
      const namen = (q.get("makers") || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (namen.length) makers.zet(namen);
    }
    history.replaceState(null, "", location.pathname);
  }
  // the stopwatch's time is logged: set it back to zero, only when it still holds that same time
  function swGelogd() {
    if (!vanSw) return;
    vanSw = false;
    try {
      const st = JSON.parse(localStorage.getItem("pz-stopwatch") || "null");
      if (st && st.klaar) localStorage.setItem("pz-stopwatch", JSON.stringify({ ms: 0, start: null, klaar: false, ctx: st.ctx }));
    } catch (e) { /* private window */ }
  }

  const missendTekst = (e) => (e.missend == null ? ' <span class="min">(−?)</span>' : e.missend ? ` <span class="min">(−${e.missend})</span>` : "");

  $("tijd-dozen").addEventListener("change", (ev) => {
    const isExtern = ev.target.value === "extern";
    $("tijd-extern").hidden = !isExtern;
    if (isExtern) {
      extern = { stukjes: (tijdAfb.versies || []).length === 1 ? tijdAfb.versies[0] : null, van: "" };
      kiesExtern();
      return;
    }
    extern = null;
    const e = D.exemplaren.find((x) => x.id === ev.target.value);
    if (e) kiesDoos(e);
  });

  // the box decides what "compleet" means: with missing pieces it is "weer compleet, stukje gevonden"
  function kiesDoos(e) {
    tijdDoos = e;
    setTimeout(voorspelling);
    const mist = e.missend == null || e.missend > 0;
    $("compleet-label").textContent = mist ? "Weer compleet, stukje gevonden" : "Compleet";
    $("tijd-mist").value = e.missend || "";
    document.querySelector(`input[name=compleet][value=${mist ? "mist" : "ja"}]`).checked = true;
  }

  $("tijd-mist").addEventListener("input", () => { document.querySelector("input[name=compleet][value=mist]").checked = true; });
  $("t-geen").addEventListener("change", () => { for (const id of ["t-u", "t-m", "t-s"]) $(id).disabled = $("t-geen").checked; });

  $("p-tijd").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fout = (t) => { $("tijd-fout").textContent = t; };
    fout("");
    if (extern && !tijdDoos) return fout("Kies of vul het aantal stukjes in.");
    if (!tijdDoos) return fout("Kies een puzzel en een doos.");
    const wie = makers.gekozen();
    if (!wie.length) return fout("Kies wie hem gelegd heeft.");
    let t = "";
    if (!$("t-geen").checked) {
      const [u, m, s] = ["t-u", "t-m", "t-s"].map((id) => $(id).value.trim());
      if (!u && !m && !s) return fout("Vul de tijd in, of vink 'Zonder tijd' aan.");
      const [nu, nm, ns] = [u || 0, m || 0, s || 0].map(Number);
      if (![nu, nm, ns].every(Number.isInteger) || nm > 59 || ns > 59 || nu < 0) return fout("De tijd klopt niet (minuten en seconden tot 59).");
      if (nu + nm + ns === 0) return fout("Een tijd van 0:00:00? Dat is wel heel snel.");
      t = `${nu}:${String(nm).padStart(2, "0")}:${String(ns).padStart(2, "0")}`;
    }
    const d = $("tijd-datum").value;
    if (!d) return fout("Kies een datum.");
    const compleet = document.querySelector("input[name=compleet]:checked").value;
    const mist = Number($("tijd-mist").value);
    if (compleet === "mist" && !(Number.isInteger(mist) && mist > 0)) return fout("Hoeveel stukjes missen er?");
    const knop = ev.submitter || $("p-tijd").querySelector("button[type=submit]");
    knop.disabled = true;
    knop.textContent = "Opslaan…";
    try {
      if (!tijdDoos.id) {
        // "Niet van ons (eenmalig)": first the box (status "niet van ons"), then the time on it. When the time fails
        // after this, the box is kept and saving again uses it
        const nieuw = tijdDoos;
        const r = await bewaar("/api/exemplaar", { afbeelding_id: nieuw.afbeelding, stukjes: nieuw.stukjes, extern: true, van: nieuw.van });
        Object.assign(nieuw, { id: r.exemplaar_id, volgnummer: r.volgnummer || 1 });
        if (laatsteVoorspelling && laatsteVoorspelling.doos == null) laatsteVoorspelling.doos = nieuw.id;
        D.exemplaren.push(nieuw);
        PD = null;
      }
      const body = { exemplaar_id: tijdDoos.id, tijd: t, datum: d, makers: wie, compleet: compleet === "ja" ? "ja" : mist,
        gefilmd: $("tijd-gefilmd").checked, missend: compleet === "ja" ? 0 : mist, anderen: $("tijd-anderen").checked };
      // this device gets no push message about its own log
      const r = await bewaar("/api/log", { ...body, stil: await PZ.meldingen.endpoint() });
      if (await PZ.meldingen.endpoint()) PZ.meldingen.gezien(Number(String(r.log_id).replace(/\D/g, "")) || undefined);
      const sec = t ? t.split(":").reduce((n, x) => n * 60 + Number(x), 0) : null;
      const nieuw = { id: r.log_id, exemplaar: tijdDoos.id, sec, datum: d, makers: [...wie].sort((x, y) => x.localeCompare(y, "nl")),
        missend: body.compleet === "ja" ? 0 : mist, gefilmd: body.gefilmd, video: "", anderen: body.anderen,
        ingevoerd: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) };
      feest(nieuw, tijdDoos, tijdAfb, body.anderen && !r.anderen);
      swGelogd();
      D.logs.push(nieuw);
      PD = null;
      for (const m of nieuw.makers) D.keer[m] = (D.keer[m] || 0) + 1;
      tijdDoos.missend = body.missend;
      // empty the form for the next one, keep the date and the people
      for (const id of ["t-u", "t-m", "t-s", "tijd-zoek"]) $(id).value = "";
      $("tijd-gefilmd").checked = $("tijd-anderen").checked = false;
      $("tijd-doos").hidden = true;
      $("tijd-extern").hidden = true;
      tijdAfb = tijdDoos = extern = null;
      $("voorspelling").hidden = true;
      tekenVideos();
      tekenLaatste();
    } catch (e) {
      fout(e.message);
    } finally {
      knop.disabled = false;
      knop.textContent = "Opslaan";
    }
  });

  // ---------------------------------------------------------------- after saving: cheers, NK, records

  const CAT = { 1: "solo", 2: "duo", 4: "team" };
  // group sizes as on the overview: 1, 2, 3, 4, and 5 or more together
  const GROOTTE = { 1: "solo", 2: "als duo", 3: "met z'n drieën", 4: "als team", 5: "met 5 of meer" };
  const grootte = (l) => Math.min(l.makers.length, 5);

  function verschil(sec) {
    const u = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    if (u) return `${u} uur${m ? ` en ${m} ${m === 1 ? "minuut" : "minuten"}` : ""}`;
    if (m) return `${m} ${m === 1 ? "minuut" : "minuten"}${m < 5 && s ? ` en ${s} seconden` : ""}`;
    return `${s} seconden`;
  }

  // zonderAnderen: the Apps Script in the Sheet is still the old one, which does not save "en anderen"
  function feest(l, e, a, zonderAnderen) {
    const regels = [`<p class="groot">${JUICH[Math.floor(Math.random() * JUICH.length)]} 🎉</p>`,
      `<p><b>${esc(a.naam)}</b> (${e.stukjes || "?"} stukjes)${l.sec != null ? ` in <b>${tijd(l.sec)}</b>` : ""} is opgeslagen${l.anderen && !zonderAnderen ? `: ${esc(namen(l))}` : ""}.</p>`];
    if (zonderAnderen) regels.push(`<p>⚠️ "En anderen" is niet opgeslagen: het Apps Script in de Sheet is nog de oude versie. Zet zelf "ja" in de kolom en_anderen bij ${esc(l.id)}.</p>`);
    if (l.sec != null && !l.anderen) {
      // compare only like with like: the same version (picture + pieces) and the same number of people
      const wie = GROOTTE[grootte(l)];
      const versie = new Set(D.exemplaren.filter((x) => x.afbeelding === e.afbeelding && x.stukjes === e.stukjes).map((x) => x.id));
      const eerder = D.logs.filter((x) => versie.has(x.exemplaar) && x.sec != null && !x.anderen && grootte(x) === grootte(l));
      // the previous time: the most recent one up to the date of this log
      const vorige = eerder.filter((x) => !l.datum || !x.datum || x.datum <= l.datum)
        .sort((x, y) => (x.datum || "").localeCompare(y.datum || "") || x.id.localeCompare(y.id)).pop();
      if (vorige) {
        const d = l.sec - vorige.sec;
        const wanneer = `${tijd(vorige.sec)}${vorige.datum ? ` op ${datum(vorige.datum)}` : ""}${vorige.makers.join() !== l.makers.join() ? `, ${esc(vorige.makers.join(", "))}` : ""}`;
        regels.push(d === 0 ? `<p>⏱️ Precies even snel als de vorige keer ${wie} (${wanneer}).</p>`
          : `<p>⏱️ ${verschil(Math.abs(d))} ${d < 0 ? "sneller" : "langzamer"} dan de vorige keer ${wie} (${wanneer}).</p>`);
      }
      const snelst = Math.min(...eerder.map((x) => x.sec));
      const team = eerder.filter((x) => x.makers.join() === l.makers.join());
      const teamSnelst = Math.min(...team.map((x) => x.sec));
      if (!eerder.length) regels.push(`<p>De eerste tijd ${wie} op deze puzzel.</p>`);
      else if (l.sec < snelst) regels.push(`<p>🏆 Snelste tijd ooit ${wie} op deze puzzel! Het oude record was ${tijd(snelst)}.</p>`);
      else if (team.length && l.sec < teamSnelst) regels.push(`<p>⭐ Persoonlijk record met deze groep! Vorige keer op z'n snelst ${tijd(teamSnelst)}.</p>`);
      // the NK: only with as many people as the category (solo 1, duo 2, team 4) and the same number of pieces
      const cat = CAT[l.makers.length];
      const nk = cat ? (D.nk || []).filter((n) => n.afbeelding === e.afbeelding && n.categorie === cat && n.stukjes && n.stukjes === e.stukjes) : [];
      if (nk.length) {
        const n = nk.reduce((b, x) => (Math.abs(x.sec - l.sec) < Math.abs(b.sec - l.sec) ? x : b));
        const wat = `de nummer 1 van de ${n.ronde || "wedstrijd"} van het NK ${n.jaar || ""}`.replace(/\s+$/, "");
        regels.push(l.sec <= n.sec
          ? `<p>🥇 Je was ${verschil(n.sec - l.sec)} sneller dan ${wat} (${tijd(n.sec)})!</p>`
          : `<p>Je zat ${verschil(l.sec - n.sec)} van ${wat} (${tijd(n.sec)}).</p>`);
      }
    }
    const v = laatsteVoorspelling;
    if (l.sec != null && v && v.doos === l.exemplaar && v.team === l.makers.join("|")) {
      const d = l.sec - v.sec;
      regels.push(Math.abs(d) < 60 ? `<p>🔮 Precies zoals voorspeld (${tijd(v.sec)})!</p>`
        : `<p>🔮 ${verschil(Math.abs(d))} ${d < 0 ? "sneller" : "langzamer"} dan voorspeld (${tijd(v.sec)})${l.sec < v.van ? ". Knap!" : "."}</p>`);
    }
    regels.push(...nieuweBadges(l));
    regels.push('<p class="muted">De site is over een halve minuut bijgewerkt.</p>');
    $("feest-tekst").innerHTML = regels.join("");
    $("feest").showModal();
  }

  // the badges (or higher ranks) this log brings, per maker, with a link to their page
  function nieuweBadges(l) {
    if (!window.PZB || !window.PZR) return [];
    try {
      const B = window.PZB, voor = window.PZR.voorbereiden(D), na = window.PZR.voorbereiden({ ...D, logs: [...D.logs, l] });
      return B.nieuw(voor, na, l.makers).map(({ wie, nieuw }) => `<div class="feest-badge"><p>🎖️ ${nieuw.length === 1 ? "Nieuwe badge" : "Nieuwe badges"} voor <b>${esc(wie)}</b>: `
        + nieuw.map((x) => `${esc(x.b.naam)}${x.b.grenzen.length > 1 ? ` (${B.RANGEN[x.rang - 1]})` : ""}`).join(", ")
        + `</p><div class="feest-badges">${nieuw.map((x) => B.svg(x.b, x.rang, 52)).join("")}</div>`
        + `<p><a href="/persoon/?naam=${encodeURIComponent(wie)}#badges">Bekijk de badges van ${esc(wie)}</a></p></div>`);
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  // ---------------------------------------------------------------- A2. an advent day

  const advent = (() => {
    const A = window.PZA;
    let K = null, J = null, datumZelf = false;
    const ditJaar = new Date().getFullYear();
    const wie = namenKiezer("adv-wie", "adv-nieuw", "adv-nieuw-knop", () => kiesWie(), {
      enkel: true, eerst: () => new Set(J ? [...J.rijen.map((r) => r.maker), ...J.dozen.flatMap((e) => e.eigenaren)] : []) });
    const ik = () => wie.gekozen()[0] || "";
    // the days of this person's newest run; when that run has all 24, the next day starts a new run (no days yet)
    const runDagen = () => new Set(J ? J.rijen.filter((r) => r.maker === ik()).map((r) => r.dag) : []);
    const nieuweRun = () => runDagen().size >= A.DAGEN;
    const mijnDagen = () => (nieuweRun() ? new Set() : runDagen());
    const pogingNu = () => (J && J.pogingen && J.pogingen.get(ik())) || 1;

    function teken() {
      K = A.jaren(D);
      if (!J || !K.lijst.some((x) => x.jaar === J.jaar)) J = K.lijst.find((x) => x.jaar === ditJaar) || K.lijst[0] || null;
      else J = K.lijst.find((x) => x.jaar === J.jaar);
      $("adv-jaren").innerHTML = K.lijst.map((x) => `<button type="button" class="chip" data-jaar="${x.jaar}" aria-pressed="${J && x.jaar === J.jaar}">${x.jaar}</button>`).join("")
        || '<span class="muted">Er is nog geen adventskalender in de collectie. Voeg eerst een doos toe bij Dozen.</span>';
      stopwatchLink();
      wie.teken();
      kiesWie();
    }

    // a person chosen: their box, the next day they still have to do, and the date
    function kiesWie() {
      if (!J) return;
      const vrij = J.dozen.filter((e) => !e.weg);
      const standaard = ik() ? A.standaardDoos(J, ik()) : null;
      $("adv-dozen").innerHTML = vrij.length
        ? vrij.map((e) => `<label><input type="radio" name="adv-doos" value="${esc(e.id)}"${standaard && standaard.id === e.id ? " checked" : ""}> ${esc(PZ.eigenaar(e))}${e.volgnummer > 1 ? ` (doos ${e.volgnummer})` : ""}</label>`).join("")
        : '<p class="muted">Niemand heeft de kalender van dit jaar. Voeg eerst een doos toe bij Dozen.</p>';
      const klaar = mijnDagen();
      const vandaag = J.jaar === ditJaar ? A.vandaagDag() : 0;
      const eerste = Array.from({ length: A.DAGEN }, (_, i) => i + 1).find((d) => !klaar.has(d)) || A.DAGEN;
      gekozenDag = vandaag && !klaar.has(vandaag) ? vandaag : eerste;
      tekenDagen();
      datumZelf = false;
      zetDatum();
    }

    // the 24 little doors of the calendar; the ones this person has done already are ticked off
    let gekozenDag = 1;
    function tekenDagen() {
      const klaar = mijnDagen();
      const nieuw = ik() && nieuweRun();
      $("adv-poging").hidden = !nieuw;
      if (nieuw) $("adv-poging").textContent = `${ik()} heeft alle 24 dagen van deze kalender al. Wat je nu logt is de ${pogingNu() + 1}e poging; op de adventspagina zie je dan de tijden van die nieuwe poging.`;
      $("adv-dag").innerHTML = Array.from({ length: A.DAGEN }, (_, i) => i + 1).map((d) =>
        `<button type="button" class="adv-vakje${klaar.has(d) ? " klaar" : ""}" data-dag="${d}" aria-pressed="${d === gekozenDag}"`
        + ` title="${d} december${klaar.has(d) ? ", al gelogd" : ""}"${klaar.has(d) ? " disabled" : ""}>${d}</button>`).join("");
    }
    $("adv-dag").addEventListener("click", (ev) => {
      const b = ev.target.closest(".adv-vakje");
      if (!b || b.disabled) return;
      gekozenDag = +b.dataset.dag;
      tekenDagen();
      zetDatum();
    });

    // the date: always today, also for a calendar of a past year (you can change it)
    function zetDatum() {
      if (datumZelf || !J) return;
      $("adv-datum").value = vandaag();
      $("adv-datum-hint").textContent = `(de dag dat het vakje van ${gekozenDag} december gelegd is)`;
    }
    $("adv-datum").addEventListener("input", () => { datumZelf = true; });

    // from the stopwatch: this name and, when not done yet, this day
    function vanLink(naam, dag, jaar) {
      const kal = jaar && K && K.lijst.find((x) => x.jaar === jaar);
      if (kal && kal !== J) kiesJaar(kal);
      if (naam) wie.zet([naam]);
      if (dag && !mijnDagen().has(dag)) { gekozenDag = dag; tekenDagen(); zetDatum(); }
    }
    $("adv-jaren").addEventListener("click", (ev) => {
      const b = ev.target.closest(".chip[data-jaar]");
      if (!b) return;
      kiesJaar(K.lijst.find((x) => x.jaar === +b.dataset.jaar));
    });
    function kiesJaar(kal) {
      J = kal;
      for (const x of $("adv-jaren").querySelectorAll(".chip")) x.setAttribute("aria-pressed", String(+x.dataset.jaar === J.jaar));
      stopwatchLink();
      wie.teken();
      kiesWie();
    }
    // the stopwatch for the calendar chosen here
    const stopwatchLink = () => { $("adv-naar-sw").href = `/stopwatch/?soort=advent${J ? `&jaar=${J.jaar}` : ""}`; };

    $("p-advent").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fout = (t) => { $("adv-fout").textContent = t; };
      fout("");
      if (!J) return fout("Kies een kalender.");
      const naam = ik();
      if (!naam) return fout("Kies wie hem gelegd heeft.");
      const doosId = (document.querySelector("input[name=adv-doos]:checked") || {}).value;
      const doos = J.dozen.find((e) => e.id === doosId);
      if (!doos) return fout("Kies de doos.");
      const dag = gekozenDag;
      if (mijnDagen().has(dag)) return fout(`${dag} december van ${naam} staat er al.`);
      const [m, s] = ["a-m", "a-s"].map((id) => $(id).value.trim());
      if (!m && !s) return fout("Vul de tijd in.");
      const [nu, nm, ns] = [0, m || 0, s || 0].map(Number);
      if (![nu, nm, ns].every(Number.isInteger) || nm > 59 || ns > 59 || nu < 0) return fout("De tijd klopt niet (minuten en seconden tot 59).");
      if (nu + nm + ns === 0) return fout("Een tijd van 0:00:00? Dat is wel heel snel.");
      const t = `${nu}:${String(nm).padStart(2, "0")}:${String(ns).padStart(2, "0")}`;
      const d = $("adv-datum").value;
      if (!d) return fout("Kies een datum.");
      const knop = ev.submitter || $("p-advent").querySelector("button[type=submit]");
      knop.disabled = true;
      knop.textContent = "Opslaan…";
      try {
        const r = await bewaar("/api/advent", { exemplaar_id: doos.id, dag, maker: naam, tijd: t, datum: d, stil: await PZ.meldingen.endpoint() });
        if (await PZ.meldingen.endpoint()) {
          PZ.meldingen.gezien(Number(String(r.advent_id).replace(/\D/g, "")) || undefined, "advent");
          if (r.log_id) PZ.meldingen.gezien(Number(String(r.log_id).replace(/\D/g, "")) || undefined);
        }
        const nu2 = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const sec = nu * 3600 + nm * 60 + ns;
        (D.advent = D.advent || []).push({ id: r.advent_id, exemplaar: doos.id, dag, maker: naam, sec, datum: d, ingevoerd: nu2, poging: r.poging || 1 });
        if (r.log_id) {
          const tot = String(r.totaal || "").split(":").reduce((n, x) => n * 60 + Number(x), 0) || null;
          D.logs.push({ id: r.log_id, exemplaar: doos.id, sec: tot, datum: d, makers: [naam], missend: 0, gefilmd: false, video: "", ingevoerd: nu2 });
          D.keer[naam] = (D.keer[naam] || 0) + 1;
          PD = null;
          tekenLaatste();
        }
        adventFeest(naam, dag, sec, r);
        swGelogd();
        for (const id of ["a-m", "a-s"]) $(id).value = "";
        teken();
      } catch (e) {
        fout(e.message);
      } finally {
        knop.disabled = false;
        knop.textContent = "Opslaan";
      }
    });

    // after saving: the place among the others that day, the running sum, and the whole calendar after day 24
    function adventFeest(naam, dag, sec, r) {
      const K2 = A.jaren(D), J2 = K2.lijst.find((x) => x.jaar === J.jaar);
      const st = A.jaarStand(J2), m = st.mensen.find((x) => x.naam === naam);
      const zelfde = J2.rijen.filter((x) => x.dag === dag && x.sec != null).sort((x, y) => x.sec - y.sec);
      const plek = zelfde.findIndex((x) => x.id === r.advent_id) + 1;
      const regels = [`<p class="groot">${JUICH[Math.floor(Math.random() * JUICH.length)]} 🎄</p>`,
        `<p>${dag} december van <b>${esc(naam)}</b> in <b>${A.kort(sec)}</b> is opgeslagen.</p>`];
      if (zelfde.length > 1) {
        regels.push(plek === 1 ? `<p>🥇 Snelste van de dag (van ${zelfde.length})!</p>`
          : `<p>${plek}e van ${zelfde.length} op ${dag} december. Snelste: ${esc(zelfde[0].maker)} in ${A.kort(zelfde[0].sec)}.</p>`);
      } else regels.push(`<p>De eerste tijd op ${dag} december.</p>`);
      if (r.poging > 1 && m && m.n === 1) regels.push(`<p>Dit is de eerste dag van je ${r.poging}e poging van deze kalender.</p>`);
      if (m) regels.push(`<p>Na ${m.n} ${m.n === 1 ? "dag" : "dagen"}${r.poging > 1 ? ` (${r.poging}e poging)` : ""}: ${A.kort(m.som)}${m.n < A.DAGEN && m.voorspel ? `, eindtijd ongeveer ${tijd(m.voorspel)}` : ""}.</p>`);
      if (r.log_id) regels.push(`<p>🎉 Alle 24 dagen! De hele kalender staat nu bij de puzzels, in <b>${esc(r.totaal || "")}</b>.</p>`);
      else if (m && m.klaar) regels.push("<p>🎉 Alle 24 dagen! Er stond al een tijd van deze poging bij de puzzels, dus er komt er geen bij.</p>");
      regels.push('<p class="muted">De site is over een halve minuut bijgewerkt.</p>');
      $("feest-tekst").innerHTML = regels.join("");
      $("feest").showModal();
    }

    return { teken, vanLink };
  })();

  // ---------------------------------------------------------------- B. boxes

  const eigenaren = namenKiezer("doos-eigenaren", "doos-nieuw", "doos-nieuw-knop");
  let doosAfb = null, doosStukjes = null;

  zoeker("doos-zoek", "doos-sugg", () => true, (a) => {
    doosAfb = a;
    doosStukjes = null;
    $("doos-info").hidden = false;
    $("doos-naam").textContent = a.naam;
    tekenDozen();
    $("doos-versies").innerHTML = (a.versies || []).map((v) => `<button type="button" class="chip" data-v="${v}" aria-pressed="false">${v}</button>`).join("")
      || '<span class="muted">JvH kent geen aantallen voor deze puzzel; vul het zelf in.</span>';
    $("doos-stukjes").value = "";
    eigenaren.teken();
    hint();
  });

  function tekenDozen() {
    const exs = exVan(doosAfb.id).sort((x, y) => (x.stukjes || 0) - (y.stukjes || 0));
    $("doos-lijst").innerHTML = exs.length ? exs.map((e) => `<li data-id="${esc(e.id)}" class="${e.weg ? "is-weg" : ""}">
        <span>${esc(doosNaam(e))}${missendTekst(e)}${e.weg ? ' <span class="weg">(weg)</span>' : ""}</span>
        ${e.weg ? "" : `<span class="acties">
          <label>Mist <input type="number" class="klein-getal" min="0" max="9999" value="${e.missend ?? ""}" aria-label="Missende stukjes"></label>
          <button type="button" class="knop klein" data-actie="missend">Opslaan</button>
          <button type="button" class="knop klein rood" data-actie="weg">Weghalen</button></span>`}
      </li>`).join("") : '<li class="muted">Nog niemand heeft deze puzzel.</li>';
  }

  $("doos-lijst").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-actie]");
    if (!b) return;
    const li = b.closest("li"), e = D.exemplaren.find((x) => x.id === li.dataset.id);
    $("doos-fout").textContent = "";
    try {
      if (b.dataset.actie === "weg") {
        if (!confirm(`${doosNaam(e)} weghalen? De doos blijft in de Sheet met status "weg", zodat de tijden blijven bestaan.`)) return;
        b.disabled = true;
        await bewaar("/api/exemplaar/weg", { exemplaar_id: e.id });
        e.weg = true;
      } else {
        const n = Number(li.querySelector("input").value);
        if (!Number.isInteger(n) || n < 0) throw new Error("Vul een aantal missende stukjes in (0 = compleet).");
        b.disabled = true;
        await bewaar("/api/missend", { exemplaar_id: e.id, missend: n });
        e.missend = n;
      }
      tekenDozen();
    } catch (err) {
      $("doos-fout").textContent = err.message;
      b.disabled = false;
    }
  });

  $("doos-versies").addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip");
    if (!b) return;
    doosStukjes = doosStukjes === Number(b.dataset.v) ? null : Number(b.dataset.v);
    for (const x of $("doos-versies").querySelectorAll(".chip")) x.setAttribute("aria-pressed", Number(x.dataset.v) === doosStukjes);
    $("doos-stukjes").value = "";
    hint();
  });
  $("doos-stukjes").addEventListener("input", () => {
    doosStukjes = Number($("doos-stukjes").value) || null;
    for (const x of $("doos-versies").querySelectorAll(".chip")) x.setAttribute("aria-pressed", "false");
    hint();
  });
  $("doos-eigenaren").addEventListener("click", () => setTimeout(hint));
  // "this will be box 2" when the same owner(s) already have this version
  function hint() {
    const wie = eigenaren.gekozen().sort((x, y) => x.localeCompare(y, "nl")).join();
    const zelfde = doosAfb && doosStukjes && wie ? exVan(doosAfb.id).filter((e) => e.stukjes === doosStukjes && !e.extern && e.eigenaren.join() === wie) : [];
    $("doos-hint").textContent = zelfde.length ? `Deze eigenaar heeft deze versie al; dit wordt doos ${Math.max(...zelfde.map((e) => e.volgnummer)) + 1}.` : "";
  }

  $("doos-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fout = (t) => { $("doos-fout").textContent = t; };
    fout("");
    if (!doosAfb) return fout("Kies een puzzel.");
    if (!doosStukjes || !Number.isInteger(doosStukjes)) return fout("Kies of vul het aantal stukjes in.");
    const wie = eigenaren.gekozen();
    if (!wie.length) return fout("Kies van wie de doos is. Een doos die niet van ons is (vakantiehuis) kies je bij Tijd loggen.");
    const knop = ev.submitter || $("doos-form").querySelector("button[type=submit]");
    knop.disabled = true;
    try {
      const r = await bewaar("/api/exemplaar", { afbeelding_id: doosAfb.id, stukjes: doosStukjes, eigenaren: wie });
      D.exemplaren.push({ id: r.exemplaar_id, afbeelding: doosAfb.id, stukjes: doosStukjes, eigenaren: [...wie].sort((x, y) => x.localeCompare(y, "nl")),
        volgnummer: r.volgnummer || 1, missend: 0, weg: false, extern: false, van: "" });
      eigenaren.leeg();
      tekenDozen();
      hint();
      fout("");
      $("doos-hint").textContent = `Toegevoegd: ${doosNaam(D.exemplaren[D.exemplaren.length - 1])}.`;
    } catch (e) {
      fout(e.message);
    } finally {
      knop.disabled = false;
    }
  });

  // ---------------------------------------------------------------- C. video links

  function tekenVideos() {
    const ex = Object.fromEntries(D.exemplaren.map((e) => [e.id, e]));
    const open = D.logs.filter((l) => l.gefilmd && !l.video).sort((x, y) => (y.datum || "").localeCompare(x.datum || ""));
    $("video-lijst").innerHTML = open.length ? open.map((l) => {
      const e = ex[l.exemplaar] || {}, a = D.afb[e.afbeelding] || {};
      return `<li data-id="${esc(l.id)}"><div><b>${esc(a.naam || l.exemplaar)}</b> ${e.stukjes || ""}
          <small>${l.sec != null ? tijd(l.sec) : "geen tijd"} · ${esc(namen(l))} · ${l.datum ? datum(l.datum) : "datum onbekend"}</small></div>
        <div class="nieuw-naam"><input type="url" placeholder="https://youtu.be/…" aria-label="Video-link"><button type="button" class="knop klein">Opslaan</button></div>
        <p class="fout" role="alert"></p></li>`;
    }).join("") : '<li class="muted">Alle gefilmde puzzels hebben een link. 🎬</li>';
  }

  $("video-lijst").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    const li = b.closest("li"), url = li.querySelector("input").value.trim();
    li.querySelector(".fout").textContent = "";
    if (!PZ.youtube(url)) {
      li.querySelector(".fout").textContent = "Plak een YouTube-link, zoals https://youtu.be/… of https://www.youtube.com/watch?v=…";
      return;
    }
    b.disabled = true;
    try {
      await bewaar("/api/video", { log_id: li.dataset.id, video_url: url });
      D.logs.find((l) => l.id === li.dataset.id).video = url;
      li.innerHTML = `<p>✅ Link opgeslagen bij ${esc(li.querySelector("b").textContent)}.</p>`;
    } catch (e) {
      li.querySelector(".fout").textContent = e.message;
      b.disabled = false;
    }
  });

  // ---------------------------------------------------------------- D. ratings

  let ratingAfb = null;
  zoeker("rating-zoek", "rating-sugg", () => true, (a) => {
    ratingAfb = a;
    $("rating-info").hidden = false;
    $("rating-naam").textContent = a.naam;
    tekenRating();
  });

  function tekenRating() {
    const r = ratingAfb.rating || 0;
    $("rating-sterren").innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" data-v="${n}" aria-pressed="${n === r}" aria-label="${n} van 5">${sterren(n)}</button>`).join("")
      + `<button type="button" data-v="" class="link-btn"${r ? "" : " hidden"}>Rating wissen</button>`;
  }

  $("rating-sterren").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    const r = b.dataset.v ? Number(b.dataset.v) : null;
    $("rating-fout").textContent = "";
    try {
      await bewaar("/api/rating", { afbeelding_id: ratingAfb.id, rating: r });
      ratingAfb.rating = r;
      tekenRating();
      $("rating-fout").textContent = r ? `Opgeslagen: ${sterren(r)}` : "Rating gewist.";
    } catch (e) {
      $("rating-fout").textContent = e.message;
    }
  });

  // ---------------------------------------------------------------- E. the rest

  for (const [id, pad, tekst] of [["nu-sync", "/api/sync", "De site haalt de Sheet nu op; over een halve minuut is alles bijgewerkt."],
    ["nu-jvh", "/api/jvh", "De JvH-catalogus, de NK-uitslagen en de Sheet worden nu opgehaald; dat duurt een paar minuten."]]) {
    $(id).addEventListener("click", async () => {
      const r = await fetch(pad, { method: "POST", headers: auth() }).catch(() => null);
      $("overig-melding").textContent = r && r.ok ? tekst : "Dat lukte niet. Probeer het zo nog een keer.";
    });
  }

  $("uitloggen").addEventListener("click", () => {
    admin.clear();
    location.href = "/";
  });

  start().catch(() => {
    $("beheer").hidden = true;
    toonLogin("De gegevens konden niet worden geladen. Probeer het over een paar minuten opnieuw.");
  });
})();
