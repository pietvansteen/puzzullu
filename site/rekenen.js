/* Puzzullu — calculations shared by the statistics, the person page and the log page (window.PZR):
   data.json made ready for counting, and the calendar heatmap. Needs shared.js (window.PZ) first. */
(function () {
  "use strict";

  const { esc, datum, getal, tijd, sterren } = window.PZ;
  const MAAND = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  const DAG = ["zo", "ma", "di", "wo", "do", "vr", "za"];

  const naam = (a) => (a ? a.en || a.nl : "?");

  // Expert puzzles (the JvH Expert series, 500 pieces but much harder) are a size of their own: "maat" is the piece
  // count, plus "e" for an expert version ("500e"), shown as "500 expert". Records, the progress chart, averages and the
  // prediction keep them apart from the normal 500.
  const isExpert = (a, stukjes) => !!(a && Array.isArray(a.expert) && a.expert.includes(stukjes));
  const maatNaam = (x) => `${getal(x.stukjes)}${x.expert ? " expert" : ""}`;
  // sort sizes: by piece count, the expert version right after the normal one
  const opMaat = (x, y) => x.stukjes - y.stukjes || x.expert - y.expert;

  let huidig = null; // the last data made ready, for the puzzle pop-up

  // every log with its box (e), picture (a), piece count, size (maat), version, team and the pieces really laid
  // (minus known missing). A log with "anderen" (more people helped, nobody knows how many) counts as done, but its
  // time is never compared: it is not in getimed.
  function voorbereiden(d) {
    const afb = Object.fromEntries(d.afbeeldingen.map((a) => [a.id, a]));
    const ex = Object.fromEntries(d.exemplaren.map((e) => [e.id, e]));
    const logs = d.logs.map((l) => {
      const e = ex[l.exemplaar] || {};
      const stukjes = e.stukjes || 0, a = afb[e.afbeelding], expert = isExpert(a, stukjes);
      return { ...l, e, a, stukjes, expert, maat: `${stukjes}${expert ? "e" : ""}`, versie: `${e.afbeelding}|${stukjes}`, team: l.makers.join("|") + (l.anderen ? "|+" : ""),
        gelegd: Math.max(0, stukjes - (typeof l.missend === "number" ? l.missend : 0)) };
    });
    const getimed = logs.filter((l) => l.sec != null && l.stukjes && !l.anderen);
    const dozen = d.exemplaren.filter((e) => !e.weg && !e.extern);   // in our cupboards: not gone, not someone else's
    huidig = { ...d, afb, ex, logs, getimed, dozen };
    return huidig;
  }

  // a name that links to that person's page
  const mens = (m) => `<a class="mens" href="/persoon/?naam=${encodeURIComponent(m)}">${esc(m)}</a>`;
  // "Hanna", "Hanna & Igor", "Hanna, Igor & Simon", every name a link
  // with anderen: "Hanna, Igor, Simon en anderen"
  const mensen = (makers, anderen) => {
    const ls = makers.map(mens);
    if (anderen) return ls.length ? `${ls.join(", ")} en anderen` : "anderen";
    return ls.length < 2 ? ls.join("") : `${ls.slice(0, -1).join(", ")} & ${ls[ls.length - 1]}`;
  };

  // the same as plain text (not escaped), names with commas
  const namen = (l) => l.makers.join(", ") + (l.anderen ? " en anderen" : "");
  const solo = (l) => l.makers.length === 1 && !l.anderen;

  // ---------------------------------------------------------------- records
  // the fastest time per piece count and group size (Solo, Duo, Drie, Team = 4, 5 of meer); a tie goes to the first

  const GROEPEN = [[1, "Solo"], [2, "Duo"], [3, "Drie"], [4, "Team"], [5, "5 of meer"]];
  const groep = (l) => (l.anderen ? 5 : Math.min(l.makers.length, 5));

  function records(D) {
    const beste = new Map();
    for (const l of D.getimed) {
      const k = `${l.maat}|${groep(l)}`;
      const r = beste.get(k);
      if (!r || l.sec < r.sec || (l.sec === r.sec && (l.datum || "9") < (r.datum || "9"))) beste.set(k, l);
    }
    return [...beste].map(([k, l]) => ({ stukjes: l.stukjes, expert: l.expert, maat: l.maat, groep: groep(l), log: l }))
      .sort((x, y) => opMaat(x, y) || x.groep - y.groep);
  }

  // ---------------------------------------------------------------- week streak
  // A week (Monday to Sunday) counts when at least WEEK_STUKJES pieces were laid in it. The current streak still
  // runs while this week is not over yet; it breaks only after a Sunday without enough pieces.

  const WEEK_STUKJES = 1000;
  const dagNr = (iso) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
  const weekNr = (iso) => Math.floor((dagNr(iso) + 3) / 7); // 1-1-1970 was a Thursday: weeks start on Monday
  const vandaagIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  function weekreeks(logs, vandaag = vandaagIso()) {
    const perWeek = new Map();
    for (const l of logs) if (l.datum) perWeek.set(weekNr(l.datum), (perWeek.get(weekNr(l.datum)) || 0) + l.gelegd);
    const goed = [...perWeek].filter(([, n]) => n >= WEEK_STUKJES).map(([w]) => w).sort((x, y) => x - y);
    let langste = 0, reeks = 0, eind = null;
    goed.forEach((w, i) => {
      reeks = i && w - goed[i - 1] === 1 ? reeks + 1 : 1;
      if (reeks > langste) { langste = reeks; eind = w; }
    });
    const deze = weekNr(vandaag), set = new Set(goed);
    let huidig = 0;
    for (let w = set.has(deze) ? deze : deze - 1; set.has(w); w -= 1) huidig += 1;
    const dezeWeek = perWeek.get(deze) || 0;
    return { langste, huidig, dezeWeek, nodig: Math.max(0, WEEK_STUKJES - dezeWeek), gehaald: set.has(deze),
      langsteTot: eind == null ? null : new Date((eind * 7 + 3) * 864e5).toISOString().slice(0, 10) };
  }

  // ---------------------------------------------------------------- prediction
  // How long will these people take on this puzzle? From the times of exactly this team on this size (piece count,
  // expert apart), weighted towards their most recent ones (a Gaussian bell, VOORSPEL_DAGEN wide), corrected for
  // difficulty in two ways: per rating (how much slower or faster puzzles of that rating are, from all logs), and per
  // puzzle: how much slower or faster everyone was on this very puzzle than they usually are on this size (times with
  // as many people count fully, other group sizes half), pulled towards 0 when there are few such times (PUZZEL_DEMPING). A team needs at least 3 times on this size; an expert
  // puzzle without expert times uses the team's normal times plus how much longer expert puzzles take. The range is
  // 1.4 times the spread (at least 8% either way), so about two out of three times land in it.
  // Tested on all our earlier times (each time predicted from the ones before it): half within 10% of the prediction.

  const VOORSPEL_DAGEN = 60;
  const PUZZEL_DEMPING = 3;
  const VOORSPEL_MIN = 3;

  function ratingFactoren(D) {
    if (D._rating) return D._rating;
    const groep = new Map(), per = new Map();
    for (const l of D.getimed) {
      const k = `${l.maat}|${groep_(l)}`;
      if (!groep.has(k)) groep.set(k, []);
      groep.get(k).push(Math.log(l.sec));
    }
    const gem = (xs) => xs.reduce((n, x) => n + x, 0) / xs.length;
    const basis = new Map([...groep].map(([k, xs]) => [k, gem(xs)]));
    for (const l of D.getimed) {
      const r = (l.a && l.a.rating) || 0;
      if (!per.has(r)) per.set(r, []);
      per.get(r).push(Math.log(l.sec) - basis.get(`${l.maat}|${groep_(l)}`));
    }
    D._rating = new Map([...per].map(([r, xs]) => [r, xs.length >= 5 ? gem(xs) : 0]));
    // how much slower an expert 500 is than a normal 500 with as many people (for when there are no expert times yet)
    const extra = D.getimed.filter((l) => l.expert && basis.has(`${l.stukjes}|${groep_(l)}`))
      .map((l) => Math.log(l.sec) - basis.get(`${l.stukjes}|${groep_(l)}`));
    D._rating.expert = extra.length >= 3 ? gem(extra) : Math.log(1.4);
    return D._rating;
  }
  const groep_ = (l) => Math.min(l.makers.length, 5);

  // per size and group: every version's effect, how much slower or faster than usual the teams were on it. Times
  // with the same number of people count fully, other group sizes half (ANDERE_GROEP). {effect, zelf, ander}
  const ANDERE_GROEP = 0.5;
  function puzzelEffecten(D, maat, g, r) {
    D._effect = D._effect || new Map();
    const sleutel = `${maat}|${g}`;
    if (D._effect.has(sleutel)) return D._effect.get(sleutel);
    const ls = D.getimed.filter((l) => l.maat === maat), per = new Map(), som = new Map();
    for (const l of ls) per.set(l.team, (per.get(l.team) || []).concat(Math.log(l.sec) - r(l.a)));
    const gem = new Map([...per].map(([t, xs]) => [t, xs.reduce((n, x) => n + x, 0) / xs.length]));
    for (const l of ls) {
      const x = som.get(l.versie) || { s: 0, w: 0, zelf: 0, ander: 0 };
      const zelf = groep_(l) === g, w = zelf ? 1 : ANDERE_GROEP;
      x.s += w * (Math.log(l.sec) - r(l.a) - gem.get(l.team));
      x.w += w;
      x[zelf ? "zelf" : "ander"] += 1;
      som.set(l.versie, x);
    }
    const uit = { effect: new Map([...som].map(([v, x]) => [v, x.s / (x.w + PUZZEL_DEMPING)])), som };
    D._effect.set(sleutel, uit);
    return uit;
  }

  // makers: names; returns null (no piece count or nobody), {geen: true, n} (fewer than 3 times on this size), or
  // {sec, van, tot, n, puzzelZelf, puzzelAnder, expert, geschat}
  function voorspel(D, afbeelding, stukjes, makers) {
    if (!stukjes || !makers.length) return null;
    const f = ratingFactoren(D), r = (a) => f.get((a && a.rating) || 0) || 0;
    const team = [...makers].sort((x, y) => x.localeCompare(y, "nl")).join("|");
    const expert = isExpert(D.afb[afbeelding], stukjes);
    const vanTeam = (maat) => D.getimed.filter((l) => l.datum && l.maat === maat && l.team === team);
    let maat = `${stukjes}${expert ? "e" : ""}`, ls = vanTeam(maat), plus = 0;
    if (expert && ls.length < VOORSPEL_MIN && vanTeam(String(stukjes)).length >= VOORSPEL_MIN) {
      maat = String(stukjes);
      ls = vanTeam(maat);
      plus = f.expert;
    }
    if (ls.length < VOORSPEL_MIN) return { geen: true, n: ls.length, expert };
    const { effect, som: puzzelSom } = puzzelEffecten(D, maat, Math.min(makers.length, 5), r);
    const e = (l) => effect.get(l.versie) || 0;
    const nieuwst = Math.max(...ls.map((l) => dagNr(l.datum)));
    const ws = ls.map((l) => Math.exp(-0.5 * ((nieuwst - dagNr(l.datum)) / VOORSPEL_DAGEN) ** 2));
    const vs = ls.map((l) => Math.log(l.sec) - r(l.a) - e(l));
    const som = ws.reduce((n, w) => n + w, 0);
    const m = ws.reduce((n, w, i) => n + w * vs[i], 0) / som;
    const sd = 1.4 * Math.max(0.08, Math.sqrt(ws.reduce((n, w, i) => n + w * (vs[i] - m) ** 2, 0) / som));
    const versie = `${afbeelding}|${stukjes}`;
    const doel = m + r(D.afb[afbeelding]) + (plus ? plus : effect.get(versie) || 0);
    const rond = (x) => Math.round(x / 60) * 60;
    return { sec: rond(Math.exp(doel)), van: rond(Math.exp(doel - sd)), tot: rond(Math.exp(doel + sd)), n: ls.length,
      puzzelZelf: plus ? 0 : (puzzelSom.get(versie) || {}).zelf || 0, puzzelAnder: plus ? 0 : (puzzelSom.get(versie) || {}).ander || 0,
      expert, geschat: !!plus };
  }

  // "ongeveer 1:05 uur (tussen 0:58 en 1:12)", or "ongeveer 33 minuten (tussen 30 en 36)" under an hour
  function voorspelTekst(v) {
    const uur = v.tot >= 3600;
    const kort = (s) => (uur ? `${Math.floor(s / 3600)}:${String(Math.round(s / 60) % 60).padStart(2, "0")}` : `${Math.round(s / 60)}`);
    return `ongeveer <b>${kort(v.sec)} ${uur ? "uur" : "minuten"}</b> <span class="muted">(tussen ${kort(v.van)} en ${kort(v.tot)})</span>`;
  }

  // one line on how the prediction was made, or why there is none yet
  function voorspelUitleg(v, makers, stukjes) {
    const wie = makers.length === 1 ? esc(makers[0]) : "deze groep";
    const maat = `${getal(stukjes)} stukjes${v.expert && !v.geschat ? " (expert)" : ""}`;
    if (v.geen) {
      const nog = VOORSPEL_MIN - v.n;
      return `Nog geen voorspelling: ${wie} ${makers.length === 1 ? "heeft" : "heeft samen"} ${v.n ? `pas ${v.n} ${v.n === 1 ? "tijd" : "tijden"}` : "nog geen tijd"} op ${maat}. `
        + `Leg nog ${nog} keer ${maat}${makers.length === 1 ? " solo" : " met precies deze mensen"}, dan komt er een voorspelling.`;
    }
    return `Gerekend met ${v.n} tijden van ${wie}${makers.length === 1 ? " solo" : ""} op ${maat} (de recente tellen het zwaarst)`
      + (v.geschat ? ", plus de extra tijd die een expertpuzzel kost." : `, de moeilijkheid${puzzelUitleg(v, makers.length)}.`);
  }
  // "en hoeveel sneller of langzamer dan normaal deze puzzel eerder ging: 1 keer solo en 2 keer met een ander aantal mensen (telt half)"
  function puzzelUitleg(v, n) {
    if (!v.puzzelZelf && !v.puzzelAnder) return " van de puzzel";
    const keer = (k) => `${k} keer`;
    const delen = [v.puzzelZelf ? `${keer(v.puzzelZelf)} ${n === 1 ? "solo" : `met ${Math.min(n, 5) === 5 ? "5 of meer" : n} mensen`}` : "",
      v.puzzelAnder ? `${keer(v.puzzelAnder)} met een ander aantal mensen${v.puzzelZelf ? " (telt half)" : " (telt maar half)"}` : ""].filter(Boolean);
    return ` en hoeveel sneller of langzamer dan normaal deze puzzel eerder ging: ${delen.join(" en ")}`;
  }

  // ---------------------------------------------------------------- one puzzle in a pop-up
  // As on the overview: the picture, then per version (piece count, with its boxes) every time, fastest first.
  // The version of the log you came from is open and that log is marked. Tap outside or "Sluiten" to close.

  const ICON_CAMERA = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm8 3a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/></svg>';
  const ICON_YOUTUBE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.3 5 12 5 12 5s-6.3 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.7 19 12 19 12 19s6.3 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15V9l5.2 3Z"/></svg>';
  const youtube = (u) => /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(u || "");

  // a puzzle name that opens the pop-up; "stil": no dotted line, for small grey names in busy lists
  const puzzelKnop = (l, stil) => (l && l.a && l.e
    ? `<button type="button" class="puzzel-knop${stil ? " stil" : ""}" data-afb="${esc(l.e.afbeelding)}" data-log="${esc(l.id || "")}">${esc(naam(l.a))}</button>`
    : esc(naam(l && l.a)));
  // one listener for the whole page; inside a <summary> it does not open or close the list
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest(".puzzel-knop");
    if (!b || !huidig) return;
    ev.preventDefault();
    puzzel(huidig, b.dataset.afb, b.dataset.log);
  });

  function puzzel(D, afbId, logId) {
    D = D || huidig;
    const a = D.afb[afbId];
    if (!a) return;
    let dlg = document.getElementById("puzzel-venster");
    if (!dlg) {
      document.body.insertAdjacentHTML("beforeend", '<dialog class="feest puzzel-venster" id="puzzel-venster" aria-labelledby="pv-naam">'
        + '<div id="pv-inhoud"></div><form method="dialog"><button class="knop">Sluiten</button></form></dialog>');
      dlg = document.getElementById("puzzel-venster");
      dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
    }
    const exs = Object.values(D.ex).filter((e) => e.afbeelding === afbId);
    const logs = D.logs.filter((l) => l.e && l.e.afbeelding === afbId);
    const doos = (e) => `<span class="doos${e.weg ? " is-weg" : ""}${e.extern ? " is-extern" : ""}">${esc(PZ.eigenaar(e))}`
      + `${e.volgnummer > 1 ? `<sup>${e.volgnummer}</sup>` : ""}${e.missend == null ? ' <span class="min">(−?)</span>' : e.missend ? ` <span class="min">(−${e.missend})</span>` : ""}`
      + `${e.weg ? ' <span class="weg">(weg)</span>' : ""}</span>`;
    const rij = (l, meer) => {
      const film = youtube(l.video) ? `<a class="film yt" href="${esc(l.video)}" target="_blank" rel="noopener" aria-label="Bekijk de video">${ICON_YOUTUBE}</a>`
        : l.gefilmd || l.video ? `<span class="film cam" title="Gefilmd, video komt nog">${ICON_CAMERA}</span>` : '<span class="film"></span>';
      const noot = [meer ? esc(PZ.doosVan(l.e)) : "",
        l.missend == null ? "niet compleet" : l.missend ? `${l.missend} missend` : ""].filter(Boolean).join(" · ");
      return `<li${l.id === logId ? ' class="nu" aria-current="true"' : ""}><span class="t">${l.sec == null ? "geen tijd" : tijd(l.sec)}</span>`
        + `<span class="wie">${mensen(l.makers, l.anderen)}${noot ? `<small>${noot}</small>` : ""}</span>`
        + `<span class="wanneer">${l.datum ? datum(l.datum) : "onbekend"}</span>${film}</li>`;
    };
    const maten = [...new Set(exs.map((e) => e.stukjes))].sort((x, y) => (x || 0) - (y || 0));
    const gekozen = (logs.find((l) => l.id === logId) || {}).stukjes;
    const versies = maten.map((st) => {
      const dozen = exs.filter((e) => e.stukjes === st && (!e.weg || logs.some((l) => l.exemplaar === e.id)));
      const ls = logs.filter((l) => l.stukjes === st).sort((x, y) => (x.sec ?? Infinity) - (y.sec ?? Infinity));
      const kop = `<b>${st || "?"}</b>${(a.expert || []).includes(st) ? ' <span class="expert-tag">expert</span>' : ""} `
        + dozen.map(doos).join('<span class="sep"> · </span>') + (ls.length ? ` <span class="keer">(${ls.length}x)</span>` : "");
      if (!ls.length) return dozen.length ? `<li class="ex-regel">${kop}</li>` : "";
      return `<li><details${st === gekozen || maten.length === 1 ? " open" : ""}><summary>${kop}</summary>`
        + `<ol class="logs">${ls.map((l) => rij(l, dozen.length > 1)).join("")}</ol></details></li>`;
    }).join("");
    document.getElementById("pv-inhoud").innerHTML = `<div class="pv-kop"><div class="pz-naam"><b id="pv-naam">${esc(naam(a))}</b>`
      + `${a.nl && a.nl !== naam(a) ? `<small>${esc(a.nl)}</small>` : ""}</div>`
      + `<div class="pz-rechts">${a.rating ? `<span class="stars" aria-label="Moeilijkheid ${a.rating} van 5">${sterren(a.rating)}</span>` : ""}`
      + `<span class="n">${logs.length}x</span></div></div>`
      + `<ul class="ex">${versies}</ul>`
      + `<p class="pv-links"><a href="/#${encodeURIComponent(afbId)}">Bekijk in het overzicht</a>`
      + (a.jvhUrl ? `<a href="${esc(a.jvhUrl)}" target="_blank" rel="noopener">Bekijk bij Jan van Haasteren ↗</a>` : "") + "</p>";
    dlg.showModal();
    const nu = dlg.querySelector(".nu");
    if (nu) nu.scrollIntoView({ block: "nearest" });
  }

  // the puzzle of one log (id, or "laatste" = the last one entered); also when this page's data is older than the log
  function vanLog(D, id) {
    const nr = (l) => Number(String(l.id).replace(/\D/g, "")) || 0;
    const l = id === "laatste" ? [...D.logs].sort((x, y) => nr(y) - nr(x))[0] : D.logs.find((x) => x.id === id);
    if (l && l.a) puzzel(D, l.e.afbeelding, l.id);
  }
  async function toonLog(id) {
    vanLog(voorbereiden(await (await fetch("/data.json", { cache: "no-cache" })).json()), id);
  }

  // ---------------------------------------------------------------- calendar heatmap
  // One year: a row per month, a square per day (1-31); the more puzzles that day, the yellower.
  // Year chips on top (the last 4, older ones behind "Meer"); tapping a day shows its puzzles below.

  const KAL_JAREN = 4;
  const kleur = (n) => (n ? `rgba(255, 200, 69, ${[0, 0.38, 0.62, 0.82, 1][Math.min(n, 4)]})` : "#1e3563");

  function kalender(el, logs, tekst = "puzzels") {
    const metDatum = logs.filter((l) => l.datum);
    const jaren = [...new Set(metDatum.map((l) => l.datum.slice(0, 4)))].sort().reverse();
    if (!jaren.length) {
      el.innerHTML = '<p class="muted">Nog geen puzzels met een datum.</p>';
      return;
    }
    let jaar = jaren[0], oud = false;
    const perDag = new Map();
    for (const l of metDatum) {
      if (!perDag.has(l.datum)) perDag.set(l.datum, []);
      perDag.get(l.datum).push(l);
    }
    const vandaag = new Date().toISOString().slice(0, 10);

    const teken = () => {
      const toon = oud ? jaren : jaren.slice(0, KAL_JAREN);
      const chips = toon.map((j) => `<button type="button" class="chip" data-jaar="${j}" aria-pressed="${j === jaar}">${j}</button>`).join("")
        + (jaren.length > KAL_JAREN ? `<button type="button" class="chip meer" data-meer aria-expanded="${oud}">${oud ? "Minder ▴" : "Meer ▾"}</button>` : "");
      // a grid: the month name, then a square per day; day numbers 1, 5, 10, ... on top
      let cellen = '<span></span>' + Array.from({ length: 31 }, (_, i) => `<span class="kal-as">${i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}</span>`).join("");
      let n = 0, dagen = 0;
      for (let m = 0; m < 12; m += 1) {
        cellen += `<span class="kal-as kal-maand">${MAAND[m]}</span>`;
        const lengte = new Date(Date.UTC(Number(jaar), m + 1, 0)).getUTCDate();
        for (let d = 1; d <= 31; d += 1) {
          if (d > lengte) { cellen += "<span></span>"; continue; }
          const iso = `${jaar}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const ls = perDag.get(iso) || [];
          n += ls.length;
          dagen += ls.length > 0;
          const wd = DAG[new Date(`${iso}T12:00:00`).getDay()];
          cellen += iso > vandaag ? '<span class="kal-dag later"></span>'
            : `<span class="kal-dag" data-dag="${iso}" style="background:${kleur(ls.length)}" title="${wd} ${datum(iso)}: ${ls.length ? `${ls.length} ${ls.length === 1 ? "puzzel" : "puzzels"}` : "geen puzzel"}"></span>`;
        }
      }
      el.innerHTML = `<div class="chips jaren" role="group" aria-label="Jaar">${chips}</div>`
        + `<p class="muted klein">${n} ${tekst} op ${dagen} ${dagen === 1 ? "dag" : "dagen"} in ${jaar}. Tik op een dag om te zien wat er gelegd is.</p>`
        + `<div class="kal" role="img" aria-label="${n} ${tekst} op ${dagen} dagen in ${jaar}, per dag">${cellen}</div>`
        + `<div class="kal-legenda muted"><span>minder</span>${[0, 1, 2, 3, 4].map((x) => `<i style="background:${kleur(x)}"></i>`).join("")}<span>meer</span></div>`
        + '<p class="kal-detail" aria-live="polite"></p>';
      el.querySelector(".jaren").classList.toggle("open", oud);
    };

    el.addEventListener("click", (ev) => {
      const meer = ev.target.closest("[data-meer]");
      const chip = ev.target.closest("[data-jaar]");
      const dag = ev.target.closest("[data-dag]");
      if (meer) { oud = !oud; return teken(); }
      if (chip) { jaar = chip.dataset.jaar; return teken(); }
      if (!dag) return;
      for (const r of el.querySelectorAll(".kal-dag.gekozen")) r.classList.remove("gekozen");
      dag.classList.add("gekozen");
      const ls = perDag.get(dag.dataset.dag) || [];
      el.querySelector(".kal-detail").innerHTML = `<b>${DAG[new Date(`${dag.dataset.dag}T12:00:00`).getDay()]} ${datum(dag.dataset.dag)}</b>: `
        + (ls.length ? ls.map((l) => `${puzzelKnop(l)} <span class="muted">(${l.stukjes || "?"}, ${esc(namen(l))})</span>`).join(" · ") : "geen puzzel");
    });
    teken();
  }

  window.PZR = { voorbereiden, kalender, naam, records, GROEPEN, groep, mens, mensen, namen, solo, weekreeks, WEEK_STUKJES, weekNr, dagNr, voorspel, voorspelTekst, voorspelUitleg, isExpert, maatNaam, opMaat, puzzel, vanLog, toonLog, puzzelKnop };
})();
