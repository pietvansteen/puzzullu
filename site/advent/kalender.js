/* Puzzullu — the advent calendars (window.PZA), shared by /advent/ and /loggen/. Needs shared.js first.

   An advent calendar is a picture whose id starts with kerst-advent-kalender (one per year: 24 days of 54 pieces,
   1296 in all). data.json "advent" has one row per person per day: {id, exemplaar, dag, maker, sec, datum, poging}.
   poging numbers a person's runs through the same calendar: J.rijen holds only each person's newest run (what the
   table, Loggen and the fastest of the day use), J.oud the earlier runs (shown on request).
   The year of a row is the year of its box's picture. The whole calendar is an ordinary log (made by the Apps Script
   with a person's 24th day, or logged by hand before the site had day times). */
(function () {
  "use strict";

  const DAGEN = 24;
  const isKalender = (afbId) => /^kerst-advent-kalender/.test(afbId || "");
  const nr = (x) => Number(String(x.id).replace(/\D/g, "")) || 0;
  const opNaam = (x, y) => x.localeCompare(y, "nl");

  // short times for the narrow table: 4:12, and 1:02:03 from an hour
  const kort = (sec) => (sec == null ? "" : sec < 3600 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : PZ.tijd(sec));
  const MAAND = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  const dagDatum = (dag) => `${dag} dec`;
  const vandaagIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  // today's day of the calendar (1..24), or 0 outside 1–24 December
  function vandaagDag() {
    const t = vandaagIso();
    return t.slice(5, 7) === "12" && +t.slice(8) <= DAGEN ? +t.slice(8) : 0;
  }
  const kortDatum = (iso) => (iso ? `${+iso.slice(8)} ${MAAND[+iso.slice(5, 7) - 1]}` : "");

  // per year: the calendar pictures, their boxes, the day rows and the logs of the whole calendar
  function jaren(d) {
    const afb = Object.fromEntries(d.afbeeldingen.map((a) => [a.id, a]));
    const exJaar = {};
    const uit = new Map();
    const jaar = (j) => {
      if (!uit.has(j)) uit.set(j, { jaar: j, afbs: [], dozen: [], rijen: [], oud: [], logs: [] });
      return uit.get(j);
    };
    for (const e of d.exemplaren) {
      const a = afb[e.afbeelding];
      if (!a || !isKalender(a.id) || !a.jaar) continue;
      exJaar[e.id] = a.jaar;
      const J = jaar(a.jaar);
      if (!J.afbs.includes(a)) J.afbs.push(a);
      J.dozen.push(e);
    }
    for (const r of d.advent || []) if (exJaar[r.exemplaar]) jaar(exJaar[r.exemplaar]).rijen.push(r);
    for (const l of d.logs) if (exJaar[l.exemplaar]) jaar(exJaar[l.exemplaar]).logs.push(l);
    for (const J of uit.values()) {
      const nieuwste = new Map(); // person -> their newest run
      for (const r of J.rijen) nieuwste.set(r.maker, Math.max(nieuwste.get(r.maker) || 1, r.poging || 1));
      J.oud = J.rijen.filter((r) => (r.poging || 1) < nieuwste.get(r.maker)).sort((x, y) => nr(x) - nr(y));
      J.rijen = J.rijen.filter((r) => (r.poging || 1) === nieuwste.get(r.maker)).sort((x, y) => nr(x) - nr(y));
      J.pogingen = new Map([...nieuwste].filter(([, n]) => n > 1)); // only people with more than one run
    }
    return { lijst: [...uit.values()].sort((x, y) => y.jaar - x.jaar), exJaar, afb };
  }

  // everything about one year: per person their days, sum, prediction; per day the fastest (of the newest runs).
  // keuze: {name: poging} to show an earlier run of someone instead of their newest
  function jaarStand(J, keuze = {}) {
    const per = new Map();
    const toon = J.rijen.filter((r) => !keuze[r.maker]).concat(J.oud.filter((r) => keuze[r.maker] === (r.poging || 1)));
    for (const r of toon) {
      if (!per.has(r.maker)) per.set(r.maker, { naam: r.maker, dagen: new Map() });
      per.get(r.maker).dagen.set(r.dag, r);
    }
    const snelste = new Map(); // day -> fastest seconds
    for (const r of J.rijen) if (r.sec != null && (!snelste.has(r.dag) || r.sec < snelste.get(r.dag))) snelste.set(r.dag, r.sec);
    const mensen = [...per.values()].map((p) => {
      const rijen = [...p.dagen.values()].filter((r) => r.sec != null);
      const som = rijen.reduce((n, r) => n + r.sec, 0);
      const nieuwste = (J.pogingen && J.pogingen.get(p.naam)) || 1;
      const poging = keuze[p.naam] || nieuwste;
      const oud = poging < nieuwste;
      const keerSnelst = oud ? null : rijen.filter((r) => J.rijen.filter((x) => x.dag === r.dag && x.sec != null).length > 1 && snelste.get(r.dag) === r.sec).length;
      // the whole calendar logged as a time (before the site had day times, or made with the 24th day)
      const totaal = J.logs.filter((l) => l.makers.length === 1 && l.makers[0] === p.naam && l.sec != null)
        .sort((x, y) => (y.datum || "").localeCompare(x.datum || ""))[0] || null;
      return { ...p, poging, nieuwste, oud, n: rijen.length, som, gem: rijen.length ? som / rijen.length : null, keerSnelst, totaal,
        voorspel: voorspel(rijen), klaar: p.dagen.size >= DAGEN };
    }).sort((x, y) => y.dagen.size - x.dagen.size // whoever did the most days first, so a few fast days do not jump ahead
      || (x.gem == null) - (y.gem == null) || (x.gem || 0) - (y.gem || 0) || opNaam(x.naam, y.naam)); // then the fastest average
    return { mensen, snelste };
  }

  // the predicted end time: the sum so far plus an estimate for the days left, from this person's own day times,
  // the newest count more (each day back weighs 0.85 of the one after it)
  function voorspel(rijen) {
    if (!rijen.length) return null;
    const op = [...rijen].sort((x, y) => x.dag - y.dag);
    let w = 0, s = 0;
    op.forEach((r, i) => { const g = Math.pow(0.85, op.length - 1 - i); w += g; s += g * r.sec; });
    const som = op.reduce((n, r) => n + r.sec, 0);
    return Math.round(som + (DAGEN - op.length) * (s / w));
  }

  // the box to log with: the one this person used before for this year's calendar, else their own, else none
  function standaardDoos(J, wie) {
    const vrij = J.dozen.filter((e) => !e.weg);
    const eerder = [...J.rijen].reverse().find((r) => r.maker === wie && vrij.some((e) => e.id === r.exemplaar));
    if (eerder) return vrij.find((e) => e.id === eerder.exemplaar);
    return vrij.find((e) => e.eigenaren.includes(wie)) || null;
  }

  window.PZA = { DAGEN, isKalender, jaren, jaarStand, voorspel, standaardDoos, kort, dagDatum, kortDatum, vandaagDag, vandaagIso, nr };
})();
