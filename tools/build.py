"""Build both versions of مناجات from src/ and data/.
Usage: python tools/build.py [--audio-base https://…/audio/]
  dist/web/                      the web app (PWA): index.html, data/, fonts/, icons/, media/ (recitations), manifest, sw.js
  dist/Monajat-StandAlone.html   one offline file: data and fonts inside
--audio-base: where the single file downloads the recitations from (once; then kept in IndexedDB).
  It must allow cross-origin reads (CORS), e.g. the web version hosted on GitHub Pages: https://<user>.github.io/<repo>/media/
  Without it the single file streams from erfan.ir every time (that site does not allow keeping a copy).
"""
import os, re, sys, json, base64, hashlib, shutil
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, DATA, DIST = (os.path.join(ROOT, p) for p in ("src", "data", "dist"))
MEDIA = os.path.join(ROOT, "media", "audio")          # recitations (tools/audio_prepare.py), large: not part of src
AUDIO_BASE = sys.argv[sys.argv.index("--audio-base") + 1] if "--audio-base" in sys.argv else ""
WEB = os.path.join(DIST, "web")
DATA_FILES = ["duas.json", "amal.json", "cities.json", "audio.json", "voice.json"]
read = lambda p: open(p, encoding="utf-8").read()

tpl = read(os.path.join(SRC, "index.html"))
fonts_css, app_css, app_js = (read(os.path.join(SRC, f)) for f in ("fonts.css", "app.css", "app.js"))
font_files = re.findall(r"url\(fonts/([^)]+)\)", fonts_css)
data = {f: json.load(open(os.path.join(DATA, f), encoding="utf-8")) for f in DATA_FILES}

def page(fonts, head, inline):
    return (tpl.replace("<!--HEAD-->", head).replace("/*FONTS*/", fonts).replace("/*CSS*/", app_css)
               .replace("<!--DATA-->", inline).replace("/*JS*/", app_js))

# ---------------- web (PWA) ----------------
os.makedirs(WEB, exist_ok=True)
for name in os.listdir(WEB):                          # start clean, but keep the big recitations folder
    if name == "media": continue
    q = os.path.join(WEB, name); shutil.rmtree(q) if os.path.isdir(q) else os.remove(q)
for d in ("data", "fonts", "icons", "audio", "media"): os.makedirs(os.path.join(WEB, d), exist_ok=True)
want = {f for lst in data["audio.json"].values() for f in [r["file"] for r in lst]}
for f in os.listdir(os.path.join(WEB, "media")):
    if f not in want: os.remove(os.path.join(WEB, "media", f))
for f in sorted(want):                                 # copy only what changed
    a, b = os.path.join(MEDIA, f), os.path.join(WEB, "media", f)
    if not os.path.exists(a): print("missing recitation", f); continue
    if not os.path.exists(b) or os.path.getsize(a) != os.path.getsize(b): shutil.copy(a, b)
head = ('<link rel="manifest" href="manifest.webmanifest">\n'
        '<link rel="icon" type="image/png" href="icons/favicon-32.png">\n'
        '<link rel="apple-touch-icon" href="icons/icon-180.png">\n'
        '<meta name="apple-mobile-web-app-capable" content="yes">\n'
        '<meta name="mobile-web-app-capable" content="yes">\n'
        '<meta name="apple-mobile-web-app-title" content="مناجات">')
files = {"index.html": page(fonts_css, head, "")}
for f in DATA_FILES: files["data/" + f] = json.dumps(data[f], ensure_ascii=False, separators=(",", ":"))
files["manifest.webmanifest"] = json.dumps({
    "name": "مناجات — دعاها و اعمال ماه رمضان", "short_name": "مناجات", "lang": "fa", "dir": "rtl",
    "start_url": "./", "scope": "./", "display": "standalone", "orientation": "portrait",
    "background_color": "#fdf8ec", "theme_color": "#1d4a3b",
    "icons": [{"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
              {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]
}, ensure_ascii=False, indent=1)
for name, text in files.items(): open(os.path.join(WEB, name), "w", encoding="utf-8", newline="\n").write(text)
binaries = ["fonts/" + f for f in font_files] + ["icons/" + f for f in sorted(os.listdir(os.path.join(SRC, "icons")))] + ["audio/voice.mp3"]
for b in binaries: shutil.copy(os.path.join(SRC, b), os.path.join(WEB, b))

h = hashlib.sha256()
for name in sorted(files): h.update(files[name].encode("utf-8"))
for b in binaries: h.update(open(os.path.join(SRC, b), "rb").read())
ver = h.hexdigest()[:10]
assets = ["./"] + sorted(files) + binaries
sw = """// مناجات service worker — cache-first, the cache name changes with every build
// Recitations (media/) are not precached: the page stores each one in 'monajat-audio' after its first play,
// and that cache survives new versions. Range requests from <audio> are answered from the stored copy.
const CACHE = 'monajat-%s';
const ASSETS = %s;
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('monajat-') && k !== CACHE && k !== 'monajat-audio').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
async function media(req) {
  const hit = await (await caches.open('monajat-audio')).match(req.url);
  if (!hit) return fetch(req);
  const range = req.headers.get('range');
  if (!range) return hit;
  const buf = await hit.arrayBuffer(), m = /bytes=(\\d*)-(\\d*)/.exec(range) || [];
  const start = +m[1] || 0, end = m[2] ? Math.min(+m[2], buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes',
    'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength, 'Content-Length': String(end - start + 1) } });
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (new URL(e.request.url).pathname.includes('/media/')) { e.respondWith(media(e.request)); return; }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match('./'))));
});
""" % (ver, json.dumps(assets, ensure_ascii=False))
open(os.path.join(WEB, "sw.js"), "w", encoding="utf-8", newline="\n").write(sw)

# ---------------- single file ----------------
def b64(path, mime): return "data:%s;base64,%s" % (mime, base64.b64encode(open(path, "rb").read()).decode())
inline_fonts = fonts_css
for f in font_files: inline_fonts = inline_fonts.replace("url(fonts/%s)" % f, "url(%s)" % b64(os.path.join(SRC, "fonts", f), "font/woff2"))
payload = json.dumps({"files": {"data/" + f: data[f] for f in DATA_FILES}, "voice": b64(os.path.join(SRC, "audio", "voice.mp3"), "audio/mpeg"), "audioBase": AUDIO_BASE}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
single = page(inline_fonts, '<link rel="icon" type="image/png" href="%s">' % b64(os.path.join(SRC, "icons", "favicon-32.png"), "image/png"),
              "<script>window.MONAJAT_INLINE=%s;</script>" % payload)
out = os.path.join(DIST, "Monajat-StandAlone.html")
open(out, "w", encoding="utf-8", newline="\n").write(single)

size = lambda p: sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(p) for f in fs) if os.path.isdir(p) else os.path.getsize(p)
print("web       ", WEB, "%.0f KB without recitations" % ((size(WEB) - size(os.path.join(WEB, "media"))) / 1024), "+ media %.0f MB" % (size(os.path.join(WEB, "media")) / 2**20), "cache", ver)
print("standalone", out, "%.0f KB" % (size(out) / 1024), "· recitations from", AUDIO_BASE or "erfan.ir (streaming)")
