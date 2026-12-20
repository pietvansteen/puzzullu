/* Puzzullu — /advent/: per year a table with the 24 days under each other and a column per person, the fastest of
   each day marked, and per person the running sum, the predicted end time, the average and how often they were
   fastest. The bell turns on push messages for new advent times on this device.
   Not in the menu or the explanation: today's date in the table opens the Puzzullu Kraslot (one a day per person,
   8 prize days per person per year from a fixed seed, the texts dealt for the whole group; with all 24 days a golden lot with the Advent badge). */
(function () {
  "use strict";

  const { esc, tijd, data } = window.PZ;
  const A = window.PZA;
  const $ = (id) => document.getElementById(id);
  const JAAR_KEY = "pz-advent-jaar";
  const IK_KEY = "pz-advent-ik";        // who scratches on this device
  const LOT_KEY = "pz-advent-lot";      // the lots already scratched open on this device
  const MELD_DICHT = "pz-advent-meld-dicht";
  const opslag = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* private window */ } },
  };

  let D = null, K = null, J = null, stand = null;
  let keuze = {}; // name -> the earlier run shown in their column (default: the newest)
  const ditJaar = new Date().getFullYear();

  // ---------------------------------------------------------------- the table

  function tekenJaren() {
    const jaren = K.lijst.map((x) => x.jaar);
    $("jaren").innerHTML = jaren.map((j) => `<button type="button" class="chip" data-jaar="${j}" aria-pressed="${j === J.jaar}">${j}</button>`).join("");
  }

  const mens = (n) => `<a class="mens" href="/persoon/?naam=${encodeURIComponent(n)}">${esc(n)}</a>`;

  // the lots this device scratched open: "jaar|dag|naam" (or "jaar|goud|naam") -> "w" won, "n" no prize, "g" golden
  const gekrastLijst = () => { try { return JSON.parse(opslag.get(LOT_KEY) || "{}") || {}; } catch (e) { return {}; } };

  // a quiet sign on the corner of today's date only (the lot's day): 🎟 once this device's person scratched it (gold-tinted
  // when it won), or a little twinkling ✦ while it is still waiting; earlier days show nothing
  function krasTeken(dag, isLotDag) {
    if (J.jaar !== ditJaar || !isLotDag) return "";
    const ik = (opslag.get(IK_KEY) || "").toLowerCase();
    const gekrast = gekrastLijst();
    const v = ik && gekrast[`${J.jaar}|${dag}|${ik}`];
    const gouden = ik && gekrast[`${J.jaar}|goud|${ik}`];
    let teken = v ? `<span class="kras-teken${v === "w" ? " gewonnen" : ""}" title="Kraslot opengekrast${v === "w" ? ": gewonnen!" : ""}">🎟</span>` : "";
    if (gouden && dag === A.DAGEN) teken += '<span class="kras-teken gewonnen" title="Gouden kraslot opengekrast">🎟</span>';
    if (isLotDag) {
      const m = ik && stand && stand.mensen.find((x) => x.naam.toLowerCase() === ik);
      const wacht = m && m.klaar ? !gouden : A.vandaagDag() ? !v : false;
      if (wacht) teken += `<span class="kras-hint${m && m.klaar ? " goud" : ""}" aria-hidden="true">✦</span>`;
    }
    return teken ? `<span class="kras-hoek">${teken}</span>` : ""; // a small badge on the date's corner, no extra room
  }

  function tekenTabel() {
    stand = A.jaarStand(J, keuze);
    const mensen = stand.mensen;
    const vandaag = J.jaar === ditJaar ? A.vandaagDag() : 0;
    // after the 24th the last row stays tappable (for the golden lot) until the end of December
    const t = A.vandaagIso();
    const lotDag = J.jaar === ditJaar && t.slice(5, 7) === "12" ? Math.min(+t.slice(8), A.DAGEN) : 0;
    const totalen = J.logs.filter((l) => l.makers.length === 1 && l.sec != null && !mensen.some((m) => m.naam === l.makers[0]));
    if (!mensen.length) {
      $("advent-wrap").innerHTML = `<p class="empty">Nog geen dagtijden voor ${J.jaar}.${J.jaar === ditJaar ? " Log de eerste bij Loggen, tab Advent." : ""}</p>`
        + (totalen.length ? `<p class="muted">De hele kalender gelogd: ${totalen.map((l) => `${esc(l.makers[0])} ${tijd(l.sec)}`).join(", ")}.</p>` : "");
      $("advent-uitleg").textContent = "";
      return;
    }
    // someone with more than one run through this calendar: a small button under the name switches between the runs
    const pogingKnop = (m) => (m.nieuwste > 1
      ? `<button type="button" class="poging-knop${m.oud ? " oud" : ""}" data-naam="${esc(m.naam)}" title="${m.poging}e poging van ${m.nieuwste}, tik om te wisselen" aria-label="${m.poging}e poging van ${m.nieuwste}, wissel van poging">${m.poging}e ⇄</button>` : "");
    const kop = `<thead><tr><th class="dag" scope="col">Dag</th>${mensen.map((m) => `<th scope="col" class="${m.oud ? "oud" : ""}">${pogingKnop(m)}${mens(m.naam)}</th>`).join("")}</tr></thead>`;
    const rijen = [];
    for (let dag = 1; dag <= A.DAGEN; dag++) {
      const veel = J.rijen.filter((r) => r.dag === dag && r.sec != null).length > 1;
      const cellen = mensen.map((m) => {
        const r = m.dagen.get(dag);
        if (!r) return `<td class="leeg${m.oud ? " oud" : ""}">·</td>`;
        const snel = !m.oud && veel && r.sec != null && stand.snelste.get(dag) === r.sec;
        return `<td class="${snel ? "snelst" : m.oud ? "oud" : ""}" title="${esc(m.naam)}, dag ${dag}${r.datum ? `, gelegd op ${A.kortDatum(r.datum)}` : ""}">${r.sec == null ? "?" : A.kort(r.sec)}</td>`;
      }).join("");
      const label = `${dag} <small>dec</small>${krasTeken(dag, dag === lotDag)}`;
      rijen.push(`<tr class="${dag === vandaag ? "vandaag" : ""}"><th class="dag" scope="row">${dag === lotDag ? `<button type="button" class="dag-knop" id="kras-knop">${label}</button>` : label}</th>${cellen}</tr>`);
    }
    const rij = (naam, f, klas = "") => `<tr class="${klas}"><th class="dag" scope="row">${naam}</th>${mensen.map((m) => `<td class="${m.oud ? "oud" : ""}">${f(m)}</td>`).join("")}</tr>`;
    const bezig = mensen.some((m) => !m.klaar); // the prediction only for people who have days left
    const voet = `<tfoot>`
      + rij("Som", (m) => `${A.kort(m.som) || "–"}<small>${m.n} ${m.n === 1 ? "dag" : "dagen"}</small>`, "som")
      + (bezig ? rij("Eind ≈", (m) => (m.klaar ? "" : m.voorspel ? `<span class="muted">${tijd(m.voorspel)}</span>` : "–")) : "")
      + rij("Gem.", (m) => (m.gem != null ? A.kort(Math.round(m.gem)) : "–"))
      + rij("Snelst", (m) => (m.keerSnelst == null ? "–" : `${m.keerSnelst}×`))
      + "</tfoot>";
    $("advent-wrap").innerHTML = `<div class="besneeuwd${mensen.length <= 4 ? " ruim" : ""}" style="--n: ${mensen.length}"><div class="tabel-wrap advent-scroll"><table class="tabel advent-tabel">${kop}<tbody>${rijen.join("")}</tbody>${voet}</table></div></div>`
      + (totalen.length ? `<p class="muted klein">Alleen als geheel gelogd: ${totalen.map((l) => `${esc(l.makers[0])} ${tijd(l.sec)}`).join(", ")}.</p>` : "");
    $("advent-uitleg").textContent = "Volgorde: wie de meeste dagen gelegd heeft staat vooraan, bij evenveel dagen de snelste gemiddelde dagtijd. Geel = snelste van de dag. Som: de dagtijden opgeteld."
      + (bezig ? " Eind ≈: de som plus een schatting voor de dagen die nog komen, uit je eigen dagtijden (de nieuwste tellen zwaarder)." : "")
      + " Tijden log je bij Loggen, tab Advent.";
    if (mensen.some((m) => m.nieuwste > 1)) $("advent-uitleg").textContent += " Wie de kalender vaker heeft gelegd, heeft een knopje voor de naam (1e, 2e …) om een eerdere poging te bekijken; de snelste van de dag telt alleen de nieuwste pogingen.";
    plakKop();
    const knop = $("kras-knop");
    if (knop) knop.addEventListener("click", () => kraslot(lotDag));
  }

  function kiesJaar(j) {
    J = K.lijst.find((x) => x.jaar === j) || K.lijst[0];
    keuze = {};
    $("naar-sw").href = `/stopwatch/?soort=advent&jaar=${J.jaar}`; // the stopwatch for the calendar shown
    tekenJaren();
    tekenTabel();
  }

  // switch someone's column to their previous run, and from the first back to the newest
  $("advent-wrap").addEventListener("click", (ev) => {
    const b = ev.target.closest(".poging-knop");
    if (!b) return;
    const m = stand.mensen.find((x) => x.naam === b.dataset.naam);
    const vorige = m.poging - 1;
    if (vorige >= 1) keuze[m.naam] = vorige; else delete keuze[m.naam];
    tekenTabel();
  });

  $("jaren").addEventListener("click", (ev) => {
    const b = ev.target.closest(".chip[data-jaar]");
    if (!b) return;
    opslag.set(JAAR_KEY, b.dataset.jaar);
    kiesJaar(+b.dataset.jaar);
  });

  // ---------------------------------------------------------------- the names stay in view while scrolling
  // The table sits in a box that scrolls sideways, so CSS sticky cannot follow the page down; instead the name
  // cells move down with the page (a transform), until the last day row. The page itself scrolls as always.

  const veilig = (() => { // the room an installed app gives the status bar on top
    const x = document.createElement("div");
    x.style.cssText = "position:fixed;top:0;height:env(safe-area-inset-top,0px);visibility:hidden";
    document.body.appendChild(x);
    const h = () => x.getBoundingClientRect().height;
    return h;
  })();
  let plakGepland = false;
  function plakKop() {
    plakGepland = false;
    const t = document.querySelector(".advent-tabel");
    if (!t || !t.tHead) return;
    const r = t.getBoundingClientRect(), kop = t.tHead.getBoundingClientRect().height;
    const voet = t.tFoot ? t.tFoot.getBoundingClientRect().height : 0;
    const y = Math.max(0, Math.min(veilig() - r.top, r.height - kop - voet - 30));
    t.classList.toggle("plakt", y > 0);
    t.style.setProperty("--kop-y", `${y}px`);
  }
  const plak = () => { if (!plakGepland) { plakGepland = true; requestAnimationFrame(plakKop); } };
  window.addEventListener("scroll", plak, { passive: true });
  window.addEventListener("resize", plak);

  // ---------------------------------------------------------------- push messages for advent times

  async function meldingen() {
    const M = PZ.meldingen;
    let dicht = opslag.get(MELD_DICHT) === "1";
    const toon = (open) => {
      dicht = !open;
      opslag.set(MELD_DICHT, dicht ? "1" : null);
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
      const aan = await M.isAan("advent").catch(() => false);
      $("bel").classList.toggle("aan", aan);
      $("bel").textContent = aan ? "🔔" : "🔕";
      $("bel").title = aan ? "Adventmeldingen staan aan" : "Adventmeldingen staan uit";
      knop.hidden = false;
      knop.classList.toggle("tweede", aan);
      if (aan) {
        $("meld-tekst").textContent = "Op dit apparaat krijg je een melding als iemand een nieuwe adventtijd logt.";
        knop.textContent = "Adventmeldingen uitzetten";
      } else if (M.geblokkeerd()) {
        $("meld-tekst").textContent = "Meldingen van Puzzullu zijn geblokkeerd in de instellingen van je browser. Zet ze daar eerst weer aan.";
        knop.hidden = true;
      } else {
        $("meld-tekst").textContent = "Krijg een melding op dit apparaat als iemand een nieuwe adventtijd logt. Dit staat los van de melding bij een nieuwe puzzel op de statistieken.";
        knop.textContent = "🔔 Adventmeldingen aan";
      }
    };
    $("meld-knop").addEventListener("click", async () => {
      const knop = $("meld-knop");
      knop.disabled = true;
      try {
        (await M.isAan("advent")) ? await M.uit("advent") : await M.aan("advent");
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
    M.opnieuw().catch(() => {});
  }

  // ---------------------------------------------------------------- the Puzzullu Kraslot

  const PRIJZEN = [
    "Een stukje dat nergens past",
    "5 seconden voorsprong morgen (niet inwisselbaar)",
    "Een denkbeeldige beker warme chocomel met slagroom!",
    "De eer om vandaag de doos op te ruimen",
    "De groetjes van Jan, met handtekening",
    "Een kerstvlaai in de vorm van een puzzelstukje",
    "Het kunstgebit uit de puzzel, netjes gepoetst",
    "Een rondvaart met de haai (zwemvest niet inbegrepen)",
    "Een high tea samen met schoonmoeder Trudy",
    "Een kampvuur met marshmallows, aangelegd door de Scouts",
    "Een ritje op Turbo de schildpad, die is sneller dan je denkt",
    "Een knuffel van Octo, met acht armen tegelijk",
    "Max de hond brengt je verloren stukje terug",
    "Een logeerpartij op het kasteel van Baron van Tast",
    "Een kerstkaart, persoonlijk bezorgd door de Kerstman",
    "Rebecca deelt haar kerstkoekjes met je",
    "Een potje tennis tegen Jan, die op zijn 85e nog elke week speelde",
    "Een punt van de verjaardagstaart: Hoera, Jan 90 jaar!",
    "Jans allereerste puzzel: Popeye, 16 stukjes. Recordtijd gegarandeerd.",
    "Een puzzel van 3,75 meter, eettafel niet inbegrepen",
    "Een applaus van de handjes uit de puzzel",
    "De oogjes uit de puzzel houden vandaag een oogje in het zeil bij je doos",
    "De Taxman geeft je dit jaar belasting terug",
    "Een politie-escorte met zwaailicht naar de puzzeltafel",
    "De kat en de muis sluiten vrede, speciaal voor jou",
    "De schoonvader verklapt zijn geheime truc voor de randjes",
    "Sinterklaas laat een chocoladeletter P van Puzzullu achter",
    "Super Slak brengt je prijs, en hij is er nu al!",
    "De boef geeft een gestolen stukje terug, speciaal voor jou",
    "Het spookje jaagt de anderen weg, zodat jij in alle rust kunt puzzelen",
    "De cowboy vangt met zijn lasso elk stukje dat van tafel valt",
    "Een ritje in de arrenslee van de Kerstman",
  ];
  const AFTEL = 5; // the index of "Nog x dagen, jij kunt dit!"
  const HELAAS = [
    "Morgen meer geluk!",
    "Laatste vandaag? Dan heb jij het langst van je puzzel genoten.",
    "Helaas, de haai heeft je prijs opgegeten.",
    "Niks gewonnen, maar je hebt de zwarte kat toch wel gevonden?",
    "Sinterklaas is net vertrokken en de prijzen zijn op. De Kerstman komt pas de 25e.",
    "Nog x dagen, jij kunt dit!",
    "De Taxman heeft je prijs ingehouden als belasting.",
    "De boef is er met je prijs vandoor. De agenten zoeken nog.",
    "De muis heeft je prijs opgepeuzeld voordat de kat hem kon pakken.",
    "Super Slak is onderweg met je prijs. Volgend jaar is hij er.",
    "De schoonvader heeft je prijs per ongeluk bij het oud papier gezet.",
    "De krab heeft je lot doorgeknipt.",
    "Boe! Het spookje heeft je prijs laten verdwijnen.",
    "De cowboy heeft je prijs gewonnen met een potje poker.",
    "De slang heeft je prijs ingeslikt, in één hap.",
    "Max de hond heeft je prijs in de tuin begraven.",
    "De agenten hebben je prijs in beslag genomen.",
    "De Kerstman heeft je naam per ongeluk op de stoute lijst gezet.",
    "De zwarte kat liep over je lot. Dat brengt ongeluk.",
    "De muis heeft een gaatje in je lot geknaagd, precies waar de prijs stond.",
    "De Taxman stuurt een aanslag: je moet 3 stukjes terugbetalen.",
    "Schoonmoeder Trudy heeft je prijs al ingepakt, maar weet niet meer waar.",
    "Trudy heeft je lot gebruikt als boodschappenlijstje.",
    "De schoonvader zit op je prijs en staat voorlopig niet op.",
    "Octo heeft je prijs, maar weet niet meer in welke arm.",
    "Turbo de schildpad was sneller dan jij, de prijs is al weg.",
    "Super Slak liet een slijmspoor op je lot achter. Onleesbaar.",
    "Rebecca dacht dat het lot van haar was en heeft het al opengekrast.",
    "De boef heeft je prijs verruild voor een stukje uit een andere doos.",
    "Sinterklaas heeft je prijs per ongeluk in zijn eigen zak gestopt.",
    "De Kerstman zit vast in de schoorsteen, met je prijs.",
    "De handjes uit de puzzel hebben je prijs gepakt.",
    "De oogjes hebben gezien wie je prijs heeft, maar ze zeggen niks.",
    "Het kunstgebit heeft in je prijs gebeten.",
    "De haaienvin cirkelt nog om je prijs heen.",
    "Het spookje liet je prijs zo schrikken dat hij is weggerend.",
    "De cowboy heeft je prijs met zijn lasso gevangen en is weggereden.",
    "De slang heeft zich om je prijs gekruld en laat niet meer los.",
    "De Scouts hebben je prijs gebruikt om het kampvuur aan te steken.",
    "De agenten hebben je lot als bewijsstuk meegenomen.",
    "De krab is er zijwaarts met je prijs vandoor.",
    "Max de hond kwispelt, maar heeft echt geen idee waar je prijs is.",
    "De kat heeft met je lot gespeeld tot het onder de kast lag.",
    "Jan doet 3 tot 4 maanden over één tekening. Jouw prijs duurt ook nog even.",
    "Sinterklaas en de Kerstman hebben ruzie over wie je prijs mag brengen.",
    "Jan leerde ooit voor huisschilder en heeft per ongeluk over je prijs heen geverfd.",
    "Dit lot is ondertekend door Jean Pion, de schuilnaam van Jan. Nep!",
    "De Scouts hebben een knoop in je lot gelegd en krijgen hem niet meer los.",
    "Je prijs ligt onder de bank, naast het stukje dat altijd kwijt is.",
    "Je prijs zat in de doos van morgen.",
    "Je prijs zit in een puzzel van 5000 stukjes. Succes met zoeken!",
    "Bijna! Je had nog één stukje nodig.",
    "Geen prijs, maar wel 54 stukjes. Dat is ook wat.",
    "Niks gewonnen, maar wel weer een dag dichter bij Kerstmis.",
  ];
  const PRIJSDAGEN = 8;
  const KRAS_GENOEG = 0.45; // the share that must be scratched away before the rest of the layer falls away

  // a fixed random order from a seed (name + year): the same on every device, every time
  function rng(tekst) {
    let h = 1779033703 ^ tekst.length;
    for (let i = 0; i < tekst.length; i++) { h = Math.imul(h ^ tekst.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function schud(lijst, r) {
    const l = [...lijst];
    for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    return l;
  }

  // the prize days of one person: 8 of the 24 from a seed of name + year (the same on every device, every time)
  function prijsdagen(naam, jaar) {
    const r = rng(`${naam.trim().toLowerCase()}|${jaar}|puzzullu-kraslot`);
    return new Set(schud(Array.from({ length: A.DAGEN }, (_, i) => i + 1), r).slice(0, PRIJSDAGEN));
  }

  // The texts are dealt for the whole group at once, day by day (within a day by name): each lot gets the text that
  // was dealt least often and longest ago (ties in a shuffled order per year), so repeats are as far apart as they can
  // be, never on the same day as someone else and never twice for the same person. The group = everyone with an advent
  // time this year (plus whoever scratches); someone new joining can change the texts of the days after, not who wins.
  const groepCache = new Map();
  function groepLoten(namen, jaar) {
    const sleutel = `${jaar}|${namen.join("|")}`;
    if (groepCache.has(sleutel)) return groepCache.get(sleutel);
    const stapel = (soort, aantal) => {
      const volgorde = schud([...Array(aantal).keys()], rng(`${jaar}|${soort}|puzzullu-kraslot`));
      const keer = new Array(aantal).fill(0), laatst = new Array(aantal).fill(-1);
      return (nee, dag) => {
        let beste = -1;
        for (const k of volgorde) {
          if (nee.has(k)) continue;
          if (beste < 0 || keer[k] < keer[beste] || (keer[k] === keer[beste] && laatst[k] < laatst[beste])) beste = k;
        }
        keer[beste]++; laatst[beste] = dag;
        return beste;
      };
    };
    const prijs = stapel("prijs", PRIJZEN.length), grap = stapel("helaas", HELAAS.length);
    const dagen = new Map(namen.map((n) => [n, prijsdagen(n, jaar)]));
    const gehad = new Map(namen.map((n) => [n, { prijs: new Set(), helaas: new Set() }]));
    const uit = new Map(namen.map((n) => [n, {}]));
    for (let dag = 1; dag <= A.DAGEN; dag++) {
      const vandaag = { prijs: new Set(), helaas: new Set() };
      for (const n of namen) {
        const soort = dagen.get(n).has(dag) ? "prijs" : "helaas";
        const nee = new Set([...vandaag[soort], ...gehad.get(n)[soort]]);
        if (soort === "helaas" && dag === A.DAGEN) nee.add(AFTEL); // "Nog x dagen" never on the 24th
        const k = (soort === "prijs" ? prijs : grap)(nee, dag);
        vandaag[soort].add(k);
        gehad.get(n)[soort].add(k);
        uit.get(n)[dag] = { [soort]: k };
      }
    }
    groepCache.set(sleutel, uit);
    return uit;
  }

  // the whole year of one person: day -> {prijs: index} or {helaas: index}
  function loten(naam, jaar) {
    const ik = naam.trim().toLowerCase();
    const namen = new Set([ik]);
    for (const r of J.rijen.concat(J.oud || [])) namen.add(String(r.maker).trim().toLowerCase());
    return groepLoten([...namen].sort((x, y) => x.localeCompare(y, "nl")), jaar).get(ik);
  }

  const nogDagen = (dag) => { const x = A.DAGEN - dag; return `Nog ${x} ${x === 1 ? "dag" : "dagen"}`; };

  function deelnemers() {
    const namen = stand ? stand.mensen.map((m) => m.naam) : [];
    return namen.length ? namen.sort((x, y) => x.localeCompare(y, "nl")) : (D.personen || []);
  }

  function kraslot(dag) {
    const ik = opslag.get(IK_KEY);
    if (!ik) return kiesWie(dag);
    toonLot(ik, dag);
  }

  function kiesWie(dag) {
    $("wie-keuze").innerHTML = deelnemers().map((n) => `<button type="button" class="chip" data-naam="${esc(n)}">${esc(n)}</button>`).join("");
    $("wie-keuze").onclick = (ev) => {
      const b = ev.target.closest(".chip[data-naam]");
      if (!b) return;
      opslag.set(IK_KEY, b.dataset.naam);
      $("wie-dialoog").close();
      toonLot(b.dataset.naam, dag);
    };
    $("wie-dialoog").showModal();
  }

  function toonLot(naam, dag) {
    const m = stand && stand.mensen.find((x) => x.naam === naam);
    const goud = !!(m && m.klaar);
    const vandaag = A.vandaagDag();
    if (!goud && !vandaag) {
      $("kras").className = "kras";
      $("kras-kop").textContent = "Puzzullu Kraslot";
      $("kras-uitslag").innerHTML = '<p class="kras-groot">De lotjes zijn op!</p><p>Tot volgend jaar.</p>';
      $("kras-laag").hidden = true;
      $("kras-voet").innerHTML = wisselNaam(naam);
      return $("kras-dialoog").showModal();
    }
    const sleutel = `${J.jaar}|${goud ? "goud" : dag}|${naam.toLowerCase()}`;
    const ikZet = opslag.get(IK_KEY);
    if (ikZet !== naam) opslag.set(IK_KEY, naam);
    let gekrast = {};
    try { gekrast = JSON.parse(opslag.get(LOT_KEY) || "{}") || {}; } catch (e) { /* ignore */ }
    let inhoud, voet = "";
    if (goud) {
      const b = window.PZB && window.PZB.adventBadge ? window.PZB.adventBadge(J.jaar) : null;
      inhoud = `<p class="kras-groot">Gefeliciteerd, ${esc(naam)}!</p><p>Alle 24 dagen gelegd. Jouw prijs:</p>`
        + (b ? `<div class="kras-badge">${window.PZB.svg(b, 1, 88)}</div>` : "")
        + `<p><b>De badge Advent ${J.jaar}</b></p>`;
      voet = `<a href="/persoon/?naam=${encodeURIComponent(naam)}#badges">Bekijk je badges</a>`;
    } else {
      const lot = loten(naam, J.jaar)[dag];
      if (lot.prijs != null) {
        inhoud = `<p class="kras-groot">Gefeliciteerd, je hebt gewonnen!</p><p class="kras-klein">jouw prijs:</p><p class="kras-prijs">${esc(PRIJZEN[lot.prijs])}</p>`;
      } else {
        const zin = lot.helaas === AFTEL ? `${nogDagen(dag)}, jij kunt dit!` : HELAAS[lot.helaas];
        inhoud = `<p class="kras-groot">Helaas</p><p class="kras-prijs">${esc(zin)}</p>`;
      }
      if (dag < A.DAGEN && lot.helaas !== AFTEL) voet = esc(nogDagen(dag));
    }
    $("kras").className = `kras${goud ? " goud" : ""}`;
    $("kras-kop").textContent = goud ? "Gouden Puzzullu Kraslot" : `Puzzullu Kraslot · ${dag} december`;
    $("kras-uitslag").innerHTML = inhoud;
    $("kras-voet").innerHTML = [voet, wisselNaam(naam)].filter(Boolean).join("<br>");
    $("kras-dialoog").showModal();
    const uitslag = goud ? "g" : (loten(naam, J.jaar)[dag] || {}).prijs != null ? "w" : "n";
    if (gekrast[sleutel]) {
      $("kras-laag").hidden = true;
      return;
    }
    krassen(() => {
      gekrast[sleutel] = uitslag;
      opslag.set(LOT_KEY, JSON.stringify(gekrast));
      if (goud) confetti(140);
      else if (uitslag === "w") confetti(70);
      tekenTabel();
    }, goud);
  }

  const wisselNaam = (naam) => `<button type="button" class="link-btn klein" id="niet-ik">Niet ${esc(naam)}?</button>`;
  // the page behind the lot stays put while it is open (iOS ignores touch-action on its own)
  const kd = $("kras-dialoog");
  new MutationObserver(() => document.documentElement.classList.toggle("kras-open", kd.open)).observe(kd, { attributes: true, attributeFilter: ["open"] });
  const laag = $("kras-laag");
  ["touchstart", "touchmove"].forEach((t) => laag.addEventListener(t, (ev) => { if (ev.cancelable) ev.preventDefault(); }, { passive: false }));
  $("kras-dialoog").addEventListener("click", (ev) => {
    if (ev.target.closest("#niet-ik")) {
      opslag.set(IK_KEY, null);
      $("kras-dialoog").close();
      tekenTabel();
      kiesWie(A.vandaagDag() || A.DAGEN);
    }
  });

  // a scratch layer on a canvas: draw with a finger or the mouse, past 45% scratched the rest falls away
  function krassen(klaar, goud) {
    const c = $("kras-laag"), veld = $("kras-veld");
    c.hidden = false;
    c.classList.remove("weg");
    const dpr = window.devicePixelRatio || 1;
    const w = veld.clientWidth, h = veld.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    const g = ctx.createLinearGradient(0, 0, w, h);
    (goud ? ["#fff1a8", "#f2c230", "#c98d0c", "#ffd84d"] : ["#e9edf3", "#aab3c2", "#8f99a8", "#d5dbe4"]).forEach((k, i) => g.addColorStop(i / 3, k));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = goud ? "rgba(120,80,0,.25)" : "rgba(40,50,70,.18)";
    for (let i = 0; i < 40; i++) ctx.fillText("✦", (i * 53) % w, ((i * 37) % h) + 10);
    ctx.fillStyle = goud ? "#6b4500" : "#33405a";
    ctx.font = "600 22px Fredoka, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Kras hier! ✦", w / 2, h / 2);
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = 30;
    ctx.lineCap = ctx.lineJoin = "round";
    let vorig = null, stappen = 0, af = false;
    const punt = (ev) => { const r = c.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const kras = (p) => {
      ctx.beginPath();
      ctx.moveTo(...(vorig || p));
      ctx.lineTo(...p);
      ctx.stroke();
      vorig = p;
      if (++stappen % 8 === 0 && open() > KRAS_GENOEG) einde();
    };
    const open = () => {
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let leeg = 0, n = 0;
      for (let i = 3; i < d.length; i += 4 * 24) { n++; if (d[i] < 40) leeg++; }
      return leeg / n;
    };
    const einde = () => {
      if (af) return;
      af = true;
      c.classList.add("weg");
      setTimeout(() => { c.hidden = true; }, 600);
      c.onpointerdown = c.onpointermove = c.onpointerup = null;
      klaar();
    };
    c.onpointerdown = (ev) => { c.setPointerCapture(ev.pointerId); vorig = null; kras(punt(ev)); };
    c.onpointermove = (ev) => { if (ev.buttons || ev.pointerType === "touch") { if (c.hasPointerCapture(ev.pointerId)) kras(punt(ev)); } };
    c.onpointerup = () => { vorig = null; if (open() > KRAS_GENOEG) einde(); };
  }

  // Christmas confetti: stars, snowflakes, trees and presents in gold, red, green and white (a prize, and more for the golden lot)
  function confetti(n) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) n = Math.min(n, 20);
    const box = $("confetti");
    const tekens = ["★", "✦", "❄", "✶", "❅", "🎄", "★", "❄", "🎁", "✦"], kleuren = ["#ffc845", "#e53935", "#2e9e5b", "#ffffff", "#f2c230"];
    let html = "";
    for (let i = 0; i < n; i++) {
      html += `<span style="left:${Math.random() * 100}%;color:${kleuren[i % kleuren.length]};font-size:${10 + Math.random() * 16}px;`
        + `animation-duration:${2.6 + Math.random() * 2.4}s;animation-delay:${Math.random() * 0.9}s;--draai:${Math.round(Math.random() * 720 - 360)}deg;--zij:${Math.round(Math.random() * 120 - 60)}px">${tekens[i % tekens.length]}</span>`;
    }
    box.innerHTML = html;
    clearTimeout(confetti.t);
    confetti.t = setTimeout(() => { box.innerHTML = ""; }, 6000);
  }

  // ---------------------------------------------------------------- a little snow falling behind the page

  (function sneeuw() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = document.createElement("div");
    box.className = "sneeuw";
    box.setAttribute("aria-hidden", "true");
    let html = "";
    for (let i = 0; i < 28; i++) {
      const groot = 6 + Math.random() * 10;
      html += `<span style="left:${(Math.random() * 100).toFixed(1)}%;font-size:${groot.toFixed(0)}px;opacity:${(0.12 + Math.random() * 0.3).toFixed(2)};`
        + `animation-duration:${(16 + Math.random() * 22).toFixed(1)}s;animation-delay:-${(Math.random() * 38).toFixed(1)}s;--zij:${Math.round(Math.random() * 80 - 40)}px">${i % 3 ? "•" : "❄"}</span>`;
    }
    box.innerHTML = html;
    document.body.prepend(box);
  })();

  // ---------------------------------------------------------------- start

  data().then((d) => {
    D = d;
    K = A.jaren(d);
    if (!K.lijst.length) {
      $("advent-wrap").innerHTML = '<p class="empty">Er zijn nog geen adventskalenders in de collectie.</p>';
      return;
    }
    const bewaard = +opslag.get(JAAR_KEY);
    const start = K.lijst.some((x) => x.jaar === bewaard) ? bewaard : K.lijst.some((x) => x.jaar === ditJaar) ? ditJaar : K.lijst[0].jaar;
    kiesJaar(start);
    meldingen();
  }).catch((e) => {
    console.error(e);
    $("advent-wrap").innerHTML = '<p class="empty">De gegevens konden niet worden geladen. Probeer het over een paar minuten opnieuw.</p>';
  });
})();
