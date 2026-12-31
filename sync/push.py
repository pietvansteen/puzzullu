"""
Web push, standard library only. The message holds the new logs and advent times themselves, so the service worker
(site/sw.js) can show them without fetching anything. It is encrypted for that one device (RFC 8291: ECDH on P-256, HKDF,
AES-128-GCM) and signed with the server's key (VAPID, ES256), both in plain Python.
A device of which we do not have the keys yet gets an empty message; its service worker then fetches /data.json itself
and sends its keys to the API.

Files next to data.json (the API writes the first two, the sync reads them):
  push.json       {"abonnees": [{"endpoint", "sinds", "wil": ["logs", "advent"], "sleutels": {"p256dh", "auth"}}]}
                  devices that want a message (without "wil": only logs; without "sleutels": an empty message)
  push-stil.json  {"<log or advent id>": {"e": endpoint, "t": time}}  the device that logged it gets no message about it
  vapid.json      {"d", "x", "y"}                        the server's key pair, made once (never served by nginx)
All three are changed under an flock on push.lock, so the API and the sync never overwrite each other.
"""

import base64
import fcntl
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager

# ---------------------------------------------------------------- P-256

P = 2**256 - 2**224 + 2**192 + 2**96 - 1
A = P - 3
N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
G = (0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296,
     0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5)


def _add(p, q):
    if p is None:
        return q
    if q is None:
        return p
    if p[0] == q[0] and (p[1] + q[1]) % P == 0:
        return None
    if p == q:
        lam = (3 * p[0] * p[0] + A) * pow(2 * p[1], -1, P) % P
    else:
        lam = (q[1] - p[1]) * pow(q[0] - p[0], -1, P) % P
    x = (lam * lam - p[0] - q[0]) % P
    return x, (lam * (p[0] - x) - p[1]) % P


def _mul(k, point=G):
    result = None
    while k:
        if k & 1:
            result = _add(result, point)
        point = _add(point, point)
        k >>= 1
    return result


def b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def sign(d, message):
    """ES256 signature (r || s, 64 bytes) of message with private key d."""
    z = int.from_bytes(hashlib.sha256(message).digest(), "big")
    while True:
        k = secrets.randbelow(N - 1) + 1
        r = _mul(k)[0] % N
        s = pow(k, -1, N) * (z + r * d) % N
        if r and s:
            return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def verify(x, y, message, sig):
    """Check an ES256 signature (only used to test sign())."""
    r, s = int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")
    if not (0 < r < N and 0 < s < N):
        return False
    z = int.from_bytes(hashlib.sha256(message).digest(), "big")
    w = pow(s, -1, N)
    point = _add(_mul(z * w % N), _mul(r * w % N, (x, y)))
    return point is not None and point[0] % N == r


# ---------------------------------------------------------------- AES-128-GCM (encrypting only) and RFC 8291

def _sbox():
    box, p, q = [0] * 256, 1, 1
    while True:
        p = (p ^ (p << 1) ^ (0x1B if p & 0x80 else 0)) & 0xFF       # p times 3
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        if q & 0x80:
            q ^= 0x09                                               # q divided by 3
        x = q
        for n in range(1, 5):
            x ^= (q << n | q >> (8 - n)) & 0xFF
        box[p] = x ^ 0x63
        if p == 1:
            break
    box[0] = 0x63
    return box


SBOX = _sbox()


def _aes_keys(key):
    w = [list(key[i:i + 4]) for i in range(0, 16, 4)]
    rcon = 1
    for i in range(4, 44):
        t = w[i - 1]
        if i % 4 == 0:
            t = [SBOX[b] for b in t[1:] + t[:1]]
            t[0] ^= rcon
            rcon = (rcon << 1 ^ (0x11B if rcon & 0x80 else 0))
        w.append([a ^ b for a, b in zip(w[i - 4], t)])
    return [sum(w[i:i + 4], []) for i in range(0, 44, 4)]


def _aes_block(keys_, block):
    s = [a ^ b for a, b in zip(block, keys_[0])]
    for r in range(1, 11):
        s = [SBOX[s[(i + 4 * (i % 4)) % 16]] for i in range(16)]    # SubBytes and ShiftRows
        if r < 10:                                                  # MixColumns
            out = []
            for c in range(0, 16, 4):
                col = s[c:c + 4]
                every = col[0] ^ col[1] ^ col[2] ^ col[3]
                for i in range(4):
                    x = col[i] ^ col[(i + 1) % 4]
                    out.append(col[i] ^ every ^ (x << 1 ^ (0x11B if x & 0x80 else 0)))
            s = out
        s = [a ^ b for a, b in zip(s, keys_[r])]
    return bytes(s)


