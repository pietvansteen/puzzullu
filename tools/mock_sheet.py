#!/usr/bin/env python3
"""
Local stand-in for apps-script/Puzzullu.gs, for testing /loggen/ without the real Sheet:
the same actions (addLog, addExemplaar, removeExemplaar, setMissing, setVideoUrl, setRating, addNkTijden, addAdventTijd),
written to testdata/*.csv. Started by MOCK=1 python3 tools/dev.py (port 8099, secret "test").
"""
import csv, http.server, json, os, re, unicodedata
from datetime import date, datetime

T = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "testdata")
SECRET = "test"


def rows(name):
    with open(os.path.join(T, name + ".csv"), encoding="utf-8") as f:
        r = list(csv.reader(f))
    return r[0], r[1:]


def save(name, header, data):
    with open(os.path.join(T, name + ".csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f); w.writerow(header); w.writerows(data)


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def dmy(d): return f"{d.day}-{d.month}-{d.year}"


def act(b):
    a = b["action"]
    if a == "addLog":
        h, d = rows("logs")
        nr = max(int(r[0][1:]) for r in d if r and r[0].startswith("L")) + 1
        y, m, dd = map(int, b["datum"].split("-"))
        row = dict(log_id=f"L{nr:04d}", exemplaar_id=b["exemplaar_id"], tijd=b["tijd"], datum=dmy(date(y, m, dd)),
                   makers=", ".join(sorted(b["makers"])), compleet="ja" if b["compleet"] == "ja" else str(b["compleet"]),
                   gefilmd="ja" if b["gefilmd"] else "nee", video_url="", ingevoerd_op=datetime.now().strftime("%d-%m-%Y %H:%M"),
                   en_anderen="ja" if b.get("anderen") else "")
        if b.get("anderen") and "en_anderen" not in h:
            h.append("en_anderen")
        d.append([row.get(c, "") for c in h]); save("logs", h, d)
        if b.get("missend") is not None:
            h2, d2 = rows("exemplaren"); i = h2.index("missende_stukjes")
            for r in d2:
                if r[0] == b["exemplaar_id"]: r[i] = str(b["missend"])
            save("exemplaren", h2, d2)
        return {"ok": True, "log_id": row["log_id"], "anderen": bool(b.get("anderen"))}
    if a == "addExemplaar":
        h, d = rows("exemplaren")
        extern = bool(b.get("extern"))
        own = b.get("van", "") if extern else ", ".join(sorted(b["eigenaren"]))
        status = "niet van ons" if extern else "in bezit"
        same = [r for r in d if r[1] == b["afbeelding_id"] and r[2] == str(b["stukjes"]) and r[3] == own
                and (r[6] == status) == extern]
        nr = max([int(r[4] or 1) for r in same], default=0) + 1
        wie = "-".join(filter(None, ["extern", slug(own)])) if extern else slug('-'.join(sorted(b['eigenaren'])))
        ex = f"{b['afbeelding_id']}-{b['stukjes']}-{wie}" + (f"-{nr}" if nr > 1 else "")
        d.append([ex, b["afbeelding_id"], str(b["stukjes"]), own, str(nr), "0", status, dmy(date.today()), dmy(date.today())])
        save("exemplaren", h, d)
        return {"ok": True, "exemplaar_id": ex, "volgnummer": nr}
    if a in ("removeExemplaar", "setMissing"):
        h, d = rows("exemplaren")
        col, val = ("status", "weg") if a == "removeExemplaar" else ("missende_stukjes", str(b["missend"]))
        for r in d:
            if r[0] == b["exemplaar_id"]: r[h.index(col)] = val
        save("exemplaren", h, d); return {"ok": True}
    if a == "setVideoUrl":
        h, d = rows("logs")
        for r in d:
            if r[0] == b["log_id"]: r[h.index("video_url")] = b["video_url"]; r[h.index("gefilmd")] = "ja"
        save("logs", h, d); return {"ok": True}
    if a == "setRating":
        h, d = rows("afbeeldingen")
        for r in d:
            if r[0] == b["afbeelding_id"]: r[h.index("rating")] = "" if b["rating"] is None else str(b["rating"])
        save("afbeeldingen", h, d); return {"ok": True}
    if a == "addNkTijden":
        h, d = rows("nk")
        low = [c.strip().lower() for c in h]
        col = lambda name: low.index(name)
        key = lambda afb, puz, jaar, cat, ronde: ((afb or slug(puz)), str(jaar), cat.lower(), ronde.lower())
        have = {key(r[col("afbeelding_id")], r[col("gemaakte puzzel")], r[col("jaartal")], r[col("team, duo, solo")], r[col("voorronde, finale")]) for r in d}
        added = 0
        for n in b.get("rijen", []):
            k = key(n["afbeelding_id"], n["puzzel"], n["jaar"], n["categorie"], n["ronde"])
            if k in have: continue
            row = {"gemaakte puzzel": n["puzzel"], "jaartal": str(n["jaar"]), "tijd 1e plek": n["tijd"], "team, duo, solo": n["categorie"],
                   "voorronde, finale": n["ronde"], "afbeelding_id": n["afbeelding_id"], "stukjes": str(n["stukjes"] or "")}
            d.append([row.get(c, "") for c in low]); have.add(k); added += 1
        save("nk", h, d); return {"ok": True, "added": added}
    if a == "addAdventTijd":
        kop = ["advent_id", "exemplaar_id", "dag", "makers", "tijd", "datum", "ingevoerd_op", "poging"]
        if not os.path.exists(os.path.join(T, "advent.csv")):
            save("advent", kop, [])
        h, d = rows("advent")
        _, exs = rows("exemplaren")
        box = next((r for r in exs if r[0] == b["exemplaar_id"]), None)
        if not box or not box[1].startswith("kerst-advent-kalender"):
            return {"error": "this box is not an advent calendar"}
        kal = {r[0] for r in exs if r[1] == box[1]}
        wie = b["makers"][0]
        ip = h.index("poging") if "poging" in h else None
        run = lambda r: int(r[ip]) if ip is not None and ip < len(r) and r[ip].strip() else 1
        alle_eigen = [r for r in d if r[1] in kal and r[3].lower() == wie.lower()]
        poging = max([run(r) for r in alle_eigen], default=1)
        eigen = [r for r in alle_eigen if run(r) == poging]
        if len({int(r[2]) for r in eigen}) >= 24:  # the newest run is complete: start the next one
            poging, eigen = poging + 1, []
        if any(int(r[2]) == b["dag"] for r in eigen):
            return {"error": f"dag {b['dag']} van {wie} staat er al"}
        nr = max([int(r[0][1:]) for r in d if r and r[0].startswith("A")], default=0) + 1
        y, m, dd = map(int, b["datum"].split("-"))
        rij = dict(advent_id=f"A{nr:04d}", exemplaar_id=b["exemplaar_id"], dag=str(b["dag"]), makers=wie, tijd=b["tijd"],
                   datum=dmy(date(y, m, dd)), ingevoerd_op=datetime.now().strftime("%d-%m-%Y %H:%M"),
                   poging=str(poging) if poging > 1 else "")
        d.append([rij.get(c, "") for c in h])
        save("advent", h, d)
        res = {"ok": True, "advent_id": f"A{nr:04d}", "poging": poging}
        alle = eigen + [d[-1]]
        if len({int(r[2]) for r in alle}) == 24:
            hl, dl = rows("logs")
            iso = lambda r: "-".join(reversed([x.zfill(2) for x in r[5].split("-")]))
            begin = min(iso(r) for r in alle)
            iso_log = lambda r: "-".join(reversed([x.zfill(2) for x in r[3].split("-")]))
            # a log of this calendar by this person from this run already (dated on or after its first day): none
            if not any(r[1] in kal and wie in [x.strip() for x in r[4].split(",")] and iso_log(r) >= begin for r in dl):
                tot = sum(sum(int(x) * f for x, f in zip(r[4].split(":"), (3600, 60, 1))) for r in alle)
                iso = lambda r: "-".join(reversed([x.zfill(2) for x in r[5].split("-")]))
                last = max(alle, key=iso)
                lnr = max(int(r[0][1:]) for r in dl if r and r[0].startswith("L")) + 1
                t = f"{tot // 3600}:{tot // 60 % 60:02d}:{tot % 60:02d}"
                row = dict(log_id=f"L{lnr:04d}", exemplaar_id=last[1], tijd=t, datum=last[5], makers=wie, compleet="ja",
                           gefilmd="nee", video_url="", ingevoerd_op=datetime.now().strftime("%d-%m-%Y %H:%M"))
                dl.append([row.get(c, "") for c in hl]); save("logs", hl, dl)
                res.update(log_id=row["log_id"], totaal=t)
        return res
    return {"error": "unknown action " + a}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        res = act(b) if b.get("secret") == SECRET else {"error": "wrong secret"}
        print(f"mock Sheet: {b.get('action')} -> {res}", flush=True)
        out = json.dumps(res).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)


    def log_message(self, fmt, *args):
        pass


http.server.HTTPServer(("127.0.0.1", 8099), Handler).serve_forever()
