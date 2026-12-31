/*
 * Puzzullu: writes to the tabs Afbeeldingen, Exemplaren, Logs, Advent, NK-tijden and Personen of "Jan van Haasteren Puzzel Collectie 3.0".
 * Called by the API (api/api.py, from the password page /loggen/); it is a web app bound to the Sheet.
 *
 * Setup (once), see the README:
 *   1. In the Sheet: Extensions > Apps Script, add a script file (+ > Script) called Puzzullu and paste this file in it.
 *      The project must have no other doPost.
 *   2. Project Settings > Script properties: add SECRET with a long random value.
 *   3. Deploy > New deployment > Web app: execute as Me, access Anyone. Copy the /exec URL.
 *   4. On the server, in .env: SHEET_WRITE_URL=<the /exec URL> and SHEET_WRITE_SECRET=<the same SECRET>.
 * After changing this file: Deploy > Manage deployments > edit > New version (the URL stays the same).
 *
 * Request body (JSON): {"secret", "id" (to recognise a retry), "action", ...the fields of that action}
 *   addLog            exemplaar_id, tijd "u:mm:ss" | "", datum "YYYY-MM-DD", makers [names], compleet "ja" | number,
 *                     gefilmd true/false, missend (missing pieces of the box from now on) | null = unchanged
 *                     anderen true/false: more people helped than the makers (column en_anderen, made when missing)
 *                     -> {ok, log_id, anderen}
 *   addExemplaar      afbeelding_id, stukjes, eigenaren [names]  -> {ok, exemplaar_id, volgnummer}
 *                     or extern: true, van "" (not ours: status "niet van ons", eigenaar = who, no person)
 *   removeExemplaar   exemplaar_id                              -> status "weg" (the row and its logs stay)
 *   setMissing        exemplaar_id, missend (number)
 *   setVideoUrl       log_id, video_url                         -> also gefilmd "ja"
 *   setRating         afbeelding_id, rating 1..5 | null
 *   addAfbeeldingen   afbeeldingen [{afbeelding_id, titel_en, titel_nl, tekenaar, jaar, bron, jvh_url}]  -> {ok, added}
 *   addNkTijden       rijen [{puzzel, jaar, tijd "u:mm:ss", categorie "Team"|"Duo"|"Solo", ronde "Voorronde"|"Finale",
 *                     afbeelding_id, stukjes}] (from the sync, read on nklegpuzzelen.nl)  -> {ok, added}
 *                     a row that is already there (same puzzle or same time, in that year, category and round) is skipped
 *   addAdventTijd     exemplaar_id (a box of an advent calendar), dag 1..24, makers [one name], tijd "u:mm:ss",
 *                     datum "YYYY-MM-DD"  -> {ok, advent_id, log_id?, totaal?}
 *                     One day of the calendar (54 pieces) in the tab Advent, never twice the same day of the same person
 *                     in the same run (column poging, empty = 1) of the same calendar. It goes into that person's newest
 *                     run; when that run has all 24 days, it starts the next run (poging + 1). With a person's 24th day it also adds the whole calendar to Logs: solo, the
 *                     sum of the 24 day times, on the box and the date of the last day done; not when that person already
 *                     has a log of that calendar dated on or after the first day of this run (logged by hand).
 *                     Answer also has poging (the run the day went into). The tab Advent is made when it is missing.
 * Answer: {"ok": true, ...} or {"error": "..."}
 *
 * Columns are found by their name in row 1, so the order of the columns in the Sheet does not matter.
 * IDs and dates are made here; a new row goes in the first empty row below the last one with an ID.
 */

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return pzAnswer({ error: "invalid JSON" });
  }
  const secret = PropertiesService.getScriptProperties().getProperty("SECRET");
  if (!secret || body.secret !== secret) return pzAnswer({ error: "wrong secret" });

  // The same request twice (a retry after a slow answer) gives the first answer again instead of a second row.
  const cache = CacheService.getScriptCache();
  const id = body.id ? "pz:" + String(body.id).slice(0, 64) : "";
  const seen = id && cache.get(id);
  if (seen) return pzAnswer(JSON.parse(seen));

  const actions = { addLog: pzAddLog, addExemplaar: pzAddExemplaar, removeExemplaar: pzRemoveExemplaar,
    setMissing: pzSetMissing, setVideoUrl: pzSetVideoUrl, setRating: pzSetRating, addAfbeeldingen: pzAddAfbeeldingen,
    addNkTijden: pzAddNkTijden, addAdventTijd: pzAddAdventTijd };
  const action = actions[body.action];
  if (!action) return pzAnswer({ error: "unknown action " + body.action });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const result = action(body);
    SpreadsheetApp.flush();
    if (id && result.ok) cache.put(id, JSON.stringify(result), 600);
    return pzAnswer(result);
  } catch (err) {
    return pzAnswer({ error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- actions

function pzAddLog(b) {
  const ex = pzTab("Exemplaren");
  const exRow = pzFind(ex, "exemplaar_id", b.exemplaar_id);
  if (!exRow) throw new Error("unknown box " + b.exemplaar_id);
  const makers = pzNames(b.makers);
  if (!makers.length) throw new Error("who did it?");
  if (b.tijd && !/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(b.tijd)) throw new Error("time must be u:mm:ss");

  const logs = pzTab("Logs");
  if (b.anderen && !pzHeader(logs).en_anderen) {
    const col = logs.getLastColumn() + 1;
    if (col > logs.getMaxColumns()) logs.insertColumnAfter(logs.getMaxColumns());
    logs.getRange(1, col).setValue("en_anderen");
  }
  const logId = pzNextId(logs, "log_id", "L");
  pzAppend(logs, "log_id", {
    log_id: logId,
    exemplaar_id: b.exemplaar_id,
    tijd: b.tijd ? "'" + b.tijd : "", // as text, so 27:23:12 stays a duration and not a time of day
    datum: pzDate(b.datum),
    makers: makers.join(", "),
    compleet: b.compleet === "ja" || b.compleet === 0 ? "ja" : String(b.compleet),
    gefilmd: b.gefilmd ? "ja" : "nee",
    video_url: "",
    ingevoerd_op: new Date(),
    en_anderen: b.anderen ? "ja" : "",
  }, { datum: "d-m-yyyy", ingevoerd_op: "d-m-yyyy hh:mm" });

  if (b.missend != null && b.missend !== "") pzSet(ex, exRow, { missende_stukjes: Number(b.missend), gewijzigd_op: new Date() });
  pzAddPersons(makers);
  return { ok: true, log_id: logId, anderen: !!b.anderen };
}

function pzAddExemplaar(b) {
  const afb = pzTab("Afbeeldingen");
  if (!pzFind(afb, "afbeelding_id", b.afbeelding_id)) throw new Error("unknown picture " + b.afbeelding_id);
  const stukjes = Number(b.stukjes);
  if (!(stukjes > 0)) throw new Error("how many pieces?");
  // extern: not ours (holiday home, puzzle cafe): eigenaar only says who (optional), never a person
  const extern = !!b.extern;
  const van = String(b.van || "").replace(/\s+/g, " ").trim();
  if (/^[=+\-@]/.test(van)) throw new Error("a name may not start with = + - @");
  const eigenaren = extern ? [] : pzNames(b.eigenaren);
  if (!extern && !eigenaren.length) throw new Error("whose box is it?");

  const ex = pzTab("Exemplaren");
  const rows = pzRows(ex);
  const isExtern = (r) => String(r.status).replace(/\s+/g, " ").trim().toLowerCase() === "niet van ons";
  const owners = extern ? van.toLowerCase() : eigenaren.join(", ").toLowerCase();
  // the same owner(s) with the same version already: this is box 2 (3, ...)
  let volgnummer = 1;
  rows.forEach((r) => {
    const zelfde = extern ? isExtern(r) && String(r.eigenaar).replace(/\s+/g, " ").trim().toLowerCase() === owners
      : !isExtern(r) && pzNames(String(r.eigenaar).split(",")).join(", ").toLowerCase() === owners;
    if (r.afbeelding_id === b.afbeelding_id && Number(r.stukjes) === stukjes && zelfde) {
      volgnummer = Math.max(volgnummer, (Number(r.volgnummer) || 1) + 1);
    }
  });
  const ids = new Set(rows.map((r) => r.exemplaar_id));
  const wie = extern ? ["extern", pzSlug(van)].filter(Boolean).join("-") : pzSlug(eigenaren.join("-"));
  let exId = [b.afbeelding_id, stukjes, wie].join("-") + (volgnummer > 1 ? "-" + volgnummer : "");
  for (let n = 2; ids.has(exId); n++) exId = exId.replace(/-\d+$/, "") + "-" + n;
  const today = new Date();
  pzAppend(ex, "exemplaar_id", {
    exemplaar_id: exId, afbeelding_id: b.afbeelding_id, stukjes: stukjes, eigenaar: extern ? van : eigenaren.join(", "),
    volgnummer: volgnummer, missende_stukjes: 0, status: extern ? "niet van ons" : "in bezit", toegevoegd_op: today, gewijzigd_op: today,
  }, { toegevoegd_op: "d-m-yyyy", gewijzigd_op: "d-m-yyyy" });
  if (!extern) pzAddPersons(eigenaren);
  return { ok: true, exemplaar_id: exId, volgnummer: volgnummer };
}

function pzRemoveExemplaar(b) {
  const ex = pzTab("Exemplaren");
  const row = pzFind(ex, "exemplaar_id", b.exemplaar_id);
  if (!row) throw new Error("unknown box " + b.exemplaar_id);
  pzSet(ex, row, { status: "weg", gewijzigd_op: new Date() });
  return { ok: true };
}

function pzSetMissing(b) {
  const ex = pzTab("Exemplaren");
  const row = pzFind(ex, "exemplaar_id", b.exemplaar_id);
  if (!row) throw new Error("unknown box " + b.exemplaar_id);
  const n = Number(b.missend);
  if (!(n >= 0)) throw new Error("missing pieces must be 0 or more");
  pzSet(ex, row, { missende_stukjes: n, gewijzigd_op: new Date() });
  return { ok: true };
}

function pzSetVideoUrl(b) {
  const logs = pzTab("Logs");
  const row = pzFind(logs, "log_id", b.log_id);
  if (!row) throw new Error("unknown log " + b.log_id);
  if (!/^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)\/\S{1,300}$/.test(b.video_url || "")) throw new Error("only YouTube links");
  pzSet(logs, row, { video_url: b.video_url, gefilmd: "ja" });
  return { ok: true };
}

function pzSetRating(b) {
  const afb = pzTab("Afbeeldingen");
  const row = pzFind(afb, "afbeelding_id", b.afbeelding_id);
  if (!row) throw new Error("unknown picture " + b.afbeelding_id);
  const r = b.rating == null || b.rating === "" ? "" : Number(b.rating);
  if (r !== "" && !(r >= 1 && r <= 5 && Math.round(r) === r)) throw new Error("rating goes from 1 to 5");
  pzSet(afb, row, { rating: r });
  return { ok: true };
}

function pzAddAfbeeldingen(b) {
  const afb = pzTab("Afbeeldingen");
  const have = new Set(pzColumn(afb, "afbeelding_id"));
  let added = 0;
  (b.afbeeldingen || []).forEach((a) => {
    if (!a.afbeelding_id || have.has(a.afbeelding_id)) return;
    pzAppend(afb, "afbeelding_id", {
      afbeelding_id: a.afbeelding_id, titel_en: a.titel_en || "", titel_nl: a.titel_nl || "", tekenaar: a.tekenaar || "",
      jaar: a.jaar || "", rating: "", bron: a.bron || "", jvh_url: a.jvh_url || "", opmerking: "",
    }, {});
    have.add(a.afbeelding_id);
    added++;
  });
  return { ok: true, added: added };
}

// NK-tijden has no ID column: a row is there already when the same puzzle (picture id, or the name) or the same
// winning time is in it for that year, category and round. Columns: Gemaakte puzzel, Jaartal, Tijd 1e plek,
// "Team, duo, solo", "Voorronde, finale", afbeelding_id, stukjes.
function pzAddNkTijden(b) {
  const nk = pzTab("NK-tijden");
  const k = (puzzel, jaar, cat, ronde) => [String(puzzel).trim().toLowerCase(), String(jaar).trim(),
    String(cat).trim().toLowerCase(), String(ronde).trim().toLowerCase()].join("|");
  const sec = (t) => String(t).trim().split(":").reduce((n, x) => n * 60 + Number(x), 0);
  const have = new Set();
  pzRows(nk).forEach((r) => {
    const rest = [r["jaartal"], r["team, duo, solo"], r["voorronde, finale"]];
    if (r["afbeelding_id"]) have.add(k(r["afbeelding_id"], ...rest));
    have.add(k(r["gemaakte puzzel"], ...rest));
    if (r["tijd 1e plek"]) have.add(k("t" + sec(r["tijd 1e plek"]), ...rest));
  });
  let added = 0;
  (b.rijen || []).forEach((n) => {
    if (!n.puzzel || !/^\d+:\d{2}:\d{2}$/.test(n.tijd || "")) return;
    const rest = [n.jaar, n.categorie, n.ronde];
    const keys = [k(n.puzzel, ...rest), k("t" + sec(n.tijd), ...rest)].concat(n.afbeelding_id ? [k(n.afbeelding_id, ...rest)] : []);
    if (keys.some((x) => have.has(x))) return;
    pzAppend(nk, "gemaakte puzzel", {
      "gemaakte puzzel": String(n.puzzel).replace(/^[=+\-@]/, "'$&"), "jaartal": Number(n.jaar), "tijd 1e plek": n.tijd,
      "team, duo, solo": n.categorie, "voorronde, finale": n.ronde, "afbeelding_id": n.afbeelding_id || "",
      "stukjes": n.stukjes ? Number(n.stukjes) : "",
    }, { "tijd 1e plek": "[h]:mm:ss" });
    keys.forEach((x) => have.add(x));
    added++;
  });
  return { ok: true, added: added };
}

const PZ_ADVENT_KOP = ["advent_id", "exemplaar_id", "dag", "makers", "tijd", "datum", "ingevoerd_op", "poging"];

function pzAddAdventTijd(b) {
  const ex = pzTab("Exemplaren");
  const boxes = pzRows(ex);
  const box = boxes.find((r) => r.exemplaar_id === String(b.exemplaar_id || "").trim());
  if (!box) throw new Error("unknown box " + b.exemplaar_id);
  if (!/^kerst-advent-kalender/.test(box.afbeelding_id)) throw new Error("this box is not an advent calendar");
  const dag = Number(b.dag);
  if (!(dag >= 1 && dag <= 24 && Math.round(dag) === dag)) throw new Error("day goes from 1 to 24");
  const makers = pzNames(b.makers);
  if (makers.length !== 1) throw new Error("an advent day is always done by one person");
  const wie = makers[0];
  if (!/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(b.tijd || "")) throw new Error("time must be u:mm:ss");

  let adv = SpreadsheetApp.getActive().getSheetByName("Advent");
  if (!adv) {
    adv = SpreadsheetApp.getActive().insertSheet("Advent");
    adv.getRange(1, 1, 1, PZ_ADVENT_KOP.length).setValues([PZ_ADVENT_KOP]);
    adv.setFrozenRows(1);
  }
  // the calendar is the picture of the box; the same person may use another box of the same calendar
  const kalender = box.afbeelding_id;
  const vanKalender = new Set(boxes.filter((r) => r.afbeelding_id === kalender).map((r) => r.exemplaar_id));
  const alleEigen = pzRows(adv).filter((r) => r.advent_id && vanKalender.has(r.exemplaar_id)
    && String(r.makers).trim().toLowerCase() === wie.toLowerCase());
  // a second run through the same calendar is started by hand in the Sheet (poging 2); new days go into the newest run
  const run = (r) => Number(r.poging) || 1;
  let poging = alleEigen.reduce((n, r) => Math.max(n, run(r)), 1);
  let eigen = alleEigen.filter((r) => run(r) === poging);
  // the newest run is complete: this day starts the next one
  if (new Set(eigen.map((r) => Number(r.dag))).size >= 24) { poging += 1; eigen = []; }
  if (eigen.some((r) => Number(r.dag) === dag)) throw new Error("dag " + dag + " van " + wie + " staat er al");

  const adventId = pzNextId(adv, "advent_id", "A");
  pzAppend(adv, "advent_id", {
    advent_id: adventId, exemplaar_id: box.exemplaar_id, dag: dag, makers: wie, tijd: "'" + b.tijd,
    datum: pzDate(b.datum), ingevoerd_op: new Date(), poging: poging > 1 ? poging : "",
  }, { datum: "d-m-yyyy", ingevoerd_op: "d-m-yyyy hh:mm" });
  pzAddPersons(makers);

  // the 24th day: the whole calendar as a log, unless this person has one of this calendar already
  const alle = eigen.concat([{ exemplaar_id: box.exemplaar_id, dag: String(dag), tijd: b.tijd, datum: b.datum, nieuw: true }]);
  const dagen = new Set(alle.map((r) => Number(r.dag)));
  if (dagen.size < 24) return { ok: true, advent_id: adventId, poging: poging };
  const sec = (t) => String(t).replace(/^'/, "").trim().split(":").reduce((n, x) => n * 60 + Number(x), 0);
  const totaal = alle.reduce((n, r) => n + sec(r.tijd), 0);
  // dates: the Sheet gives Date objects or d-m-yyyy text, the new day comes as yyyy-mm-dd
  const iso = (r) => {
    if (r.nieuw) return r.datum;
    if (r.datum instanceof Date) return Utilities.formatDate(r.datum, Session.getScriptTimeZone(), "yyyy-MM-dd");
    return (/^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(String(r.datum)) || []).slice(1).reverse()
      .map((x, i) => (i ? x.padStart(2, "0") : x)).join("-");
  };
  // a log of this calendar by this person already (logged by hand): no second one. The first run counts any log of the
  // calendar (day times are often entered afterwards, dated the day they are entered, for a total logged back then);
  // a later run only one dated on or after the run's first day
  const begin = alle.map(iso).filter(Boolean).sort()[0] || "";
  const logs = pzTab("Logs");
  const alGelogd = pzRows(logs).some((r) => vanKalender.has(r.exemplaar_id)
    && pzNames(String(r.makers).split(",")).some((m) => m.toLowerCase() === wie.toLowerCase())
    && (poging <= 1 || iso(r) >= begin));
  if (alGelogd || !(totaal > 0)) return { ok: true, advent_id: adventId, poging: poging };
  // the last day done: the latest date, the newest row on a tie
  const laatste = alle.reduce((x, r) => (iso(r) >= iso(x) ? r : x));
  const u = Math.floor(totaal / 3600), m = Math.floor(totaal / 60) % 60, s = totaal % 60;
  const tijd = u + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  const logId = pzNextId(logs, "log_id", "L");
  pzAppend(logs, "log_id", {
    log_id: logId, exemplaar_id: laatste.exemplaar_id, tijd: "'" + tijd, datum: pzDate(iso(laatste) || b.datum),
    makers: wie, compleet: "ja", gefilmd: "nee", video_url: "", ingevoerd_op: new Date(),
  }, { datum: "d-m-yyyy", ingevoerd_op: "d-m-yyyy hh:mm" });
  return { ok: true, advent_id: adventId, poging: poging, log_id: logId, totaal: tijd };
}

// ---------------------------------------------------------------- helpers

// the next id in a column of ids like L0535 or A0001
function pzNextId(sheet, column, letter) {
  let nr = 0;
  const re = new RegExp("^" + letter + "(\\d+)$");
  pzColumn(sheet, column).forEach((v) => { const m = re.exec(v); if (m) nr = Math.max(nr, Number(m[1])); });
  return letter + String(nr + 1).padStart(4, "0");
}

function pzTab(name) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error("no tab called " + name);
  return sheet;
}

// column numbers by header name: {"log_id": 1, ...}
function pzHeader(sheet) {
  const names = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const cols = {};
  names.forEach((n, i) => { if (n.trim()) cols[n.trim().toLowerCase()] = i + 1; });
  return cols;
}

function pzColumn(sheet, name) {
  const col = pzHeader(sheet)[name];
  if (!col) throw new Error("no column " + name + " in " + sheet.getName());
  const n = sheet.getLastRow() - 1;
  return n > 0 ? sheet.getRange(2, col, n, 1).getDisplayValues().map((r) => r[0].trim()) : [];
}

function pzRows(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n <= 0) return [];
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map((h) => h.trim().toLowerCase());
  return sheet.getRange(2, 1, n, header.length).getDisplayValues()
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i].trim()])));
}

