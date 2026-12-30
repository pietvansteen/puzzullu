/* Puzzullu — helpers shared by all pages (window.PZ). */
(function () {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const getal = new Intl.NumberFormat("nl-NL");

  // seconds -> "u:mm:ss" (1:01:00, 0:59:26)
  function tijd(sec) {
    if (sec == null) return "";
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  // "2026-07-03" -> "03-07-2026"
  function datum(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}-${m}-${y}`;
  }

  // rating 1–5 -> ★★★☆☆
  const sterren = (n) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "");

  // a YouTube link (youtube.com, www./m.youtube.com, youtu.be); the API only saves these, the site only links these
  const youtube = (url) => /^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)\/\S{1,300}$/.test(url || "");

  let dataPromise = null;
  function data() {
    dataPromise = dataPromise || fetch("/data.json", { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`data.json: ${r.status}`);
      return r.json();
    });
    return dataPromise;
  }

  // the password for /loggen/, kept on this device after logging in once
  const ADMIN_KEY = "pz_admin";
  const admin = {
    get: () => { try { return localStorage.getItem(ADMIN_KEY) || ""; } catch (e) { return ""; } },
    set: (t) => { try { localStorage.setItem(ADMIN_KEY, t); } catch (e) { /* private window */ } },
    clear: () => { try { localStorage.removeItem(ADMIN_KEY); } catch (e) { /* ignore */ } },
  };

  // "Loggen" in the menu, only on devices with the password
  const nav = document.querySelector(".nav");
  if (nav && admin.get() && !nav.querySelector('a[href="/loggen/"]')) {
    const here = location.pathname.startsWith("/loggen");
    nav.insertAdjacentHTML("beforeend", `<a href="/loggen/"${here ? ' aria-current="page"' : ""}>Loggen</a>`);
  }

  // push messages on this device: "logs" ("Up-to-date blijven" on the statistics) and "advent" (the bell on /advent/).
  // One browser subscription for both; the server keeps per device which ones it wants, this device keeps the same
  // list in localStorage, and the service worker /sw.js reads it (Cache Storage) to show only those.
  const SOORTEN = "pz-meldingen";
  const leesSoorten = () => { try { return JSON.parse(localStorage.getItem(SOORTEN)); } catch (e) { return null; } };
  const meldingen = {
    // can this browser get them at all? (an iPhone only as an app on the home screen)
    kan: () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    iphoneZonderApp: () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone
      && !matchMedia("(display-mode: standalone)").matches,
    geblokkeerd: () => "Notification" in window && Notification.permission === "denied",
    async abonnement() {
      if (!meldingen.kan()) return null;
      const reg = await navigator.serviceWorker.getRegistration("/");
      return reg ? reg.pushManager.getSubscription() : null;
    },
    // the kinds this device wants; a device from before the choice (subscribed, no list) only has "logs"
    async soorten() {
      const sub = await meldingen.abonnement().catch(() => null);
      if (!sub) return [];
      const l = leesSoorten();
      return Array.isArray(l) ? l : ["logs"];
    },
    async isAan(soort = "logs") { return (await meldingen.soorten()).includes(soort); },
    async bewaarSoorten(l) {
      try { localStorage.setItem(SOORTEN, JSON.stringify(l)); } catch (e) { /* private window */ }
      try { await (await caches.open("pz-push")).put("/pz-push/soorten", new Response(JSON.stringify(l))); } catch (e) { /* no caches */ }
    },
    // the endpoint of this device when it gets messages, so a log from here doesn't notify itself
    async endpoint() {
      try { return ((await meldingen.abonnement()) || {}).endpoint || ""; } catch (e) { return ""; }
    },
    async aan(soort = "logs") {
      const oud = await meldingen.soorten();
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Je hebt meldingen niet toegestaan.");
      let sub = await reg.pushManager.getSubscription();
      const nieuw = !sub;
      if (!sub) {
        const r = await fetch("/api/push/sleutel", { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(meldingen.fout(r, j));
        const raw = atob(j.sleutel.replace(/-/g, "+").replace(/_/g, "/"));
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
      }
      try {
        await meldingen.melden("/api/push/aan", sub, soort);
      } catch (e) {
        if (nieuw) await sub.unsubscribe().catch(() => {}); // the server doesn't know this device, so it is not on
        throw e;
      }
      await meldingen.bewaarSoorten([...new Set([...oud, soort])]);
      // what is on the site now counts as seen, so the first message is about something new
      await meldingen.gezien(undefined, soort);
    },
    async uit(soort = "logs") {
      const sub = await meldingen.abonnement();
      if (!sub) return;
      const rest = (await meldingen.soorten()).filter((x) => x !== soort);
      await meldingen.melden("/api/push/uit", sub, soort).catch(() => {});
      await meldingen.bewaarSoorten(rest);
      if (!rest.length) await sub.unsubscribe();
    },
    // with the device's public keys, so the server can put the puzzle itself in the (encrypted) message
    async melden(pad, sub, soort = "logs") {
      const r = await fetch(pad, { method: "POST", headers: { "Content-Type": "application/json" }, 
        body: JSON.stringify({ endpoint: sub.endpoint, soort, sleutels: sub.toJSON().keys }) });
      if (!r.ok) throw new Error(meldingen.fout(r, await r.json().catch(() => ({}))));
    },
    fout: (r, j) => (r.status === 404 ? "Meldingen zijn nog niet klaar op de server. Probeer het later nog een keer."
      : j.error || "De server is niet bereikbaar."),
    // on this device it is on: tell the server again (it may have lost it, or never got it)
    async opnieuw() {
      const sub = await meldingen.abonnement();
      if (!sub) return;
      const l = await meldingen.soorten();
      await meldingen.bewaarSoorten(l);
      for (const soort of l) await meldingen.melden("/api/push/aan", sub, soort);
    },
    // the highest log (or advent) number this device knows (the service worker reads it to tell what is new);
    // without n: the newest one on the site now
    async gezien(n, soort = "logs") {
      try {
        const lijst = soort === "advent" ? "advent" : "logs";
        if (n == null) n = Math.max(0, ...((await data())[lijst] || []).map((l) => Number(String(l.id).replace(/\D/g, "")) || 0));
        await (await caches.open("pz-push")).put(lijst === "advent" ? "/pz-push/gezien-advent" : "/pz-push/gezien", new Response(String(n)));
      } catch (e) { /* no caches in a private window: then a message may also mention older ones */ }
    },
  };

  // A tapped push message: the service worker keeps the address (/pz-push/open), because a phone may show the app's home
  // page, or the page that was open, instead. The visible page that takes it (once, within a minute) goes there.
  const begin = location.href;
  async function openMelding(eerste) {
    if (document.visibilityState !== "visible") return;
    try {
      const c = await caches.open("pz-push");
      const r = await c.match("/pz-push/open");
      if (!r) return;
      const { url, t } = await r.json();
      if (!(await c.delete("/pz-push/open")) || Date.now() - t > 60000) return;
      if (eerste && url === begin) return;              // this page was opened with the right address
      const doel = new URL(url, location.origin);
      if (doel.origin !== location.origin) return;
      const puzzel = doel.searchParams.get("puzzel");
      // someone may be entering a time here: show the puzzle on top of the form, so nothing is lost
      if (puzzel && location.pathname.startsWith("/loggen") && window.PZR) return void await window.PZR.toonLog(puzzel);
      location.assign(doel.href);
    } catch (e) { /* no caches in a private window */ }
  }
  if ("caches" in window && "serviceWorker" in navigator) {
    const kijk = () => { openMelding(); setTimeout(openMelding, 600); setTimeout(openMelding, 2000); };
    openMelding(true).then(() => { setTimeout(openMelding, 600); setTimeout(openMelding, 2000); });
    document.addEventListener("visibilitychange", kijk);
    window.addEventListener("pageshow", (ev) => { if (ev.persisted) kijk(); });
    navigator.serviceWorker.addEventListener("message", (ev) => { if (ev.data === "pz-open") openMelding(); });
    navigator.serviceWorker.startMessages();
    // a new sw.js is picked up on every page, also when the app stays open for days
    navigator.serviceWorker.getRegistration("/").then((r) => r && r.update()).catch(() => {});
  }

  // "Advent" in the menu in December (until Driekoningen); the page itself is always there
  const nu = new Date();
  if (nav && (nu.getMonth() === 11 || (nu.getMonth() === 0 && nu.getDate() <= 6)) && !nav.querySelector('a[href="/advent/"]')) {
    const loggen = nav.querySelector('a[href="/loggen/"]');
    const hier = location.pathname.startsWith("/advent");
    (loggen || nav.lastElementChild).insertAdjacentHTML(loggen ? "beforebegin" : "afterend", `<a href="/advent/"${hier ? ' aria-current="page"' : ""}>Advent</a>`);
  }

  // whose box, as plain text (escape it): "Dixie & Lauren", "niet van ons · Vakantiehuis Texel" (a box of someone
  // outside the group, status "niet van ons" in the Sheet) or "geen eigenaar"
  const eigenaar = (e) => e.extern ? ["niet van ons", e.van].filter(Boolean).join(" · ")
    : e.eigenaren.length ? e.eigenaren.join(" & ") : "geen eigenaar";
  // the same as a note under a time: "doos van Dixie & Lauren", "niet van ons · …", "doos van niemand"
  const doosVan = (e) => e.extern ? eigenaar(e) : `doos van ${e.eigenaren.length ? e.eigenaren.join(" & ") : "niemand"}`;

  window.PZ = { esc, getal: (n) => getal.format(n), tijd, datum, sterren, data, admin, youtube, meldingen, eigenaar, doosVan };
})();