def _gcm(key, nonce, plain):
    """AES-128-GCM without additional data: ciphertext followed by the 16-byte tag."""
    ks = _aes_keys(key)
    h = int.from_bytes(_aes_block(ks, bytes(16)), "big")
    stream = lambda n: _aes_block(ks, nonce + n.to_bytes(4, "big"))
    out = b"".join(bytes(a ^ b for a, b in zip(plain[i:i + 16], stream(2 + i // 16))) for i in range(0, len(plain), 16))
    y = 0
    for block in [out[i:i + 16].ljust(16, b"\0") for i in range(0, len(out), 16)] + [(len(out) * 8).to_bytes(16, "big")]:
        x, v, y = y ^ int.from_bytes(block, "big"), h, 0
        for bit in range(127, -1, -1):
            if x >> bit & 1:
                y ^= v
            v = v >> 1 ^ (0xE1 << 120 if v & 1 else 0)
    return out + bytes(a ^ b for a, b in zip(y.to_bytes(16, "big"), stream(1)))


def unb64url(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def encrypt(plain, p256dh, auth, d=None, salt=None):
    """The body of a push message (aes128gcm) that only this device can read; d and salt are only given to test it."""
    device, secret = unb64url(p256dh), unb64url(auth)
    x, y = int.from_bytes(device[1:33], "big"), int.from_bytes(device[33:], "big")
    if len(device) != 65 or device[0] != 4 or len(secret) != 16 or max(x, y) >= P \
            or (y * y - x * x * x + 3 * x - 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B) % P:
        raise ValueError("invalid device keys")
    d, salt = d or secrets.randbelow(N - 1) + 1, salt or secrets.token_bytes(16)
    ours = b"\x04" + b"".join(c.to_bytes(32, "big") for c in _mul(d))
    mac = lambda key, data: hmac.new(key, data, hashlib.sha256).digest()
    shared = _mul(d, (x, y))[0].to_bytes(32, "big")
    prk = mac(salt, mac(mac(secret, shared), b"WebPush: info\0" + device + ours + b"\x01"))
    key = mac(prk, b"Content-Encoding: aes128gcm\0\x01")[:16]
    nonce = mac(prk, b"Content-Encoding: nonce\0\x01")[:12]
    return salt + (4096).to_bytes(4, "big") + bytes([len(ours)]) + ours + _gcm(key, nonce, plain + b"\x02")


# ---------------------------------------------------------------- files

# only the push services of the browsers, so the server never sends requests anywhere else
PUSH_HOSTS = re.compile(r"^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com"
                        r"|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$")


def valid_endpoint(url):
    if not isinstance(url, str) or len(url) > 1000:
        return False
    try:
        u = urllib.parse.urlsplit(url)
        return (u.scheme == "https" and not u.username and not u.password and u.port is None
                and bool(PUSH_HOSTS.match(u.hostname or "")) and len(u.path) > 1)
    except ValueError:
        return False


@contextmanager
def locked(folder):
    with open(os.path.join(folder, "push.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


def read(folder, name, empty):
    try:
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            value = json.load(f)
        return value if isinstance(value, type(empty)) else empty
    except (OSError, ValueError):
        return empty


def write(folder, name, value):
    path = os.path.join(folder, name)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(value, f)
    os.replace(path + ".tmp", path)


def keys(folder):
    """The server's VAPID key pair; made the first time."""
    with locked(folder):
        k = read(folder, "vapid.json", {})
        if not all(isinstance(k.get(c), int) for c in "dxy"):
            d = secrets.randbelow(N - 1) + 1
            x, y = _mul(d)
            k = {"d": d, "x": x, "y": y}
            write(folder, "vapid.json", k)
    return k


def public_key(k):
    return b64url(b"\x04" + k["x"].to_bytes(32, "big") + k["y"].to_bytes(32, "big"))


# ---------------------------------------------------------------- sending

MAX_PLAIN = 3900  # bytes; push services take at least 4096 with the encryption around it


def message(data, new):
    """The text for one device: a small data.json with only what the service worker needs to show these new ids
    ({"logs": [ids], "advent": [ids]}), or None when it does not fit."""
    boxes = {e["id"]: e for e in data.get("exemplaren") or []}
    pictures = {a["id"]: a for a in data.get("afbeeldingen") or []}
    year = lambda x: (pictures.get((boxes.get(x["exemplaar"]) or {}).get("afbeelding")) or {}).get("jaar")
    logs = [x for x in data.get("logs") or [] if x["id"] in new.get("logs", [])]
    advent = [x for x in data.get("advent") or [] if x["id"] in new.get("advent", [])]
    days = {(x["dag"], year(x)) for x in advent}
    # all times of those days, to tell whether a new one is the fastest
    advent = [x for x in data.get("advent") or [] if (x["dag"], year(x)) in days] if days else []
    pick = lambda x, *names: {n: x.get(n) for n in names}
    ex = [boxes[i] for i in sorted({x["exemplaar"] for x in logs + advent}) if i in boxes]
    afb = [pictures[i] for i in sorted({e["afbeelding"] for e in ex}) if i in pictures]
    text = json.dumps({
        "nieuw": {soort: ids for soort, ids in new.items() if ids},
        "logs": [pick(x, "id", "exemplaar", "sec", "makers", "anderen") for x in logs],
        "advent": [pick(x, "id", "exemplaar", "dag", "maker", "sec") for x in advent],
        "exemplaren": [pick(e, "id", "afbeelding", "stukjes") for e in ex],
        "afbeeldingen": [pick(a, "id", "en", "nl", "jaar") for a in afb],
    }, ensure_ascii=False, separators=(",", ":")).encode()
    return text if len(text) <= MAX_PLAIN else None


def send(endpoint, k, subject, timeout=10, body=b""):
    """One push message (body from encrypt(), or empty); returns the HTTP status (201 = delivered to the push service)."""
    u = urllib.parse.urlsplit(endpoint)
    head = b64url(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    claims = b64url(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600,
                                "sub": subject}).encode())
    jwt = f"{head}.{claims}"
    jwt += "." + b64url(sign(k["d"], jwt.encode()))
    req = urllib.request.Request(endpoint, data=body, method="POST", headers={
        "TTL": str(24 * 3600), "Urgency": "normal", "Content-Length": str(len(body)),
        **({"Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream"} if body else {}),
        "Authorization": f"vapid t={jwt}, k={public_key(k)}"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code


def wants(sub):
    """The messages a device wants: "logs" (a puzzle was logged) and/or "advent" (a new advent day time).
    Devices from before there was a choice only have "logs"."""
    w = sub.get("wil")
    return {x for x in w if x in ("logs", "advent")} if isinstance(w, list) else {"logs"}


def body_for(sub, data, new, log=print):
    """The encrypted message for one device, or b"" when that is not possible (then the device fetches data.json)."""
    keys_ = sub.get("sleutels")
    if not data or not isinstance(keys_, dict):
        return b""
    try:
        text = message(data, new)
        return encrypt(text, keys_["p256dh"], keys_["auth"]) if text else b""
    except (ValueError, KeyError, TypeError, AttributeError) as err:
        log(f"push: sent without text: {err!r}")
        return b""


def notify(folder, new, subject, log=print, data=None):
    """Tell every device about new logs and advent times ({"logs": [ids], "advent": [ids]}), once per device,
    only about the lists it wants, and not when it made all of those itself. data = data.json, for the text.
    Devices the push service no longer knows (404/410) are removed."""
    if isinstance(new, list):
        new = {"logs": new}
    all_ids = {i for ids in new.values() for i in ids}
    k = keys(folder)
    with locked(folder):
        subs = read(folder, "push.json", {}).get("abonnees", [])
        stil = read(folder, "push-stil.json", {})
        # forget the entries for these ids, and any older than a day (an id the sync never saw)
        cutoff = time.time() - 24 * 3600
        write(folder, "push-stil.json", {i: v for i, v in stil.items() if i not in all_ids
                                          and isinstance(v, dict) and v.get("t", 0) > cutoff})
    door = lambda i: (stil.get(i) or {}).get("e") if isinstance(stil, dict) else None
    dead, sent = set(), 0
    for sub in subs:
        e = sub.get("endpoint")
        if not valid_endpoint(e):
            continue
        mine = {soort: [i for i in new.get(soort, []) if door(i) != e] for soort in wants(sub)}
        if not any(mine.values()):
            continue
        try:
            body = body_for(sub, data, mine, log)
            status = send(e, k, subject, body=body)
            if body and status in (400, 413):  # the text was refused: at least say that there is something new
                log(f"push: {urllib.parse.urlsplit(e).hostname} refused the text ({status})")
                status = send(e, k, subject)
        except (urllib.error.URLError, OSError) as err:
            log(f"push: {urllib.parse.urlsplit(e).hostname} not reached: {err}")
            continue
        if status in (404, 410):
            dead.add(e)
        elif 200 <= status < 300:
            sent += 1
        else:
            log(f"push: {urllib.parse.urlsplit(e).hostname} answered {status}")
    if dead:
        with locked(folder):
            saved = read(folder, "push.json", {})
            saved["abonnees"] = [s for s in saved.get("abonnees", []) if s.get("endpoint") not in dead]
            write(folder, "push.json", saved)
    log(f"push: {len(new.get('logs', []))} new log(s), {len(new.get('advent', []))} new advent time(s), "
        f"sent to {sent} device(s)" + (f", {len(dead)} removed" if dead else ""))