// row number of the row whose column `name` is `value`, or 0
function pzFind(sheet, name, value) {
  const i = pzColumn(sheet, name).indexOf(String(value || "").trim());
  return i < 0 ? 0 : i + 2;
}

function pzSet(sheet, row, values) {
  const cols = pzHeader(sheet);
  Object.keys(values).forEach((k) => {
    if (!cols[k]) throw new Error("no column " + k + " in " + sheet.getName());
    const cell = sheet.getRange(row, cols[k]);
    if (values[k] instanceof Date) cell.setNumberFormat("d-m-yyyy");
    cell.setValue(values[k]);
  });
}

// a new row in the first empty row below the last row with an ID
function pzAppend(sheet, idName, values, formats) {
  const ids = pzColumn(sheet, idName);
  let last = 0;
  ids.forEach((v, i) => { if (v) last = i + 1; });
  const row = last + 2;
  if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 50);
  const cols = pzHeader(sheet);
  Object.keys(values).forEach((k) => {
    if (!cols[k]) return; // a column that is not in this Sheet is skipped
    const cell = sheet.getRange(row, cols[k]);
    if (formats[k]) cell.setNumberFormat(formats[k]);
    cell.setValue(values[k]);
  });
  return row;
}

// "YYYY-MM-DD" -> a date at midnight in the Sheet's own time zone
function pzDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) throw new Error("date must be YYYY-MM-DD");
  return Utilities.parseDate(iso, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), "yyyy-MM-dd");
}

// names as the site writes them: trimmed, capital first, no doubles; never something Sheets reads as a formula
function pzNames(list) {
  const seen = new Set();
  return (list || []).map((n) => String(n).replace(/\s+/g, " ").trim()).filter(Boolean)
    .map((n) => { if (/^[=+\-@]/.test(n)) throw new Error("a name may not start with = + - @"); return n; })
    .map((n) => n.charAt(0).toUpperCase() + n.slice(1))
    .filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "nl"));
}

function pzSlug(s) {
  return String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// new names go to the Personen tab (for the lists), when there is one
function pzAddPersons(names) {
  const sheet = SpreadsheetApp.getActive().getSheetByName("Personen");
  if (!sheet) return;
  const have = new Set(pzColumn(sheet, "naam").map((n) => n.toLowerCase()));
  names.forEach((n) => {
    if (!have.has(n.toLowerCase())) {
      pzAppend(sheet, "naam", { naam: n }, {});
      have.add(n.toLowerCase());
    }
  });
}

function pzAnswer(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
