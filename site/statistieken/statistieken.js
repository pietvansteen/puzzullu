/* Puzzullu — statistics (/statistieken/): totals, per year, per person, the collection, most done, fun facts,
   comparing a person or team (progress on 1000 pieces, against other teams of the same size), versions done often,
   and our best times against the winners of the NK. Everything is computed here from data.json.
   A team is exactly the same set of makers; times are only compared between the same number of people. */
(function () {
  "use strict";

  const { esc, getal, tijd, datum, data } = window.PZ;
  const $ = (id) => document.getElementById(id);
  const TEAM_KEY = "pz-stats-team";
  const MIN_TEAM = 3;      // timed logs a person or team needs to be in the dropdown
  const MIN_TREND = 5;     // timed logs on one piece count needed for a trend
  const MATEN = [500, 1000]; // piece counts to choose from for the progress chart
  const MAAT_KEY = "pz-stats-stukjes";
  const VAAK_MIN = 3;      // timed logs a version needs to be "vaak gelegd"
  const VAAK_TOON = 10;
  const PERSONEN = 8;      // people shown before "Toon alle"
  const JAREN = 4;         // years shown before "Meer jaren"
  const JAAR_KEY = "pz-stats-jaar"; // the year chosen at "Per persoon" ("" = all years)
  const LAATST_KORT = 2;   // last puzzles done, shown before "Toon nog"
  const LAATST_STAP = 5;   // "Toon nog" goes to 5, 10, 15, …
  const LAATST_HASH = "#laatst-gemaakt"; // the link on the overview: straight to that list
  const NK_GROOTTE = { solo: 1, duo: 2, team: 4 };
  const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  const DAGEN = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];

  let D = null;

  // ---------------------------------------------------------------- helpers

  const naam = (a) => (a ? a.en || a.nl : "?");
  const som = (xs) => xs.reduce((n, x) => n + x, 0);
  const groepeer = (xs, key) => {
    const g = new Map();
    for (const x of xs) {
      const k = key(x);
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(x);
    }
    return g;
  };
  // "Hanna", "Hanna & Igor", "Hanna, Igor & Simon"
  const wie = (makers) => (makers.length < 2 ? makers.join("") : `${makers.slice(0, -1).join(", ")} & ${makers[makers.length - 1]}`);
  const zijn = (makers) => (makers.length === 1 ? "is" : "zijn");

  // a duration in words: "18 minuten", "1 uur en 5 minuten", "40 seconden"
  function woorden(sec) {
    sec = Math.round(Math.abs(sec));
    const u = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60;
    if (u) return `${u} uur${m ? ` en ${m} ${m === 1 ? "minuut" : "minuten"}` : ""}`;
    if (m) return `${m} ${m === 1 ? "minuut" : "minuten"}`;
    return `${sec} seconden`;
  }
  const getal1 = (n) => n.toLocaleString("nl-NL", { maximumFractionDigits: 1 });

  const voorbereiden = window.PZR.voorbereiden;

  // ---------------------------------------------------------------- tiles, facts

  function tegels() {
    const { dozen, logs } = D;
    const tegels = [
      [dozen.length, "dozen in de kast"],
      [new Set(dozen.map((e) => e.afbeelding)).size, "verschillende puzzels"],
      [som(dozen.map((e) => Math.max(0, (e.stukjes || 0) - (e.missend || 0)))), "stukjes in de kast"],
      [logs.length, "keer gelegd"],
      [som(logs.map((l) => l.gelegd)), "stukjes gelegd"],
      [Math.round(som(logs.map((l) => l.sec || 0)) / 3600), "uur gepuzzeld"],
    ];
    $("tiles").innerHTML = tegels.map(([n, label]) => `<li class="tile"><b>${esc(getal(n))}</b><span>${esc(label)}</span></li>`).join("");
  }

  function feitjes() {
    const { logs, getimed, dozen } = D;
    const f = [];
    const uren = som(logs.map((l) => l.sec || 0)) / 3600;
    f.push(`We hebben samen <b>${getal(Math.round(uren))} uur</b> gepuzzeld, alleen de keren met een tijd geteld. Dat is <b>${getal1(uren / 24)} dagen</b> non-stop.`);
    const stukjes = som(logs.map((l) => l.gelegd));
    f.push(`Alle <b>${getal(stukjes)}</b> stukjes die we ooit gelegd hebben, achter elkaar op een rij: <b>${getal1(stukjes * 0.018 / 1000)} kilometer</b>.`);

    const perPersoon = {};
    for (const l of logs) for (const m of l.makers) perPersoon[m] = (perPersoon[m] || 0) + l.gelegd;
    const [kampioen, kStukjes] = Object.entries(perPersoon).sort((x, y) => y[1] - x[1])[0] || [];
    // a JvH 1000 is about 68 × 48 cm: 0.33 m² per 1000 pieces; a table tennis table is 2.74 × 1.525 m
    if (kampioen) f.push(`${esc(kampioen)} heeft al <b>${getal(kStukjes)} stukjes</b> gelegd. Daarmee bedek je <b>${getal(Math.round(kStukjes * 0.000326 / 4.18))} tafeltennistafels</b>.`);

    const metDatum = logs.filter((l) => l.datum);
    const perMaand = [...groepeer(metDatum, (l) => l.datum.slice(0, 7))].sort((x, y) => y[1].length - x[1].length)[0];
    if (perMaand) {
      const [j, m] = perMaand[0].split("-");
      f.push(`De drukste puzzelmaand was <b>${MAANDEN[m - 1]} ${j}</b>, met ${perMaand[1].length} puzzels.`);
    }
    const perDag = [...groepeer(metDatum, (l) => l.datum)].sort((x, y) => y[1].length - x[1].length)[0];
    if (perDag && perDag[1].length > 1) f.push(`Op <b>${datum(perDag[0])}</b> legden we ${perDag[1].length} puzzels op één dag.`);

    // longest run of days in a row with at least one puzzle
    const dagen = [...new Set(metDatum.map((l) => l.datum))].sort().map((x) => Date.parse(x) / 864e5);
    let reeks = 1, beste = 1, eind = dagen[0];
    for (let i = 1; i < dagen.length; i++) {
      reeks = Math.round(dagen[i] - dagen[i - 1]) === 1 ? reeks + 1 : 1;
      if (reeks > beste) { beste = reeks; eind = dagen[i]; }
    }
    if (beste > 1) f.push(`De langste reeks: <b>${beste} dagen achter elkaar</b> een puzzel gelegd, tot en met ${datum(new Date(eind * 864e5).toISOString().slice(0, 10))}.`);

    const weekdag = [...groepeer(metDatum, (l) => new Date(l.datum).getUTCDay())].sort((x, y) => y[1].length - x[1].length)[0];
    if (weekdag) f.push(`Onze favoriete puzzeldag is de <b>${DAGEN[weekdag[0]]}</b>: ${weekdag[1].length} van de ${metDatum.length} puzzels.`);

    // the biggest improvement of one team on one version, first time against the last
    let verbetering = null;
    for (const lijst of groepeer(getimed.filter((l) => l.datum), (l) => `${l.versie}#${l.team}`).values()) {
      if (lijst.length < 2) continue;
      lijst.sort((x, y) => x.datum.localeCompare(y.datum));
      const winst = lijst[0].sec - lijst[lijst.length - 1].sec;
      if (!verbetering || winst > verbetering.winst) verbetering = { winst, eerst: lijst[0], laatst: lijst[lijst.length - 1] };
    }
    if (verbetering && verbetering.winst > 0) {
      const { eerst, laatst } = verbetering;
      f.push(`De grootste verbetering: ${esc(wie(eerst.makers))} legden <i>${esc(naam(eerst.a))}</i> (${eerst.stukjes}) eerst in ${tijd(eerst.sec)} en later in ${tijd(laatst.sec)}: <b>${woorden(verbetering.winst)} sneller</b>.`);
    }

    // fastest ever per size (sizes with at least 5 timed logs; expert 500 apart from the normal 500)
    for (const [, lijst] of groepeer(getimed, (l) => l.maat)) {
      if (lijst.length < 5) continue;
      const s = lijst.reduce((x, y) => (y.sec < x.sec ? y : x));
      f.push(`De snelste ${window.PZR.maatNaam(s)} ooit: <b>${tijd(s.sec)}</b> door ${esc(wie(s.makers))}, met <i>${window.PZR.puzzelKnop(s)}</i>.`);
    }
    const langst = getimed.reduce((x, y) => (!x || y.sec > x.sec ? y : x), null);
    if (langst) f.push(`De langste puzzelsessie: <i>${esc(naam(langst.a))}</i> (${getal(langst.stukjes)}) door ${esc(wie(langst.makers))}, in <b>${tijd(langst.sec)}</b>.`);
    const oudste = dozen.map((e) => D.afb[e.afbeelding]).filter((a) => a && a.jaar).sort((x, y) => x.jaar - y.jaar)[0];
    if (oudste) f.push(`De oudste tekening in de kast: <i>${esc(naam(oudste))}</i>, uit <b>${oudste.jaar}</b>.`);

    let i = Math.floor(Math.random() * f.length);
    const toon = () => { $("feitje").innerHTML = f[i % f.length]; };
    $("nog-feitje").addEventListener("click", () => {
      i += 1;
      toon();
      // roll the die once more (restart the animation)
      const d = $("nog-feitje").querySelector(".dobbelsteen");
      d.classList.remove("rol");
      void d.offsetWidth;
      d.classList.add("rol");
    });
    toon();
  }

  // ---------------------------------------------------------------- per year, per person, collection, most done

  function perJaar() {
    const g = groepeer(D.logs, (l) => (l.datum ? l.datum.slice(0, 4) : "zonder datum"));
    const rijen = [...g].sort((x, y) => x[0].localeCompare(y[0]));
    const max = Math.max(...rijen.map(([, ls]) => ls.length));
    $("per-jaar").innerHTML = rijen.map(([j, ls]) => {
      const st = som(ls.map((l) => l.gelegd));
      return `<div class="balk" title="${esc(j)}: ${ls.length} puzzels, ${getal(st)} stukjes"><span class="balk-label">${esc(j === "zonder datum" ? "Zonder datum" : j)}</span>`
        + `<span class="balk-spoor"><span class="balk-vul" style="width:${(ls.length / max) * 100}%"></span></span>`
        + `<span class="balk-getal"><b>${ls.length}</b> <small>${getal(st)} stukjes</small></span></div>`;
    }).join("");
  }

  // the first column is text, the rest numbers (right-aligned, on one line), except the columns in `tekst`
  const tabel = (kop, rijen, voet = "", tekst = [0]) => {
    const cl = (i) => (tekst.includes(i) ? "" : ' class="num"');
    return `<thead><tr>${kop.map((k, i) => `<th${cl(i)}>${k}</th>`).join("")}</tr></thead>`
      + `<tbody>${rijen.map((r) => `<tr>${r.map((c, i) => `<td${cl(i)}>${c}</td>`).join("")}</tr>`).join("")}</tbody>`
      + (voet ? `<tfoot><tr>${voet.map((c, i) => `<td${cl(i)}>${c}</td>`).join("")}</tr></tfoot>` : "");
  };

  // per person, all time or in one year (logs without a date only count for all time)
  function perPersoon() {
    const jaren = [...new Set(D.logs.map((l) => (l.datum || "").slice(0, 4)).filter(Boolean))].sort().reverse();
    let jaar = "";
    try { jaar = localStorage.getItem(JAAR_KEY) || ""; } catch (e) { /* private window */ }
    if (!jaren.includes(jaar)) jaar = "";
    const rijenVan = (j) => {
      const p = {};
      for (const l of D.logs) {
        if (j && !(l.datum || "").startsWith(j)) continue;
        for (const m of l.makers) {
          const x = (p[m] ||= { n: 0, stukjes: 0, sec: 0, solo: 0 });
          x.n += 1;
          x.stukjes += l.gelegd;
          x.sec += l.sec || 0;
          if (window.PZR.solo(l)) x.solo += 1;
        }
      }
      return Object.entries(p).sort((x, y) => y[1].n - x[1].n || y[1].stukjes - x[1].stukjes || x[0].localeCompare(y[0], "nl"))
        .map(([m, x]) => [window.PZR.mens(m), getal(x.n), getal(x.solo), getal(x.stukjes), `${getal(Math.round(x.sec / 3600))} u`]);
    };
    // the top PERSONEN, the rest behind "Toon alle"; the last JAREN years, older ones behind "Meer jaren"
    let alle = false;
    let oud = jaren.indexOf(jaar) >= JAREN;
    const teken = () => {
      const rijen = rijenVan(jaar);
      const toon = oud ? jaren : jaren.slice(0, JAREN);
      $("persoon-jaar").innerHTML = ["", ...toon].map((j) =>
        `<button type="button" class="chip" data-jaar="${j}" aria-pressed="${j === jaar}">${j || "Alle jaren"}</button>`).join("")
        + (jaren.length > JAREN ? `<button type="button" class="chip meer" id="meer-jaren" aria-expanded="${oud}">${oud ? "Minder ▴" : "Meer ▾"}</button>` : "");
      $("persoon-jaar").classList.toggle("open", oud);
      $("per-persoon").innerHTML = tabel(["Naam", "Puzzels", "Solo", "Stukjes", "Puzzeltijd"], alle ? rijen : rijen.slice(0, PERSONEN));
      $("persoon-meer").hidden = rijen.length <= PERSONEN;
      $("persoon-meer").textContent = alle ? "Minder tonen" : `Toon alle ${rijen.length} puzzelaars`;
    };
    $("persoon-jaar").addEventListener("click", (ev) => {
      if (ev.target.closest("#meer-jaren")) {
        oud = !oud;
        return teken();
      }
      const b = ev.target.closest(".chip[data-jaar]");
      if (!b) return;
      jaar = b.dataset.jaar;
      try { jaar ? localStorage.setItem(JAAR_KEY, jaar) : localStorage.removeItem(JAAR_KEY); } catch (e) { /* ignore */ }
      teken();
    });
    $("persoon-meer").addEventListener("click", () => { alle = !alle; teken(); });
    teken();
  }

  function collectie() {
    const o = {};
    for (const e of D.dozen) for (const n of e.eigenaren) {
      const x = (o[n] ||= { n: 0, stukjes: 0 });
      x.n += 1;
      x.stukjes += e.stukjes || 0;
    }
    $("per-eigenaar").innerHTML = tabel(["Eigenaar", "Dozen", "Stukjes"],
      Object.entries(o).sort((x, y) => y[1].n - x[1].n).map(([n, x]) => [esc(n), getal(x.n), getal(x.stukjes)]),
      ["Samen", getal(D.dozen.length), getal(som(D.dozen.map((e) => e.stukjes || 0)))]);

    // per size; an expert 500 is its own row
    const R = window.PZR, doosMaat = (e) => ({ stukjes: e.stukjes, expert: R.isExpert(D.afb[e.afbeelding], e.stukjes) });
    const sleutel = (x) => `${x.stukjes}${x.expert ? "e" : ""}`;
    const maten = [...new Map(D.dozen.map(doosMaat).concat(D.logs).filter((x) => x.stukjes).map((x) => [sleutel(x), { stukjes: x.stukjes, expert: x.expert }])).values()].sort(R.opMaat);
    $("per-stukjes").innerHTML = tabel(["Stukjes", "Dozen", "Gelegd", "Snelste"], maten.map((m) => {
      const k = sleutel(m);
      const t = D.getimed.filter((l) => l.maat === k);
      const snel = t.length ? t.reduce((x, y) => (y.sec < x.sec ? y : x)) : null;
      return [esc(R.maatNaam(m)), getal(D.dozen.filter((e) => sleutel(doosMaat(e)) === k).length), getal(D.logs.filter((l) => l.maat === k).length),
        snel ? `<span title="${esc(wie(snel.makers))}, ${esc(naam(snel.a))}">${tijd(snel.sec)}</span>` : "–"];
    }));
  }

  // the last puzzles done: by date, and on the same date the one logged last first
  // the record wall: per piece count the fastest time per group size; the most done piece counts first,
  // the rest behind "Meer aantallen stukjes"
  const REC_VAAK = 5; // timed logs a piece count needs to be shown at once
  function records() {
    const lijst = window.PZR.records(D);
    const aantal = {};
    for (const l of D.getimed) aantal[l.maat] = (aantal[l.maat] || 0) + 1;
    const maten = [...new Set(lijst.map((r) => r.maat))];
    const vaak = maten.filter((s) => aantal[s] >= REC_VAAK);
    const naamGroep = Object.fromEntries(window.PZR.GROEPEN);
    let alle = false;
    const teken = () => {
      $("records").innerHTML = (alle ? maten : vaak).map((s) => `<div class="rec-blok"><h3>${getal(parseInt(s, 10))} stukjes${s.endsWith("e") ? ' <span class="expert-tag">expert</span>' : ""}</h3><ul class="rec-lijst">`
        + lijst.filter((r) => r.maat === s).map(({ groep, log: l }) => `<li><span class="rec-groep">${naamGroep[groep]}</span>`
          + `<span class="rec-tijd">${tijd(l.sec)}</span><span class="rec-wie">${window.PZR.mensen(l.makers)}`
          + `<small class="muted">${window.PZR.puzzelKnop(l, true)}${l.datum ? ` · <span class="nw">sinds ${datum(l.datum)}</span>` : ""}</small></span></li>`).join("")
        + "</ul></div>").join("")
        + (maten.length > vaak.length ? `<button type="button" class="link-btn" id="rec-meer">${alle ? "Minder tonen" : `Meer aantallen stukjes (${maten.length - vaak.length})`}</button>` : "");
    };
    $("records").addEventListener("click", (ev) => { if (ev.target.id === "rec-meer") { alle = !alle; teken(); } });
    teken();
  }

  // the Mensen tab: a card per person who did a puzzle, linking to their page (the top ones first)
  const KAARTJES = 8;
  function kaartjes() {
    const per = new Map();
    for (const l of D.logs) for (const m of l.makers) {
      if (!per.has(m)) per.set(m, []);
      per.get(m).push(l);
    }
    const lijst = [...per].map(([m, ls]) => ({ m, n: ls.length, w: window.PZR.weekreeks(ls) }))
      .sort((x, y) => y.n - x.n || x.m.localeCompare(y.m, "nl"));
    let alle = false;
    const teken = () => {
      $("kaartjes").innerHTML = (alle ? lijst : lijst.slice(0, KAARTJES)).map(({ m, n, w }) =>
        `<li><a class="kaartje" href="/persoon/?naam=${encodeURIComponent(m)}"><span class="kaartje-kop"><b>${esc(m)}</b>`
        + (w.huidig ? `<span class="vlam" title="Weekreeks: ${w.huidig} ${w.huidig === 1 ? "week" : "weken"} op rij">🔥 ${w.huidig}</span>` : "")
        + `</span><span class="muted">${getal(n)} ${n === 1 ? "puzzel" : "puzzels"}</span></a></li>`).join("");
      $("kaartjes-meer").hidden = lijst.length <= KAARTJES;
      $("kaartjes-meer").textContent = alle ? "Minder tonen" : `Alle puzzelaars (${lijst.length})`;
    };
    $("kaartjes-meer").addEventListener("click", () => { alle = !alle; teken(); });
    teken();
  }

  function laatst() {
    const nr = (l) => Number(String(l.id).replace(/\D/g, "")) || 0;
    const ls = D.logs.filter((l) => l.datum && l.a).sort((x, y) => y.datum.localeCompare(x.datum) || nr(y) - nr(x));
    // the name opens the puzzle with all its times
    const rij = (l) => [
      window.PZR.puzzelKnop(l)
        + `<small class="muted">${l.stukjes ? `${getal(l.stukjes)} stukjes${l.expert ? " expert" : ""}` : "onbekend aantal stukjes"}</small>`,
      window.PZR.mensen(l.makers, l.anderen), l.sec != null ? tijd(l.sec) : '<span class="muted">geen tijd</span>', datum(l.datum)];
    let n = location.hash === LAATST_HASH ? LAATST_STAP : LAATST_KORT;
    const volgende = () => (Math.floor(n / LAATST_STAP) + 1) * LAATST_STAP;
    const teken = () => {
      $("laatst").innerHTML = tabel(["Puzzel", "Wie", "Tijd", "Datum"], ls.slice(0, n).map(rij), "", [0, 1]);
      $("laatst-meer").hidden = n >= ls.length;
      $("laatst-meer").textContent = `Toon nog ${Math.min(volgende(), ls.length) - n}`;
      $("laatst-minder").hidden = n <= LAATST_KORT;
    };
    $("laatst-meer").addEventListener("click", () => { n = volgende(); teken(); });
    $("laatst-minder").addEventListener("click", () => {
      n = LAATST_KORT;
      teken();
      // after a long list the heading is above the screen: go back to it
      if ($("laatst-gemaakt").getBoundingClientRect().top < 0) $("laatst-gemaakt").scrollIntoView();
    });
    teken();
  }

  // opened from a push message (?puzzel=<log id>, or "laatste" = the last one entered): that puzzle with all its times
  function vanMelding() {
    const id = new URLSearchParams(location.search).get("puzzel");
    if (!id) return;
    history.replaceState(null, "", location.pathname + location.hash); // so a reload does not open it again
    window.PZR.vanLog(D, id);
  }

  // "Up-to-date blijven": a push message on this device when a puzzle is logged
  async function meldingen() {
    const M = PZ.meldingen;
    const DICHT = "pz-meldingen-dicht"; // closed with the ×: then only the bell next to the heading opens it
    let dicht = false;
    try { dicht = localStorage.getItem(DICHT) === "1"; } catch (e) { /* private window */ }
    const toon = (open) => {
      dicht = !open;
      try { dicht ? localStorage.setItem(DICHT, "1") : localStorage.removeItem(DICHT); } catch (e) { /* ignore */ }
      $("meldingen").hidden = dicht;
      $("bel").setAttribute("aria-expanded", String(!dicht));
    };
    $("bel").addEventListener("click", () => toon(dicht));
    $("meld-sluit").addEventListener("click", () => toon(false));
    const teken = async () => {
      $("meldingen").hidden = dicht;
      $("bel").hidden = false;
      $("bel").setAttribute("aria-expanded", String(!dicht));
      $("meld-fout").textContent = "";
      const knop = $("meld-knop");
      if (!M.kan()) {
        $("meld-tekst").textContent = M.iphoneZonderApp()
          ? "Op de iPhone kan dat als je Puzzullu op je beginscherm zet (in Safari via Deel en dan Zet op beginscherm). Open hem daarna vanaf je beginscherm."
          : "Deze browser kan geen meldingen ontvangen.";
        knop.hidden = true;
        return;
      }
      const aan = await M.isAan("logs").catch(() => false);
      // on: a yellow bell; off: a crossed-out bell
      $("bel").classList.toggle("aan", aan);
      $("bel").textContent = aan ? "🔔" : "🔕";
      $("bel").title = aan ? "Meldingen staan aan" : "Meldingen staan uit";
      knop.hidden = false;
      knop.classList.toggle("tweede", aan);
      if (aan) {
        $("meld-tekst").textContent = "Op dit apparaat krijg je een melding als er een nieuwe puzzel is gelegd.";
        knop.textContent = "Meldingen uitzetten";
      } else if (M.geblokkeerd()) {
        $("meld-tekst").textContent = "Meldingen van Puzzullu zijn geblokkeerd in de instellingen van je browser. Zet ze daar eerst weer aan.";
        knop.hidden = true;
      } else {
        $("meld-tekst").textContent = "Krijg een melding op dit apparaat als er een nieuwe puzzel is gelegd.";
        knop.textContent = "🔔 Meldingen aan";
      }
    };
    $("meld-knop").addEventListener("click", async () => {
      const knop = $("meld-knop");
      knop.disabled = true;
      try {
        (await M.isAan("logs")) ? await M.uit("logs") : await M.aan("logs");
      } catch (e) {
        await teken();
        $("meld-fout").textContent = e.message || "Dat lukte niet.";
        knop.disabled = false;
        return;
      }
      knop.disabled = false;
      await teken();
    });
    await teken();
    // on this device it is on: make sure the server knows it too (e.g. after a sign-up the server missed)
    M.opnieuw().catch(() => {});
  }

  function meest() {
    const versies = [...groepeer(D.logs.filter((l) => l.a), (l) => l.versie)].sort((x, y) => y[1].length - x[1].length).slice(0, 10);
    $("meest").innerHTML = versies.map(([, ls]) =>
      `<li><span><b>${window.PZR.puzzelKnop(ls[0])}</b> <span class="muted">${getal(ls[0].stukjes)} stukjes</span></span><span class="num">${ls.length}×</span></li>`).join("");
    const gefilmd = D.logs.filter((l) => l.gefilmd || l.video);
    const met = gefilmd.filter((l) => l.video).length;
    $("videos").textContent = `${gefilmd.length} keer gefilmd: ${met} met een video op YouTube, ${gefilmd.length - met} wachten nog op een link.`;
  }

  // ---------------------------------------------------------------- comparing a person or team

  function teams() {
    const g = [...groepeer(D.getimed, (l) => l.team)].filter(([, ls]) => ls.length >= MIN_TEAM)
      .sort((x, y) => y[1].length - x[1].length);
    const sel = $("team");
    sel.innerHTML = g.map(([k, ls]) => `<option value="${esc(k)}">${esc(wie(ls[0].makers))}${ls[0].makers.length === 1 ? " (solo)" : ""} · ${ls.length}×</option>`).join("");
    let bewaard = "";
    try { bewaard = localStorage.getItem(TEAM_KEY) || ""; } catch (e) { /* private window */ }
    if (g.some(([k]) => k === bewaard)) sel.value = bewaard;
    sel.addEventListener("change", () => {
      try { localStorage.setItem(TEAM_KEY, sel.value); } catch (e) { /* ignore */ }
      vergelijk(sel.value);
    });
    if (g.length) vergelijk(sel.value);
  }

  let maat = 1000;
  try { maat = Number(localStorage.getItem(MAAT_KEY)) || 1000; } catch (e) { /* private window */ }
  if (!MATEN.includes(maat)) maat = 1000;
  let eigen = [];

  function vergelijk(team) {
    eigen = D.getimed.filter((l) => l.team === team);
    progressie();
    tegen(eigen, eigen[0].makers);
  }

  $("progressie").addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip[data-maat]");
    if (!b) return;
    maat = Number(b.dataset.maat);
    try { localStorage.setItem(MAAT_KEY, maat); } catch (e) { /* ignore */ }
    progressie();
  });

  // time against date on 500 or 1000 pieces, with a smooth trend line
  function progressie() {
    const makers = eigen[0].makers;
    // expert puzzles are much harder: they would spoil the trend on 500
    const ls = eigen.filter((l) => l.stukjes === maat && !l.expert && l.datum).sort((x, y) => x.datum.localeCompare(y.datum));
    const kop = `<div class="row grafiek-kop"><h3>Op ${maat} stukjes${maat === 500 ? ' <small class="muted">zonder expert</small>' : ""}</h3><div class="chips" role="group" aria-label="Aantal stukjes">`
      + MATEN.map((m) => `<button type="button" class="chip" data-maat="${m}" aria-pressed="${m === maat}">${m}</button>`).join("") + "</div></div>";
    if (ls.length < MIN_TREND) {
      $("progressie").innerHTML = `${kop}<p class="muted">${esc(wie(makers))} ${makers.length === 1 ? "heeft" : "hebben"} ${ls.length ? `pas ${ls.length} keer` : "nog geen"} ${maat} stukjes${maat === 500 ? " (geen expert)" : ""} met tijd en datum gelegd. Voor een trend zijn er minstens ${MIN_TREND} nodig.</p>`;
      return;
    }
    const k = Math.min(5, Math.floor(ls.length / 2));
    const gem = (xs) => som(xs.map((l) => l.sec)) / xs.length;
    const voor = gem(ls.slice(0, k)), na = gem(ls.slice(-k));
    const jaar = ls[0].datum.slice(0, 4);
    const conclusie = Math.abs(voor - na) < 60
      ? `${esc(wie(makers))} ${zijn(makers)} sinds ${jaar} ongeveer even snel gebleven.`
      : `${esc(wie(makers))} ${zijn(makers)} sinds ${jaar} gemiddeld <b>${woorden(voor - na)} ${na < voor ? "sneller" : "langzamer"}</b> geworden.`;
    $("progressie").innerHTML = `${kop}<p>${conclusie} <span class="muted">De eerste ${k} keer gemiddeld ${tijd(Math.round(voor))}, de laatste ${k} keer ${tijd(Math.round(na))}.</span></p>`
      + grafiek(ls) + `<p class="legenda muted"><span class="stip"></span> één keer gelegd <span class="lijntje"></span> trendlijn</p>`;
  }

  // a smooth trend: at each of many points in time the average of all times, the nearer in time the heavier
  // (a Gaussian bell a fifth of the whole period wide). It has no corners and never leaves the range of the times.
  function trendlijn(xs, ys, stappen = 80) {
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const h = Math.max((x1 - x0) / 5, 14 * 864e5);
    return Array.from({ length: stappen + 1 }, (_, i) => {
      const t = x0 + ((x1 - x0) * i) / stappen;
      let sw = 0, sy = 0;
      xs.forEach((x, j) => {
        const w = Math.exp(-(((x - t) / h) ** 2) / 2);
        sw += w;
        sy += w * ys[j];
      });
      return [t, sy / sw];
    });
  }

  function grafiek(ls) {
    const B = 640, H = 240, L = 48, R = 12, T = 12, O = 28;
    const xs = ls.map((l) => Date.parse(l.datum));
    let x0 = Math.min(...xs), x1 = Math.max(...xs);
    if (x1 - x0 < 864e5 * 30) { x0 -= 864e5 * 15; x1 += 864e5 * 15; }
    const secs = ls.map((l) => l.sec);
    const stap = [300, 600, 900, 1800, 3600, 7200].find((s) => (Math.max(...secs) - Math.min(...secs)) / s <= 5) || 7200;
    const y0 = Math.floor(Math.min(...secs) / stap) * stap, y1 = Math.ceil(Math.max(...secs) / stap) * stap || stap;
    const px = (t) => L + ((t - x0) / (x1 - x0)) * (B - L - R);
    const py = (s) => T + (1 - (s - y0) / (y1 - y0 || 1)) * (H - T - O);
    let svg = "";
    for (let s = y0; s <= y1; s += stap) {
      svg += `<line class="raster" x1="${L}" x2="${B - R}" y1="${py(s)}" y2="${py(s)}"/><text class="as" x="${L - 6}" y="${py(s) + 4}" text-anchor="end">${tijd(s).slice(0, -3)}</text>`;
    }
    // ticks on month starts, at most about 6
    const start = new Date(x0), maanden = (new Date(x1).getUTCFullYear() - start.getUTCFullYear()) * 12 + new Date(x1).getUTCMonth() - start.getUTCMonth();
    const elke = [1, 2, 3, 6, 12, 24].find((m) => maanden / m <= 6) || 24;
    for (let m = 1; m <= maanden + 1; m++) {
      const d = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1);
      const dt = new Date(d);
      if (d > x1 || (dt.getUTCFullYear() * 12 + dt.getUTCMonth()) % elke) continue;
      const label = elke >= 12 ? dt.getUTCFullYear() : `${MAANDEN[dt.getUTCMonth()].slice(0, 3)} '${String(dt.getUTCFullYear()).slice(2)}`;
      svg += `<text class="as" x="${px(d)}" y="${H - 8}" text-anchor="middle">${label}</text>`;
    }
    const trend = trendlijn(xs, secs).map(([t, s]) => `${px(t).toFixed(1)},${py(s).toFixed(1)}`);
    svg += `<polyline class="trend" points="${trend.join(" ")}"/>`;
    svg += ls.map((l, i) => `<circle class="punt" cx="${px(xs[i]).toFixed(1)}" cy="${py(l.sec).toFixed(1)}" r="5"><title>${tijd(l.sec)} · ${esc(naam(l.a))} · ${datum(l.datum)}</title></circle>`).join("");
    return `<svg class="grafiek" viewBox="0 0 ${B} ${H}" role="img" aria-label="Tijden op ${ls[0].stukjes} stukjes door de tijd">${svg}</svg>`;
  }

  // against every other team of the same size, on the versions both did: best time against best time
  function tegen(eigen, makers) {
    const best = (ls) => {
      const b = {};
      for (const l of ls) if (!b[l.versie] || l.sec < b[l.versie].sec) b[l.versie] = l;
      return b;
    };
    const mijn = best(eigen);
    const anderen = groepeer(D.getimed.filter((l) => l.makers.length === makers.length && l.team !== eigen[0].team), (l) => l.team);
    const rijen = [];
    for (const ls of anderen.values()) {
      const hun = best(ls);
      const samen = Object.keys(mijn).filter((v) => hun[v]).map((v) => ({ mijn: mijn[v], hun: hun[v] }));
      if (!samen.length) continue;
      // geometric mean of the time ratios, so one long puzzle does not weigh more than a short one
      const r = Math.exp(som(samen.map((x) => Math.log(x.mijn.sec / x.hun.sec))) / samen.length);
      rijen.push({ makers: ls[0].makers, samen, r });
    }
    rijen.sort((x, y) => y.samen.length - x.samen.length || x.r - y.r);
    const soort = { 1: "andere puzzelaars solo", 2: "andere duo's", 3: "andere groepjes van drie", 4: "andere teams van vier" }[makers.length] || `andere groepen van ${makers.length}`;
    if (!rijen.length) {
      $("tegen").innerHTML = `<h3>Tegen ${soort}</h3><p class="muted">Nog geen puzzels die ${esc(wie(makers))} en ${soort} allebei met tijd gelegd hebben.</p>`;
      return;
    }
    $("tegen").innerHTML = `<h3>Tegen ${soort}</h3><ul class="tegen">` + rijen.map(({ makers: m, samen, r }) => {
      const pct = Math.round(Math.abs(1 - r) * 100);
      const oordeel = pct < 1 ? "ongeveer even snel" : `gemiddeld <b>${pct}% ${r < 1 ? "sneller" : "langzamer"}</b>`;
      return `<li><details><summary>Tegen <b>${esc(wie(m))}</b>: ${oordeel} <span class="muted">(${samen.length} ${samen.length === 1 ? "puzzel" : "puzzels"})</span></summary><ul class="duel">`
        + samen.sort((x, y) => (x.mijn.sec - x.hun.sec) - (y.mijn.sec - y.hun.sec)).map(({ mijn: a, hun: b }) => {
          const v = a.sec - b.sec;
          return `<li><span>${esc(naam(a.a))} <span class="muted">${getal(a.stukjes)}</span></span><span class="num">${tijd(a.sec)} – ${tijd(b.sec)}</span>`
            + `<span class="num ${v < 0 ? "plus" : v > 0 ? "min" : ""}">${v ? `${v < 0 ? "−" : "+"}${tijd(Math.abs(v))}` : "gelijk"}</span></li>`;
        }).join("") + "</ul></details></li>";
    }).join("") + "</ul>";
  }

  // ---------------------------------------------------------------- versions done often

  function vaak() {
    const g = [...groepeer(D.getimed.filter((l) => l.a), (l) => l.versie)].filter(([, ls]) => ls.length >= VAAK_MIN)
      .sort((x, y) => y[1].length - x[1].length || naam(x[1][0].a).localeCompare(naam(y[1][0].a), "nl"));
    let alle = false;
    const teken = () => {
      $("vaak").innerHTML = (alle ? g : g.slice(0, VAAK_TOON)).map(([, ls]) => {
        const snel = [...ls].sort((x, y) => x.sec - y.sec);
        const opDatum = ls.filter((l) => l.datum).sort((x, y) => x.datum.localeCompare(y.datum));
        const [eerst, laatst] = [opDatum[0], opDatum[opDatum.length - 1]];
        let zin = `Tussen de snelste en de langzaamste zit ${woorden(snel[snel.length - 1].sec - snel[0].sec)}.`;
        if (eerst && laatst && eerst !== laatst) {
          const v = eerst.sec - laatst.sec;
          zin += ` De eerste keer ${tijd(eerst.sec)} (${esc(wie(eerst.makers))}), de laatste keer ${tijd(laatst.sec)} (${esc(wie(laatst.makers))}): `
            + (Math.abs(v) < 60 ? "ongeveer even snel." : `${woorden(v)} ${v > 0 ? "sneller" : "langzamer"}.`);
        }
        return `<li><details><summary><b>${window.PZR.puzzelKnop(ls[0])}</b> <span class="muted">${getal(ls[0].stukjes)} stukjes · ${ls.length}× · snelste ${tijd(snel[0].sec)} (${esc(wie(snel[0].makers))})</span></summary>`
          + `<ul class="duel">${snel.map((l) => `<li><span class="num">${tijd(l.sec)}</span><span>${esc(wie(l.makers))}</span><span class="muted num">${datum(l.datum)}</span></li>`).join("")}</ul>`
          + `<p class="muted klein">${zin}</p></details></li>`;
      }).join("");
      $("vaak-meer").hidden = g.length <= VAAK_TOON;
      $("vaak-meer").textContent = alle ? "Minder tonen" : `Toon alle ${g.length}`;
    };
    $("vaak-meer").addEventListener("click", () => { alle = !alle; teken(); });
    teken();
  }

  // ---------------------------------------------------------------- the NK

  function nk() {
    const gedaan = [], nog = [];
    for (const n of D.nk) {
      const grootte = NK_GROOTTE[n.categorie];
      const ons = D.getimed.filter((l) => l.e.afbeelding === n.afbeelding && l.stukjes === n.stukjes && l.makers.length === grootte);
      if (ons.length) gedaan.push({ n, best: ons.reduce((x, y) => (y.sec < x.sec ? y : x)) });
      else nog.push(n);
    }
    gedaan.sort((x, y) => (x.best.sec - x.n.sec) - (y.best.sec - y.n.sec));
    const sneller = gedaan.filter((x) => x.best.sec < x.n.sec).length;
    $("nk-kop").innerHTML = gedaan.length
      ? `We legden <b>${gedaan.length}</b> NK-puzzels zoals op het NK, en waren <b>${sneller}</b> keer sneller dan de winnaar.`
      : "We hebben nog geen NK-puzzel gelegd zoals op het NK.";
    const inKast = (n) => D.dozen.some((e) => e.afbeelding === n.afbeelding && e.stukjes === n.stukjes);
    nog.sort((x, y) => inKast(y) - inKast(x) || x.jaar - y.jaar);

    const nkNaam = (n) => (D.afb[n.afbeelding] ? naam(D.afb[n.afbeelding]) : n.puzzel);
    // lowercase without accents, so "cafe" also finds "Café"
    const vouw = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    // all names of an NK puzzle: as on the NK, English, Dutch and other editions
    const zoektekst = (n) => {
      const a = D.afb[n.afbeelding] || {};
      return vouw([n.puzzel, a.en, a.nl, ...(a.namen || [])].join(" "));
    };

    let doorZoeken = false; // the second list was opened by a search: close it again afterwards

    function teken() {
      const q = vouw($("nk-zoek").value.trim());
      const past = (n) => !q || zoektekst(n).includes(q);
      const rijen = gedaan.filter((x) => past(x.n)), rest = nog.filter(past);
      $("nk").innerHTML = rijen.length ? tabel(["Puzzel", "Winnaar", "Wij", "Verschil"], rijen.map(({ n, best }) => {
        const v = best.sec - n.sec;
        return [`${esc(nkNaam(n))}<small class="muted">NK ${n.jaar}, ${esc(n.ronde)}, ${esc(n.categorie)}</small>`,
          tijd(n.sec), `${tijd(best.sec)}<small class="muted">${window.PZR.mensen(best.makers)}</small>${best.datum ? `<small class="muted">${datum(best.datum)}</small>` : ""}`,
          `<span class="${v < 0 ? "plus" : "min"}">${v < 0 ? "−" : "+"}${tijd(Math.abs(v))}</span>`];
      })) : "";
      $("nk-nog-kop").textContent = `NK-puzzels die we nog niet zo gelegd hebben (${q ? `${rest.length} van ${nog.length}` : nog.length})`;
      $("nk-nog").innerHTML = rest.map((n) => `<li>${esc(nkNaam(n))} <span class="muted">NK ${n.jaar}, ${esc(n.ronde)}, ${esc(n.categorie)}, winnaar ${tijd(n.sec)}${inKast(n) ? " · staat in de kast" : ""}</span></li>`).join("");
      // while searching, hits in the second list must not stay hidden
      if (q) { $("nk-nog-blok").open = rest.length > 0; doorZoeken = true; }
      else if (doorZoeken) { $("nk-nog-blok").open = false; doorZoeken = false; }
      $("nk-nog-blok").hidden = !!q && !rest.length;
      $("nk-geen").textContent = q && !rijen.length && !rest.length ? "Geen NK-puzzel gevonden met die naam." : "";
    }
    $("nk-zoek").addEventListener("input", teken);
    teken();
  }

  // ---------------------------------------------------------------- tabs: Algemeen, Records, Mensen, Vergelijken, NK & collectie
  // the tab is in the address (#records) so it can be linked to; the last one is remembered on this device

  const TAB_KEY = "pz-stats-tab";
  const knoppen = [...document.querySelectorAll(".stat-tabs [role=tab]")];
  function kiesTab(tab, bewaren = true) {
    if (!knoppen.some((b) => b.dataset.tab === tab)) tab = "algemeen";
    for (const b of knoppen) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    for (const p of document.querySelectorAll(".stats > .paneel")) p.hidden = p.id !== `tab-${tab}`;
    if (bewaren) {
      try { localStorage.setItem(TAB_KEY, tab); } catch (e) { /* private window */ }
      history.replaceState(null, "", `#${tab}`);
    }
  }
  for (const b of knoppen) b.addEventListener("click", () => kiesTab(b.dataset.tab));
  window.addEventListener("hashchange", () => kiesTab(location.hash.slice(1), false));
  let eersteTab = location.hash.slice(1);
  if (!eersteTab) try { eersteTab = localStorage.getItem(TAB_KEY) || ""; } catch (e) { /* private window */ }
  kiesTab(eersteTab, false);

  // ---------------------------------------------------------------- start

  data().then((d) => {
    D = voorbereiden(d);
    vanMelding();
    tegels();
    feitjes();
    laatst();
    meldingen();
    window.PZR.kalender($("kalender"), D.logs);
    records();
    perJaar();
    kaartjes();
    perPersoon();
    collectie();
    meest();
    teams();
    vaak();
    nk();
    // everything above the list has its height now
    if (location.hash === LAATST_HASH) $("laatst-gemaakt").scrollIntoView();
    const t = new Date(d.updated);
    $("updated").textContent =
      `Bijgewerkt uit de Sheet op ${t.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })} om ${t.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}.`;
  }).catch((e) => {
    console.error(e);
    $("tiles").innerHTML = '<li class="empty">De gegevens konden niet worden geladen. Probeer het over een paar minuten opnieuw.</li>';
  });
})();
