/* Puzzullu — service worker, only for push messages ("Up-to-date blijven" on /statistieken/, the bell on /advent/).
   The server sends an empty message when a puzzle is logged or an advent time is added; this worker then fetches
   /data.json itself and shows the newest log(s) and/or advent time(s), only the kinds this device asked for. It does not cache the site or touch any page request. */
"use strict";

const OPSLAG = "pz-push";           // per kind the highest number this device has seen, so it knows what is new
const GEZIEN = { logs: "/pz-push/gezien", advent: "/pz-push/gezien-advent" };

const nr = (l) => Number(String(l.id).replace(/\D/g, "")) || 0;

async function gezien(soort, n) {
  const c = await caches.open(OPSLAG);
  if (n != null) return c.put(GEZIEN[soort], new Response(String(n)));
  const r = await c.match(GEZIEN[soort]);
  return r ? Number(await r.text()) || 0 : 0;
}

// which messages this device wants ("logs", "advent"); written by the page (shared.js), only "logs" before the choice
async function soorten() {
  try {
    const r = await (await caches.open(OPSLAG)).match("/pz-push/soorten");
    const l = r ? JSON.parse(await r.text()) : null;
    return Array.isArray(l) && l.length ? l : ["logs"];
  } catch (e) {
    return ["logs"];
  }
}

const tijd = (sec) => (sec == null ? "" : `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`);
const kort = (sec) => (sec == null ? "" : sec < 3600 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : tijd(sec));
const wie = (m) => (m.length < 2 ? m.join("") : `${m.slice(0, -1).join(", ")} & ${m[m.length - 1]}`);

function logBericht(d, nieuw, logs) {
  const afb = Object.fromEntries(d.afbeeldingen.map((a) => [a.id, a]));
  const ex = Object.fromEntries(d.exemplaren.map((e) => [e.id, e]));
  const l = nieuw[0] || logs[0];
  const e = ex[l.exemplaar] || {};
  const a = afb[e.afbeelding] || {};
  const regels = [`${a.en || a.nl || "Een puzzel"}${e.stukjes ? ` (${e.stukjes})` : ""}`,
    [wie(l.makers), tijd(l.sec)].filter(Boolean).join(" · ")];
  if (nieuw.length > 1) regels.push(`En nog ${nieuw.length - 1} ${nieuw.length === 2 ? "andere puzzel" : "andere puzzels"}.`);
  return { titel: "Nieuwe puzzel gelegd! 🧩", tekst: regels.join("\n"), tag: "pz-log", url: "/statistieken/" };
}

// "Hanna: dag 3 in 4:12, snelste van de dag!"
function adventBericht(d, nieuw, alle) {
  const jaarVan = {};
  const afb = Object.fromEntries(d.afbeeldingen.map((a) => [a.id, a]));
  for (const e of d.exemplaren) jaarVan[e.id] = (afb[e.afbeelding] || {}).jaar;
  const regel = (x) => {
    const zelfde = alle.filter((y) => y.dag === x.dag && jaarVan[y.exemplaar] === jaarVan[x.exemplaar] && y.sec != null);
    const snelst = x.sec != null && zelfde.length > 1 && zelfde.every((y) => y.sec >= x.sec);
    return `${x.maker}: dag ${x.dag} in ${kort(x.sec)}${snelst ? ", snelste van de dag!" : ""}`;
  };
  const l = nieuw.length ? nieuw : [alle[0]];
  const regels = l.slice(0, 3).map(regel);
  if (l.length > 3) regels.push(`En nog ${l.length - 3} andere.`);
  return { titel: "Nieuwe adventtijd! 🎄", tekst: regels.join("\n"), tag: "pz-advent", url: "/advent/" };
}

// one push can be about new logs, new advent times or both: one message per kind this device wants
async function berichten() {
  const wil = await soorten();
  try {
    const d = await (await fetch("/data.json", { cache: "no-store" })).json();
    const uit = [];
    const lijsten = { logs: [...d.logs].sort((x, y) => nr(y) - nr(x)), advent: [...(d.advent || [])].sort((x, y) => nr(y) - nr(x)) };
    const nieuw = {};
    for (const soort of ["logs", "advent"]) {
      const l = lijsten[soort];
      if (!wil.includes(soort) || !l.length) continue;
      const vorig = await gezien(soort);
      // advent rows typed into the Sheet (history, an old run) have no "ingevoerd" and are not news
      nieuw[soort] = vorig ? l.filter((x) => nr(x) > vorig && (soort === "logs" || x.ingevoerd)) : [];
      await gezien(soort, nr(l[0]));
    }
    if (nieuw.advent && nieuw.advent.length) uit.push(adventBericht(d, nieuw.advent, lijsten.advent));
    if (nieuw.logs && nieuw.logs.length) uit.push(logBericht(d, nieuw.logs, lijsten.logs));
    // nothing new found (a first message, or this device saw it already): the newest of what it wants
    if (!uit.length) uit.push(wil.includes("logs") && lijsten.logs.length ? logBericht(d, [], lijsten.logs)
      : adventBericht(d, [], lijsten.advent));
    return uit;
  } catch (err) {
    return [wil.includes("logs") ? { titel: "Nieuwe puzzel gelegd! 🧩", tekst: "Kijk op Puzzullu welke het is.", tag: "pz-log", url: "/statistieken/" }
      : { titel: "Nieuwe adventtijd! 🎄", tekst: "Kijk op Puzzullu wie het was.", tag: "pz-advent", url: "/advent/" }];
  }
}

self.addEventListener("push", (ev) => {
  ev.waitUntil(berichten().then((l) => Promise.all(l.map(({ titel, tekst, tag, url }) => self.registration.showNotification(titel, {
    body: tekst, icon: "/icons/icon-192.png", tag, data: { url },
  })))));
});

self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const url = new URL(ev.notification.data && ev.notification.data.url || "/", self.location.origin).href;
  ev.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ramen) => {
    const open = ramen.find((r) => r.url === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});

// a new version of this file takes over at once
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));
