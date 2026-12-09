"use strict";
/* ============================================================
   مناجات — نسخه‌ی ۱
   One script for both builds:
     · web (PWA): data/*.json is fetched, the Ramadan day is computed
     · single file: the build puts the data in window.MONAJAT_INLINE; the user sets the day once
   ============================================================ */
const VERSION = '1.0';
const INLINE = window.MONAJAT_INLINE || null;
const IS_WEB = !INLINE;
async function loadJSON(path) {
  if (INLINE) return INLINE.files[path];
  const r = await fetch(path); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json();
}

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const toEn = s => String(s).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 1776).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632);
const DAY = 864e5;

/* ---------- data (filled at start) ---------- */
let DUAS = [], AMAL = [], CITIES = [], AUDIO = {}, VOICE = null;
const VOICE_SRC = INLINE ? INLINE.voice : 'audio/voice.mp3';
const dua = id => DUAS.find(x => x.id === id);
const amal = id => AMAL.find(x => x.id === id);
const TAQIB = ['taqib-1', 'taqib-2', 'taqib-3'];
const FONTS = [
  { id: 'UthmanTaha', name: 'عثمان طه', note: 'همان قلم برنامه‌ی قرآن' },
  { id: 'Amiri', name: 'امیری', note: 'نسخ کلاسیک' },
  { id: 'Scheherazade New', name: 'شهرزاد', note: 'خوانا با حرکات واضح' }];
// surahs used in the deeds: name and first page (Madinah Mushaf)
const SURA = { 29: ['عنکبوت', 396], 30: ['روم', 404], 44: ['دخان', 496], 97: ['قدر', 598] };

/* ---------- state ---------- */
const KEY = 'monajat-v1';
const DEF = {
  theme: 'auto', show: 'both', font: 'UthmanTaha', afs: 26,
  city: null, imsakPad: 0, vibrate: true,
  calMode: IS_WEB ? 'auto' : 'manual',   // the single file only knows "manual": the day the user set, advancing by itself
  manualStart: null, adj: 0,
  years: {}, pos: {}, last: null, counter: 0,
  reciter: {}
};
let S; try { S = Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = Object.assign({}, DEF); }
if (!IS_WEB) S.calMode = 'manual';
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } };
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2400); };
const buzz = p => { if (S.vibrate && navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(p); };

/* ---------- Arabic text for the chosen font ----------
   Uthman Taha (from the Quran app) is a Quran-only subset: no Persian ی/ک, and «،» is drawn as a dotted circle. */
const HARAKAT = 'ً-ٰٟۡ';
const RE_YEH_END = new RegExp('ی(?=[' + HARAKAT + ']*(?:[^ؠ-يٮ-ۓۺ-ۿ' + HARAKAT + ']|$))', 'g');
const arFixFor = (font, s) => font !== 'UthmanTaha' ? s : s.replace(RE_YEH_END, 'ى').replace(/ی/g, 'ي').replace(/ک/g, 'ك');
const punct = h => h.replace(/[،؛؟]/g, m => '<span class="pn">' + m + '</span>');
const A = s => S.font === 'UthmanTaha' ? punct(esc(arFixFor('UthmanTaha', s))) : esc(s);

/* ---------- search normalisation ---------- */
const norm = s => String(s).replace(/[ً-ٰٟۖ-ۭـ]/g, '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ی').replace(/[‌‏‎]/g, ' ').replace(/\s+/g, ' ').toLowerCase();

/* ---------- cities ---------- */
const city = () => CITIES.find(x => x.id === S.city) || CITIES[0];
function guessCity() {
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { }
  return (CITIES.find(c => c.tz === tz) || CITIES[0]).id;   // Iranian cities come first, the rest by population
}

/* ---------- prayer times: University of Tehran (Institute of Geophysics) ---------- */
const PT = { fajr: 17.7, maghrib: 4.5, rise: 0.833 };
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const tzCache = new Map();
function tzOffset(tz, date) {
  const key = tz + '|' + Math.floor(date.getTime() / 36e5);
  if (tzCache.has(key)) return tzCache.get(key);
  let v = 0;
  try {
    const s = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(date).find(p => p.type === 'timeZoneName').value;
    const m = s.match(/GMT([+-])(\d+)(?::(\d+))?/); if (m) v = (m[1] === '-' ? -1 : 1) * (+m[2] + (+m[3] || 0) / 60);
  } catch (e) { }
  tzCache.set(key, v); return v;
}
function sunPos(jd) {
  const D = jd - 2451545.0, g = rad((357.529 + 0.98560028 * D) % 360), q = (280.459 + 0.98564736 * D) % 360;
  const L = rad(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)), e = rad(23.439 - 0.00000036 * D);
  const RA = deg(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))) / 15;
  return { decl: Math.asin(Math.sin(e) * Math.sin(L)), eqt: q / 15 - ((RA % 24) + 24) % 24 };
}
function prayerTimes(c, ms) {                // ms: UTC midnight of the civil date · returns local hours
  const date = new Date(ms + 12 * 3600e3), tz = tzOffset(c.tz, date);
  const jd = date.getTime() / DAY + 2440587.5 - c.lon / 360;
  const { decl, eqt } = sunPos(jd);
  const eq = ((eqt + 12) % 24 + 24) % 24 - 12;
  const noon = 12 + tz - c.lon / 15 - eq, lat = rad(c.lat);
  const T = a => { const v = (-Math.sin(rad(a)) - Math.sin(decl) * Math.sin(lat)) / (Math.cos(decl) * Math.cos(lat)); return v < -1 || v > 1 ? NaN : deg(Math.acos(v)) / 15; };
  const fajr = noon - T(PT.fajr), sunrise = noon - T(PT.rise), sunset = noon + T(PT.rise), maghrib = noon + T(PT.maghrib);
  return { imsak: fajr - S.imsakPad / 60, fajr, sunrise, dhuhr: noon, sunset, maghrib, midnight: (sunset + (24 - sunset + fajr) / 2) % 24 };
}
const hm = h => { if (isNaN(h)) return '—'; let t = Math.round(h * 60); t = ((t % 1440) + 1440) % 1440; return N(String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')); };
const PT_ROWS = [['imsak', 'امساک'], ['fajr', 'اذان صبح'], ['sunrise', 'طلوع آفتاب'], ['dhuhr', 'اذان ظهر'], ['sunset', 'غروب آفتاب'], ['maghrib', 'اذان مغرب'], ['midnight', 'نیمه‌شب شرعی']];
function cityNow() {
  const c = city(), now = new Date(), t = new Date(now.getTime() + tzOffset(c.tz, now) * 3600e3);
  return { h: t.getUTCHours() + t.getUTCMinutes() / 60 + t.getUTCSeconds() / 3600, dayMs: Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) };
}

/* ---------- Ramadan day ----------
   The civil day is the unit: day n shows the sahar before it, the day itself and the night after it (night n+1). */
const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
function hijri(ms) { const p = hijriFmt.formatToParts(new Date(ms + 12 * 3600e3)); const g = k => +((p.find(x => x.type === k) || {}).value || '0').replace(/\D/g, ''); return { y: g('year'), m: g('month'), d: g('day') }; }
const startCache = new Map();
function autoStart(todayMs) {      // first day of the current or next Ramadan (Umm al-Qura calendar)
  if (startCache.has(todayMs)) return startCache.get(todayMs);
  let r = todayMs;
  for (let i = -31; i < 400; i++) { const ms = todayMs + i * DAY, h = hijri(ms); if (h.m === 9 && h.d === 1) { r = ms; break; } }
  startCache.set(todayMs, r); return r;
}
function ramadanState() {
  const cn = cityNow(), est = autoStart(cn.dayMs) - S.adj * DAY;
  let start = est, source = 'auto';
  if (S.calMode === 'manual' && S.manualStart != null) {
    const n = Math.floor((cn.dayMs - S.manualStart) / DAY) + 1;
    if (n >= -60 && n <= 30) { start = S.manualStart; source = 'manual'; }      // a day set last year no longer counts
  }
  if (!IS_WEB && source === 'auto') source = 'estimate';                           // single file: only an estimate until the user sets the day
  const num = Math.floor((cn.dayMs - start) / DAY) + 1;
  return { num, inR: num >= 1 && num <= 30 && source !== 'estimate', estNum: num, start, source, year: hijri(start + 5 * DAY).y, cn, daysTo: Math.ceil((start - cn.dayMs) / DAY) };
}
const dateOfDay = (R, n) => R.start + (n - 1) * DAY;
function setDay(n) { S.calMode = 'manual'; S.manualStart = cityNow().dayMs - (n - 1) * DAY; save(); }

/* what belongs to day n: its sahar, its day, and the night that follows it */
function plan(R, n) {
  const g = [];
  const day = [['dua', 'day-' + n]]; if (n >= 29) day.push(['dua', 'vida-sahifa'], ['dua', 'vida']);
  g.push({ title: 'روز ' + N(n), ctx: 'd' + n, items: day });
  if (n < 30) {
    const nn = n + 1, night = [['dua', 'iftitah']];
    const a = AMAL.find(x => x.night === nn); if (a) night.push(['amal', a.id]);
    if ([13, 14, 15].includes(nn)) night.push(['dua', 'mujir']);
    if (new Date(dateOfDay(R, n)).getUTCDay() === 4) night.push(['dua', 'kumayl']);   // Thursday → Friday night
    g.push({ title: 'شب ' + N(nn) + (a ? ' · شب قدر' : '') + (new Date(dateOfDay(R, n)).getUTCDay() === 4 ? ' · شب جمعه' : ''), ctx: 'n' + nn, items: night });
  }
  return g;
}

/* ---------- per-year progress ---------- */
function Y() { const y = ramadanState().year; if (!S.years[y]) S.years[y] = { done: {}, cnt: {}, quran: { mode: 'seq', page: 0, juz: [] } }; return S.years[y]; }
function flat(id, pre = '') {
  const out = [];
  amal(id).steps.forEach((s, i) => {
    if (s.t === 'ref') { out.push({ t: 'group', text: amal(s.amal).title }); out.push(...flat(s.amal, pre + i + '.')); }
    else out.push(Object.assign({ k: pre + i }, s));
  });
  return out;
}
const amalCtx = id => 'n' + (amal(id).night || 'q');
function amalProgress(id) {
  const y = Y(), ctx = amalCtx(id), st = flat(id).filter(s => s.t !== 'group');
  return { done: st.filter(s => y.done[ctx + ':' + id + ':' + s.k]).length, total: st.length };
}

/* ---------- theme & look ---------- */
function applyTheme() { const th = S.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : S.theme; document.documentElement.dataset.theme = th; }
function applyLook() {
  const r = document.documentElement.style;
  r.setProperty('--arf', '"' + S.font + '"'); r.setProperty('--afs', S.afs + 'px'); r.setProperty('--tfs', Math.round(S.afs * .6) + 'px');
  document.body.dataset.show = S.show;
}

/* ============================================================
   VIEWS
   ============================================================ */
let VIEW = 'today', ARG = null, CTX = null, JUMP = null, tickT = null;
function go(v, arg, opt) {
  VIEW = v; ARG = arg; CTX = (opt && opt.ctx) || null; JUMP = opt && opt.seg != null ? opt.seg : null;
  closeDrawer(); closeSet(); render(); if (JUMP == null) scrollTo(0, 0);
}
function render() {
  clearInterval(tickT);
  const f = { today: vToday, dua: vDua, amal: vAmal, counter: vCounter, quran: vQuran, times: vTimes, fonts: vFonts, list: vList, about: vAbout }[VIEW] || vToday;
  parkAudio();
  $('#view').innerHTML = f(ARG);
  after[VIEW] && after[VIEW](ARG);
}
const after = {};
const setWhere = (a, b) => { $('#where').innerHTML = esc(a) + (b ? '<small>' + esc(b) + '</small>' : ''); };
const chkSvg = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
const faDate = (ms, o) => new Intl.DateTimeFormat('fa-IR-u-ca-persian', Object.assign({ timeZone: 'UTC' }, o)).format(new Date(ms + 12 * 3600e3));
const sub = (s, open) => !s ? '' : s.length > 110 && !open ? '<details><summary>توضیح</summary><div>' + esc(s) + '</div></details>' : '<div class="sub">' + esc(s) + '</div>';
const dayOptions = (cur, extra) => (extra || '') + Array.from({ length: 30 }, (_, i) => '<option value="' + (i + 1) + '"' + (cur === i + 1 ? ' selected' : '') + '>روز ' + N(i + 1) + '</option>').join('');

/* ---------- today ---------- */
function dayPicker(R) {
  const guess = R.estNum >= 1 && R.estNum <= 30 ? R.estNum : 0;
  return '<div class="card"><h3>امروز چندم ماه رمضان است؟</h3>'
    + '<div class="hint" style="margin-top:0">یک بار روز را تعیین کنید؛ از آن پس هر روز خودکار جلو می‌رود.' + (guess ? ' طبق تقویم ام‌القری امروز حدوداً روز ' + N(guess) + ' است.' : '') + '</div>'
    + '<div class="daypick"><select class="sel" id="dayQuick">' + dayOptions(guess || 1) + '</select><button class="btn pri" id="dayQuickBtn">تأیید</button></div></div>';
}
function vToday() {
  const R = ramadanState(), c = city();
  const shamsi = faDate(R.cn.dayMs, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  setWhere('مناجات', R.inR ? 'روز ' + N(R.num) + ' رمضان' : '');
  vToday.sah = null;
  const cityChip = '<span class="chip" data-openset="1">' + esc(c.fa) + ' ▾</span>';
  let h = '';
  if (!R.inR) {
    const est = R.source === 'estimate';
    let big;
    if (est && R.estNum >= 1 && R.estNum <= 30) big = 'ماه رمضان';
    else if (R.daysTo > 0) big = N(R.daysTo) + ' روز تا ماه رمضان' + (est ? ' <small style="font-size:14px">(تخمینی)</small>' : '');
    else big = 'ماه رمضان به پایان رسید';
    h += '<div class="card hero"><div class="moon"></div><div class="sub">' + shamsi + '</div><div class="big">' + big + '</div>'
      + '<div class="sub">آغاز رمضان ' + N(R.year) + (est || R.source === 'auto' ? ' (طبق تقویم ام‌القری)' : '') + ': ' + faDate(R.start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</div>'
      + cityChip + timesGrid(R) + '<div class="nextline" id="nextLine"></div></div>';
    if (est) h += dayPicker(R);
    if (R.daysTo === 1) {   // tonight is the first night of Ramadan
      const k = 'n1:d:iftitah', on = !!Y().done[k];
      h += '<div class="card"><h3>امشب: شب اول ماه رمضان</h3><div class="row' + (on ? ' done' : '') + '" data-dua="iftitah" data-ctx="n1"><span class="chk' + (on ? ' on' : '') + '" data-tick="' + k + '">' + chkSvg + '</span><div class="nm"><div>دعای افتتاح</div><div class="meta">هر شب ماه رمضان</div></div><span class="go">‹</span></div></div>';
    }
    h += '<div class="card"><div class="hint" style="margin:0">' + (IS_WEB ? 'اگر آغاز ماه در شهر شما با تقویم فرق دارد، از تنظیمات «اصلاح تقویم» یا روز را تعیین کنید.' : 'تاریخ آغاز ماه تخمینی است؛ وقتی ماه رمضان شروع شد، روز را یک بار تعیین کنید.') + ' همه‌ی دعاها از «فهرست» در دسترس‌اند.</div></div>';
    return h;
  }
  h += '<div class="card hero"><div class="moon"></div><div class="sub">' + shamsi + '</div><div class="big">روز ' + N(R.num) + ' ماه رمضان</div>' + cityChip + timesGrid(R) + '<div class="nextline" id="nextLine"></div></div><!--SAHAR-->';

  // dua of the day, written out
  const d = dua('day-' + R.num), dk = 'd' + R.num + ':d:' + d.id, dOn = !!Y().done[dk];
  h += '<div class="card paper"><h3>دعای روز ' + N(R.num) + '<span class="sp"></span><span class="chk' + (dOn ? ' on' : '') + '" data-tick="' + dk + '" title="خواندم">' + chkSvg + '</span></h3><div class="plain">' + itemsHTML(d, { compact: true }) + '</div></div>';

  // ta'qib: a peek, the full text opens in place
  h += '<div class="card"><h3>دعاهای بعد از نماز<span class="sp"></span><small>برای متن کامل روی هر دعا بزنید</small></h3>'
    + TAQIB.map(id => {
      const t = dua(id), first = t.items.find(i => i.t === 'seg');
      return '<div class="tq" data-tq="' + id + '"><div class="tqh"><span>' + esc(t.title) + '</span></div>'
        + '<div class="peek"><div class="a ar">' + A(first.ar) + '</div><span class="more">متن کامل ▾</span></div>'
        + '<div class="full plain">' + itemsHTML(t, { compact: true, noNotes: true }) + '<button class="btn sm" data-tqclose="' + id + '">بستن ▴</button></div></div>';
    }).join('') + '</div>';

  // sahar section: right under the times between the shar'i midnight and the azan, otherwise at the bottom
  const st = inSaharTime(R), sahar = saharSection(R, st.next ? Math.min(30, R.num + 1) : R.num);
  if (st.on) h = h.replace('<!--SAHAR-->', sahar);
  vToday.sah = st.on;
  // checklist of the day
  const y = Y();
  h += '<div class="card"><h3>دعاها و اعمال امروز<span class="sp"></span><small>تیک بزنید یا برای خواندن روی هر مورد بزنید</small></h3>';
  plan(R, R.num).forEach(gp => {
    h += '<div class="grp-t">' + esc(gp.title) + '</div>';
    gp.items.forEach(([type, id]) => {
      if (type === 'dua') {
        const x = dua(id), k = gp.ctx + ':d:' + id, on = !!y.done[k];
        h += '<div class="row' + (on ? ' done' : '') + '" data-dua="' + id + '" data-ctx="' + gp.ctx + '"><span class="chk' + (on ? ' on' : '') + '" data-tick="' + k + '">' + chkSvg + '</span><div class="nm"><div>' + esc(x.title) + '</div><div class="meta">' + esc(x.when) + (S.pos[id] != null ? ' · ادامه از جایی که خواندید' : '') + '</div></div><span class="go">‹</span></div>';
      } else {
        const a = amal(id), p = amalProgress(id), on = p.done === p.total;
        h += '<div class="row' + (on ? ' done' : '') + '" data-amal="' + id + '"><span class="chk' + (on ? ' on' : '') + '" data-amalall="' + id + '">' + chkSvg + '</span><div class="nm"><div>' + esc(a.title) + '</div><div class="meta">' + N(p.done) + ' از ' + N(p.total) + ' مرحله · با ذکرشمار</div></div><div class="bar" style="width:70px"><i style="width:' + (100 * p.done / p.total) + '%"></i></div><span class="go">‹</span></div>';
      }
    });
  });
  if (R.num === 30 || R.num === 29) h += '<div class="hint">اگر ماه ۲۹ روزه باشد، امشب شب عید فطر است.</div>';
  h += '</div>';
  h += quranMini(R);
  if (!st.on) h += sahar;
  return h.replace('<!--SAHAR-->', '');
}
function timesGrid(R) {
  const c = city(), pt = prayerTimes(c, R.cn.dayMs), tm = prayerTimes(c, R.cn.dayMs + DAY);
  const cells = [['imsak', 'امساک' + (S.imsakPad ? ' (' + N(S.imsakPad) + ' د احتیاط)' : ''), pt.imsak, 'key'], ['fajr', 'اذان صبح', pt.fajr], ['sunrise', 'طلوع آفتاب', pt.sunrise], ['dhuhr', 'اذان ظهر', pt.dhuhr],
    ['sunset', 'غروب آفتاب', pt.sunset], ['maghrib', 'اذان مغرب (افطار)', pt.maghrib, 'key'], ['midnight', 'نیمه‌شب شرعی', pt.midnight], ['tfajr', 'اذان صبح فردا', tm.fajr]];
  const now = R.cn.h, nx = (cells.find(x => x[0] !== 'midnight' && x[0] !== 'tfajr' && x[2] > now) || ['tfajr'])[0];
  return '<div class="tsrc">اوقات شرعی بر اساس محاسبات مؤسسه‌ی ژئوفیزیک دانشگاه تهران</div><div class="times">' + cells.map(([k, n, v, cl]) => '<div class="' + (cl || '') + (k === nx ? ' nx' : '') + '"><small>' + n + '</small><b>' + hm(v) + '</b></div>').join('') + '</div>';
}
after.today = () => {
  const upd = () => {
    const el = $('#nextLine'); if (!el) return;
    if (vToday.sah != null && inSaharTime(ramadanState()).on !== vToday.sah) { render(); return; }   // midnight or the azan passed: move the sahar section
    const R = ramadanState(), c = city(), pt = prayerTimes(c, R.cn.dayMs), tm = prayerTimes(c, R.cn.dayMs + DAY), now = R.cn.h;
    const ev = [['امساک', pt.imsak], ['اذان صبح', pt.fajr], ['طلوع آفتاب', pt.sunrise], ['اذان ظهر', pt.dhuhr], [R.inR ? 'افطار' : 'اذان مغرب', pt.maghrib]].find(x => x[1] > now) || ['امساک فردا', tm.imsak + 24];
    if (isNaN(ev[1])) { el.textContent = ''; return; }
    const m = Math.round((ev[1] - now) * 60);
    el.textContent = '⏳ ' + ev[0] + ': ' + (m >= 60 ? N(Math.floor(m / 60)) + ' ساعت و ' : '') + N(m % 60) + ' دقیقه‌ی دیگر';
  };
  upd(); tickT = setInterval(() => { if (ramadanState().cn.dayMs !== upd.day) { upd.day = ramadanState().cn.dayMs; } upd(); }, 30000);
  upd.day = ramadanState().cn.dayMs;
};
function quranMini(R) {
  const q = Y().quran, done = q.mode === 'seq' ? doneJuzSeq(q.page) : q.juz.length, pct = q.mode === 'seq' ? Math.round(100 * q.page / 604) : Math.round(100 * done / 30);
  const diff = done - Math.min(30, R.num);
  return '<div class="card" data-go="quran" style="cursor:pointer"><h3>ختم قرآن<span class="sp"></span><small>' + (q.mode === 'seq' ? 'به ترتیب' : 'جزء به جزء') + '</small></h3>'
    + '<div class="inl"><div style="flex:1"><div class="bar"><i style="width:' + pct + '%"></i></div></div><b>' + N(pct) + '٪</b></div>'
    + '<div class="hint">' + N(done) + ' جزء تمام شده · ' + (diff >= 0 ? (diff ? N(diff) + ' جزء جلوتر از برنامه' : 'مطابق برنامه') : N(-diff) + ' جزء عقب‌تر از برنامه') + '</div></div>';
}

/* ---------- dua reader ---------- */
function itemsHTML(d, o) {
  o = o || {};
  const last = o.compact ? null : S.pos[d.id];
  let h = '', lead = [];
  const flushLead = () => {      // notes before the first phrase: folded, they can be long
    if (!lead.length) return;
    const txt = lead.map(t => '<div class="dnote">' + esc(t) + '</div>').join('');
    h += lead.join('').length > 260 ? '<details class="notes-fold"><summary>توضیحات و فضیلت</summary>' + txt + '</details>' : txt;
    lead = [];
  };
  let started = false;
  d.items.forEach((it, i) => {
    if (it.t === 'note') { if (o.noNotes) return; if (!started) lead.push(it.text); else h += '<div class="dnote">' + esc(it.text) + '</div>'; return; }
    if (!started) { flushLead(); started = true; }
    if (it.t === 'h') { h += '<div class="dh">' + esc(it.text) + '</div>'; return; }
    h += '<div class="seg' + (last === i ? ' last' : '') + '" data-seg="' + i + '"><div class="a ar">' + (it.b ? '<span class="bn">' + N(it.b) + '</span>' : '') + A(it.ar) + '</div>'
      + (it.tr ? '<div class="t">' + esc(it.tr) + '</div>' : '') + '</div>';
  });
  flushLead();
  return h;
}
function vDua(id) {
  const d = dua(id); if (!d) return vList();
  setWhere(d.title, d.when);
  let foot = '';
  if (CTX) { const k = CTX + ':d:' + id, on = !!Y().done[k]; foot = '<div class="readdone"><button class="btn' + (on ? '' : ' pri') + '" id="readDone" data-k="' + k + '">' + (on ? '✓ خوانده شد' : 'خواندم ✓') + '</button></div>'; }
  return audioCard(id) + '<div class="card paper reader"><div class="sh-box"><i></i>' + esc(d.title) + '</div>'
    + '<div class="dmeta">' + esc(d.when) + ' · منبع: ' + esc(d.src || 'مفاتیح‌الجنان') + ' · ترجمه: استاد حسین انصاریان</div>'
    + itemsHTML(d) + '<div class="hint" style="text-align:center;margin-top:14px">روی هر فراز بزنید تا «تا اینجا خواندم» ثبت شود.</div>' + foot + '</div>';
}
after.dua = id => {
  const slot = $('#audSlot'); if (slot) { slot.appendChild(AUD); audStatus(); }
  if (SM) updBar();
  const i = JUMP != null ? JUMP : S.pos[id];
  if (i != null) { const el = $('.seg[data-seg="' + i + '"]'); if (el) { el.scrollIntoView({ block: 'center' }); if (JUMP != null) { el.classList.add('last'); } } }
};

/* ---------- amal with dhikr counters ---------- */
function vAmal(id) {
  const a = amal(id), ctx = amalCtx(id), y = Y();
  setWhere(a.title, a.when);
  const p = amalProgress(id);
  let h = '<div class="card paper"><div class="sh-box"><i></i>' + esc(a.title) + '</div><div class="dmeta">' + esc(a.when) + ' · منبع: مفاتیح‌الجنان · ترجمه: استاد حسین انصاریان</div>'
    + '<div class="inl"><div style="flex:1"><div class="bar"><i id="apb" style="width:' + (100 * p.done / p.total) + '%"></i></div></div><b id="apt">' + N(p.done) + ' / ' + N(p.total) + '</b><button class="btn sm" id="resetAmal">از نو</button></div></div>';
  flat(id).forEach(s => {
    if (s.t === 'group') { h += '<div class="grp-h">' + esc(s.text) + '</div>'; return; }
    const k = ctx + ':' + id + ':' + s.k, on = !!y.done[k];
    h += '<div class="step' + (on ? ' done' : '') + '"><span class="chk' + (on ? ' on' : '') + '" data-tick="' + k + '">' + chkSvg + '</span><div class="bd">';
    if (s.t === 'note') h += '<div class="ttl">' + esc(s.text) + '</div>' + sub(s.sub);
    if (s.t === 'dua') h += '<div class="ttl">' + esc(dua(s.dua).title) + '</div>' + sub(s.sub) + '<button class="btn sm" data-dua="' + s.dua + '" style="margin-top:6px">خواندن دعا</button>';
    if (s.t === 'quran') h += '<div class="ttl">' + esc(s.text) + '</div><div class="sub">' + s.sura.map(n => 'سوره‌ی ' + SURA[n][0] + ' از صفحه‌ی ' + N(SURA[n][1])).join(' · ') + ' (مصحف مدینه) · متن در برنامه‌ی قرآن</div>' + sub(s.sub);
    if (s.t === 'say') h += '<div class="ttl">' + esc(s.text) + '</div>' + s.segs.map(g => '<div class="sayseg"><div class="ar">' + A(g.ar) + '</div>' + (g.tr ? '<div class="t">' + esc(g.tr) + '</div>' : '') + '</div>').join('') + sub(s.sub);
    if (s.t === 'dhikr') {
      const n = y.cnt[k] || 0;
      h += '<div class="ar">' + A(s.ar) + '</div>' + (s.tr ? '<div class="t">' + esc(s.tr) + '</div>' : '') + sub(s.sub)
        + '<div class="dz"><button class="ring' + (n >= s.count ? ' full' : '') + '" style="--p:' + Math.min(100, 100 * n / s.count) + '" data-cnt="' + k + '" data-max="' + s.count + '"><span>' + N(n) + '<small>از ' + N(s.count) + '</small></span></button>'
        + '<div class="minis"><button class="btn sm" data-dec="' + k + '">−۱</button><button class="btn sm" data-zero="' + k + '">صفر</button></div></div>';
    }
    h += '</div></div>';
  });
  return h;
}
function refreshAmalBar() {
  if (VIEW !== 'amal') return; const p = amalProgress(ARG);
  $('#apb').style.width = (100 * p.done / p.total) + '%'; $('#apt').textContent = N(p.done) + ' / ' + N(p.total);
}
function setTick(k, on) {
  const y = Y(); if (on) y.done[k] = true; else delete y.done[k]; save();
  $$('[data-tick="' + k + '"]').forEach(c => { c.classList.toggle('on', on); const st = c.closest('.step,.row'); if (st) st.classList.toggle('done', on); });
  refreshAmalBar();
}
function bump(k, max, d) {
  const y = Y(); const n = Math.max(0, (y.cnt[k] || 0) + d); y.cnt[k] = n; save();
  const b = $('[data-cnt="' + k + '"]'); if (b) { b.style.setProperty('--p', Math.min(100, 100 * n / max)); b.querySelector('span').innerHTML = N(n) + '<small>از ' + N(max) + '</small>'; b.classList.toggle('full', n >= max); }
  if (d > 0 && n === max) {
    buzz([60, 60, 120]); toast('✓ ' + N(max) + ' مرتبه کامل شد'); setTick(k, true);
    const st = b && b.closest('.step'); let nx = st && st.nextElementSibling; while (nx && !nx.classList.contains('step')) nx = nx.nextElementSibling;
    if (nx) setTimeout(() => nx.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350);
  } else if (d > 0) buzz(12);
  if (n < max && y.done[k]) setTick(k, false);
}

/* ---------- simple counter ---------- */
const ctrSmall = n => n >= 100 ? N(Math.floor(n / 100)) + ' دور صدتایی' : '';
function vCounter() {
  setWhere('ذکرشمار');
  const n = S.counter, p = (n % 100) || (n ? 100 : 0);
  return '<div class="card paper" style="text-align:center"><button class="ring tap" id="tapBtn" style="--p:' + p + '"><span>' + N(n) + '<small>' + ctrSmall(n) + '</small></span></button>'
    + '<div class="inl" style="justify-content:center"><button class="btn" id="cDec">−۱</button><button class="btn" id="cZero">صفر</button></div>'
    + '<div class="hint">روی دایره بزنید · روی رایانه کلید فاصله هم کار می‌کند · هر ۱۰۰ مرتبه لرزش</div></div>';
}
function tapCounter(d) {
  S.counter = Math.max(0, S.counter + d); save();
  if (d > 0) buzz(S.counter % 100 === 0 ? [60, 60, 120] : 12);
  const b = $('#tapBtn'); if (!b) return; const n = S.counter;
  b.style.setProperty('--p', (n % 100) || (n ? 100 : 0)); b.querySelector('span').innerHTML = N(n) + '<small>' + ctrSmall(n) + '</small>';
}

/* ---------- quran progress ---------- */
// first page of each juz in the Madinah Mushaf (604 pages), checked against Tanzil's quran-data
const JUZ_START = [1, 22, 42, 62, 82, 102, 121, 142, 162, 182, 201, 222, 242, 262, 282, 302, 322, 342, 362, 382, 402, 422, 442, 462, 482, 502, 522, 542, 562, 582];
const juzEnd = j => j >= 30 ? 604 : JUZ_START[j] - 1;                                       // last page of juz j
const doneJuzSeq = p => { let j = 0; while (j < 30 && juzEnd(j + 1) <= p) j++; return j; };    // finished juz count
const juzOfPage = p => { let j = 1; while (j < 30 && JUZ_START[j] <= p) j++; return j; };
function vQuran() {
  setWhere('ختم قرآن', 'یک ختم در ماه رمضان');
  const R = ramadanState(), q = Y().quran, dayN = R.inR ? R.num : 0;
  let h = '<div class="card"><h3>روش خواندن</h3><div class="sg" id="qMode"><button data-m="seq" class="' + (q.mode === 'seq' ? 'on' : '') + '">به ترتیب</button><button data-m="juz" class="' + (q.mode === 'juz' ? 'on' : '') + '">جزء به جزء (هر جزء جدا)</button></div></div>';
  if (q.mode === 'seq') {
    const done = doneJuzSeq(q.page), reading = Math.min(30, done + 1);
    h += '<div class="card"><h3>تا کجا خوانده‌ام؟</h3>'
      + '<div class="sec">جزء</div><div class="stepper"><button class="btn" id="jPrev"' + (done <= 0 ? ' disabled' : '') + '>‹ قبلی</button><div class="v"><b>' + N(done) + '</b><small>' + (done >= 30 ? 'ختم کامل شد' : 'جزء تمام شده · در حال خواندن جزء ' + N(reading)) + '</small></div><button class="btn pri" id="jNext"' + (done >= 30 ? ' disabled' : '') + '>تمام شد، بعدی ›</button></div>'
      + '<div class="sec">صفحه</div><div class="stepper"><button class="btn" data-padd="-1">−</button><div class="v"><input id="qPage" inputmode="numeric" value="' + N(q.page) + '"><br><small>از ۶۰۴ · ' + (q.page ? 'صفحه‌ی ' + N(q.page) + ' در جزء ' + N(juzOfPage(q.page)) : 'هنوز شروع نشده') + '</small></div><button class="btn" data-padd="1">+</button></div>'
      + '<div class="hint">جزء و صفحه هماهنگ‌اند: «بعدی» صفحه را به آخر جزء می‌برد؛ با وارد کردن صفحه، جزء تا وقتی تمام نشده جلو نمی‌رود. شماره‌ی صفحه بر اساس مصحف مدینه.</div></div>';
  }
  const doneSet = q.mode === 'seq' ? Array.from({ length: doneJuzSeq(q.page) }, (_, i) => i + 1) : q.juz;
  const pct = q.mode === 'seq' ? Math.round(100 * q.page / 604) : Math.round(100 * doneSet.length / 30);
  h += '<div class="card"><div class="stat"><div><small class="muted">پیشرفت ختم</small><b>' + N(pct) + '٪</b></div><div><small class="muted">جزء تمام‌شده</small><b>' + N(doneSet.length) + ' از ۳۰</b></div><div><small class="muted">برنامه تا امروز</small><b>' + N(Math.min(30, dayN)) + ' جزء</b></div></div></div>';
  h += '<div class="card"><h3>جزءها<span class="sp"></span><small>' + (q.mode === 'juz' ? 'هر جزئی را که خواندید بزنید' : 'خودکار از روی صفحه') + '</small></h3><div class="jgrid">';
  for (let j = 1; j <= 30; j++) h += '<button class="jc' + (doneSet.includes(j) ? ' on' : '') + (j === dayN ? ' today' : '') + (q.mode === 'seq' ? ' ro' : '') + '" data-j="' + j + '">' + N(j) + '</button>';
  h += '</div><div class="hint">کادر طلایی: جزء امروز طبق برنامه‌ی یک ختم.</div></div>';
  return h;
}
function setPage(p) { const q = Y().quran; q.page = Math.max(0, Math.min(604, p | 0)); save(); render(); }

/* ---------- prayer times ---------- */
function vTimes() {
  const c = city(), R = ramadanState(), pt = prayerTimes(c, R.cn.dayMs);
  setWhere('اوقات شرعی', c.fa);
  const nextK = PT_ROWS.map(r => r[0]).find(k => k !== 'midnight' && pt[k] > R.cn.h);
  let h = '<div class="card"><h3>امروز · ' + esc(c.fa) + '<span class="sp"></span><button class="btn sm" data-openset="1">تغییر شهر</button></h3><div class="hint" style="margin-top:-4px">' + faDate(R.cn.dayMs, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + esc(c.country) + '</div><div class="tsrc">اوقات شرعی بر اساس محاسبات مؤسسه‌ی ژئوفیزیک دانشگاه تهران</div><table class="tt">'
    + PT_ROWS.map(([k, n]) => '<tr class="' + (k === nextK ? 'next ' : '') + (k === 'imsak' || k === 'maghrib' ? 'key' : '') + '"><td>' + n + (k === 'maghrib' ? ' <span class="muted" style="font-size:11px">(افطار)</span>' : '') + (k === 'imsak' && S.imsakPad ? ' <span class="muted" style="font-size:11px">(' + N(S.imsakPad) + ' دقیقه احتیاط)</span>' : '') + '</td><td>' + hm(pt[k]) + '</td></tr>').join('')
    + '<tr><td>اذان صبح فردا</td><td>' + hm(prayerTimes(c, R.cn.dayMs + DAY).fajr) + '</td></tr></table>'
    + '<div class="hint">روش: مؤسسه‌ی ژئوفیزیک دانشگاه تهران (صبح ۱۷٫۷° · مغرب ۴٫۵° · نیمه‌شب: میانه‌ی غروب تا اذان صبح). افطار با اذان مغرب است، نه غروب آفتاب. زمان‌ها محاسبه‌ای‌اند و ممکن است یکی‌دو دقیقه با جدول رسمی فرق کنند؛ برای احتیاط از تنظیمات «احتیاط امساک» را بگذارید.</div></div>';
  let rows = '';
  for (let i = 0; i < 30; i++) {
    const ms = R.start + i * DAY, p = prayerTimes(c, ms);
    rows += '<tr class="' + (R.inR && R.num === i + 1 ? 'cur' : '') + '"><td>' + N(i + 1) + '</td><td>' + faDate(ms, { day: 'numeric', month: 'short' }) + '</td><td>' + hm(p.imsak) + '</td><td>' + hm(p.sunrise) + '</td><td>' + hm(p.dhuhr) + '</td><td>' + hm(p.maghrib) + '</td></tr>';
  }
  h += '<div class="card"><h3>جدول ماه رمضان ' + N(R.year) + '<span class="sp"></span><small>' + esc(c.fa) + (R.source !== 'manual' ? ' · آغاز طبق تقویم' : '') + '</small></h3><div style="overflow:auto"><table class="mtab"><tr><th>روز</th><th>تاریخ</th><th>امساک</th><th>طلوع</th><th>ظهر</th><th>افطار</th></tr>' + rows + '</table></div></div>';
  return h;
}

/* ---------- fonts compare ---------- */
function vFonts() {
  setWhere('مقایسه‌ی قلم‌ها', 'متن عربی دعاها');
  const ift = dua('iftitah').items.find(i => i.t === 'seg').ar, jo = dua('joshan-kabir').items.find(i => i.b === 1).ar;
  return '<div class="card"><div class="hint" style="margin:0">قلم انتخابی برای متن عربی همه‌ی دعاها به کار می‌رود.</div></div>'
    + FONTS.map(f => {
      const T = s => f.id === 'UthmanTaha' ? punct(esc(arFixFor('UthmanTaha', s))) : esc(s);
      return '<div class="fcmp' + (S.font === f.id ? ' on' : '') + '"><div class="fh"><b>' + esc(f.name) + '</b><span class="muted" style="font-size:12px">' + esc(f.note) + '</span><button class="btn sm' + (S.font === f.id ? ' pri' : '') + '" data-font="' + esc(f.id) + '">' + (S.font === f.id ? '✓ انتخاب شده' : 'انتخاب') + '</button></div>'
        + '<div class="ftx" style="font-family:\'' + f.id + '\',serif">' + T(ift) + '</div><div class="ftx" style="font-family:\'' + f.id + '\',serif;color:var(--accent);font-size:calc(var(--afs)*.85)">' + T(jo) + '</div></div>';
    }).join('');
}

/* ---------- list & about ---------- */
function vList() {
  setWhere('فهرست', 'دعاها و اعمال');
  const grp = (title, arr) => '<div class="card"><h3>' + title + '</h3>' + arr.join('') + '</div>';
  const dRow = d => '<div class="row" data-dua="' + d.id + '"><div class="nm"><div>' + esc(d.title) + '</div><div class="meta">' + esc(d.when) + '</div></div><span class="go">‹</span></div>';
  return grp('اعمال شب‌های قدر', AMAL.map(a => '<div class="row" data-amal="' + a.id + '"><span class="num"><b>✦</b></span><div class="nm"><div>' + esc(a.title) + '</div><div class="meta">' + esc(a.when) + '</div></div><span class="go">‹</span></div>'))
    + grp('دعاهای شب و سحر', DUAS.filter(d => ['night', 'sahar'].includes(d.kind)).map(dRow))
    + grp('دعاهای مخصوص', DUAS.filter(d => d.kind === 'special').map(dRow))
    + grp('دعاهای بعد از نماز', DUAS.filter(d => d.kind === 'taqib').map(dRow))
    + grp('دعاهای روزها', DUAS.filter(d => d.kind === 'day').map(d => '<div class="row" data-dua="' + d.id + '"><span class="num"><b>' + N(d.day) + '</b></span><div class="nm">' + esc(d.title) + '</div><span class="go">‹</span></div>'));
}
function vAbout() {
  setWhere('درباره', 'نسخه‌ی ' + N(VERSION));
  return '<div class="card"><div class="credit">توسعه یافته توسط محمد مهدی مجیری، التماس دعا</div>'
    + '<div class="sec">منابع</div><div class="hint srcs">متن دعاها و اعمال: کلیات مفاتیح‌الجنان، شیخ عباس قمی<br>ترجمه: استاد حسین انصاریان (از پایگاه <a href="https://erfan.ir" target="_blank" rel="noopener">erfan.ir</a>)<br>اوقات شرعی: روش مؤسسه‌ی ژئوفیزیک دانشگاه تهران<br>مختصات شهرها: GeoNames · نام فارسی شهرها: GeoNames و ویکی‌داده<br>شماره‌ی صفحه و جزء: مصحف مدینه (داده‌های Tanzil)<br>قلم‌ها: عثمان طه، Amiri، Scheherazade New، Vazirmatn، Lalezar</div>'
    + '<div class="sec">این نسخه</div><div class="hint">' + (IS_WEB ? 'نسخه‌ی وب (PWA): روز ماه رمضان خودکار محاسبه می‌شود و پس از اولین بار بدون اینترنت هم کار می‌کند.' : 'نسخه‌ی تک‌فایلی: بدون اینترنت کار می‌کند؛ روز ماه رمضان را یک بار تعیین کنید و هر روز خودکار جلو می‌رود.') + ' همه‌ی اطلاعات فقط روی همین دستگاه ذخیره می‌شود.</div></div>';
}

/* ---------- drawer & search ---------- */
function openDrawer(tab) { $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); if (tab) setTab(tab); renderDrawer(); }
function closeDrawer() { $('#drawer').classList.remove('on'); $('#scrim').classList.remove('on'); }
function setTab(tb) { $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === tb)); $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + tb)); }
let SIDX = null;
function searchIndex() {
  if (SIDX) return SIDX;
  SIDX = [];
  DUAS.forEach(d => d.items.forEach((it, i) => { if (it.t === 'seg') SIDX.push({ id: d.id, i, ar: it.ar, tr: it.tr, n: norm(it.ar) + ' | ' + norm(it.tr) }); }));
  return SIDX;
}
function snippet(text, q) {
  const n = norm(text), p = n.indexOf(q);
  if (p < 0) return esc(text.slice(0, 120));
  const plain = n.slice(Math.max(0, p - 40), p + q.length + 70);
  return (p > 40 ? '…' : '') + esc(plain).replace(esc(q), '<mark>' + esc(q) + '</mark>') + '…';
}
function renderDrawer() {
  const raw = toEn($('#duaFilter').value.trim()), q = norm(raw);
  const titleHits = DUAS.filter(d => !q || norm(d.title + ' ' + d.when).includes(q));
  let h = titleHits.filter(d => q || d.kind !== 'day').map(d => '<div class="row" data-dua="' + d.id + '"><div class="nm"><div>' + esc(d.title) + '</div><div class="meta">' + esc(d.when) + '</div></div></div>').join('');
  if (q.length >= 2) {
    const hits = searchIndex().filter(x => x.n.includes(q)).slice(0, 60);
    h += '<div class="grp-t">در متن دعاها' + (hits.length ? ' (' + N(hits.length) + (hits.length === 60 ? '+' : '') + ')' : '') + '</div>'
      + (hits.length ? hits.map(x => '<div class="row sres" data-dua="' + x.id + '" data-seg="' + x.i + '"><div class="nm"><div>' + esc(dua(x.id).title) + '</div><div class="snip">' + snippet(norm(x.ar).includes(q) ? x.ar : x.tr, q) + '</div></div></div>').join('') : '<div class="hint">چیزی پیدا نشد.</div>');
  }
  $('#duaList').innerHTML = h;
  $('#amalList').innerHTML = AMAL.map(a => '<div class="row" data-amal="' + a.id + '"><span class="num"><b>✦</b></span><div class="nm"><div>' + esc(a.title) + '</div><div class="meta">' + esc(a.when) + '</div></div></div>').join('');
  const R = ramadanState();
  let dl = ''; for (let d = 1; d <= 30; d++) dl += '<div class="row" data-dua="day-' + d + '"><span class="num"><b>' + N(d) + '</b></span><div class="nm"><div>' + (R.inR && R.num === d ? '<b>دعای روز ' + N(d) + ' · امروز</b>' : 'دعای روز ' + N(d)) + '</div>' + ([18, 20, 22].includes(d) ? '<div class="meta">شبِ بعد: شب قدر</div>' : '') + '</div></div>';
  $('#dayList').innerHTML = dl;
  $('#moreList').innerHTML = [['quran', 'ختم قرآن'], ['counter', 'ذکرشمار'], ['times', 'اوقات شرعی'], ['fonts', 'مقایسه‌ی قلم‌ها'], ['about', 'درباره']].map(([v, n]) => '<div class="row" data-go="' + v + '"><div class="nm">' + n + '</div></div>').join('');
}

/* ---------- settings panel ---------- */
let cityOpen = false;
function closeSet() { $('#setp').classList.remove('on'); cityOpen = false; }
function openSet() { $('#setp').classList.add('on'); renderSet(); }
function cityRows() {
  const q = norm(toEn(($('#cityQ') || {}).value || '').trim());
  const list = (q ? CITIES.filter(c => c.key.includes(q)) : CITIES).slice(0, 80);
  return list.map(c => '<div class="row' + (c.id === S.city ? ' on' : '') + '" data-city="' + c.id + '"><div class="nm"><div>' + esc(c.fa) + '</div><div class="meta">' + esc(c.country) + ' · ' + esc(c.en) + '</div></div></div>').join('') || '<div class="hint">شهری پیدا نشد. نزدیک‌ترین شهر بزرگ را انتخاب کنید.</div>';
}
function renderSet() {
  const R = ramadanState(), c = city();
  const seg = (k, opts, cur) => '<div class="sg" data-k="' + k + '">' + opts.map(([v, n]) => '<button data-v="' + v + '" class="' + (String(cur) === String(v) ? 'on' : '') + '">' + n + '</button>').join('') + '</div>';
  const manualNow = R.source === 'manual' && R.inR ? R.num : 0;
  const dayOpts = (IS_WEB ? '<option value="auto"' + (S.calMode === 'auto' ? ' selected' : '') + '>خودکار (طبق تقویم)</option>' : '')
    + (!manualNow && !(IS_WEB && S.calMode === 'auto') ? '<option value="" selected>تعیین نشده / خارج از ماه رمضان</option>' : '')
    + dayOptions(S.calMode === 'manual' ? manualNow : 0)
    + (!IS_WEB && manualNow ? '<option value="clear">پاک کردن (خارج از ماه رمضان)</option>' : '');
  $('#setp').innerHTML =
    '<div class="grp"><div class="line"><span>تعیین شهر</span><button class="sel cityBtn" id="cityBtn"><span>' + esc(c.fa) + ' — ' + esc(c.country) + '</span><span>▾</span></button></div>'
    + (cityOpen ? '<div id="cityPick"><input class="filter" id="cityQ" placeholder="نام شهر یا کشور (فارسی یا انگلیسی)" autocomplete="off"><div id="cityList">' + cityRows() + '</div></div>' : '') + '</div>'
    + '<div class="grp"><div class="lbl">احتیاط امساک (دقیقه قبل از اذان صبح)</div><div class="line"><input type="range" id="padRange" min="0" max="10" step="1" value="' + S.imsakPad + '"><span class="rv" id="padVal">' + (S.imsakPad ? N(S.imsakPad) + ' دقیقه' : 'بدون احتیاط') + '</span></div></div>'
    + '<div class="grp"><div class="line"><span>امروز</span><select class="sel" id="daySel">' + dayOpts + '</select></div>'
    + '<div class="hint">' + (IS_WEB ? 'خودکار: طبق تقویم ام‌القری؛ با انتخاب روز، روزهای بعد خودکار جلو می‌رود.' : 'با انتخاب روز، روزهای بعد خودکار جلو می‌رود.') + '</div>'
    + (IS_WEB && S.calMode === 'auto' ? '<div class="inl"><span class="muted" style="flex:1">اصلاح تقویم: ' + (S.adj ? (S.adj > 0 ? '+' : '−') + N(Math.abs(S.adj)) + ' روز' : 'بدون اصلاح') + '</span><button class="btn sm" data-adj="-1">−۱ روز</button><button class="btn sm" data-adj="1">+۱ روز</button></div>' : '') + '</div>'
    + '<div class="grp"><div class="lbl"><span>قلم عربی</span><a href="#" data-go="fonts">مقایسه‌ی قلم‌ها</a></div>' + seg('font', FONTS.map(f => [f.id, f.name]), S.font) + '</div>'
    + '<div class="grp"><div class="lbl">اندازه‌ی متن</div><div class="sg"><button data-fz="-2">− کوچک‌تر</button><button disabled>' + N(S.afs) + '</button><button data-fz="2">+ بزرگ‌تر</button></div></div>'
    + '<div class="grp"><div class="lbl">نمایش دعا</div>' + seg('show', [['both', 'عربی و ترجمه'], ['ar', 'فقط عربی']], S.show) + '</div>'
    + '<div class="grp"><div class="lbl">حالت رنگ</div>' + seg('theme', [['light', '☀ روز'], ['dark', '☾ شب'], ['auto', 'خودکار']], S.theme) + '</div>'
    + '<div class="grp"><div class="lbl">لرزش ذکرشمار</div>' + seg('vibrate', [[true, 'روشن'], [false, 'خاموش']], S.vibrate) + '</div>';
  if (cityOpen) { const qi = $('#cityQ'); qi.focus({ preventScroll: true }); const on = $('#cityList .row.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }
}

/* ============================================================
   AUDIO & SAHAR MODE
   Web: the recitations come from this app's own server (media/…); the service worker keeps a copy
   after the first play. Single file: they come from the internet once and are kept in IndexedDB
   (needs a source that allows it — the build's --audio-base; erfan.ir itself only allows streaming).
   The pauses between phrases were found ahead of time (tools/audio_prepare.py → data/audio.json):
   the time left until the dawn azan is spoken only at such a pause.
   ============================================================ */
const AUD = document.createElement('audio');
AUD.controls = true; AUD.preload = 'none'; AUD.id = 'aud';
const AUDIO_BASE = INLINE ? (INLINE.audioBase || '') : 'media/';
function parkAudio() { const h = $('#audHold'); if (h && AUD.parentElement !== h) h.appendChild(AUD); }
const recOf = id => (AUDIO[id] || [])[S.reciter[id] || 0] || (AUDIO[id] || [])[0];
const remoteUrl = r => AUDIO_BASE ? AUDIO_BASE + r.file : r.url;

/* ---- keep a downloaded copy (single file: IndexedDB; web: the service worker's cache) ---- */
const idb = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => { const q = indexedDB.open('monajat-audio', 1); q.onupgradeneeded = () => q.result.createObjectStore('f'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction('f', mode), r = fn(t.objectStore('f')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }));
  return { get: k => tx('readonly', s => s.get(k)), put: (k, v) => tx('readwrite', s => s.put(v, k)) };
})();
const saving = new Set();
let objUrl = null;
async function isSaved(r) {
  try {
    if (IS_WEB) return !!(window.caches && await caches.match(AUDIO_BASE + r.file));
    return !!(await idb.get(r.file));
  } catch (e) { return false; }
}
async function saveCopy(r) {         // download the whole file once, in the background
  if (!IS_WEB && !AUDIO_BASE) { r.noSave = true; audStatus(); return; }   // erfan.ir allows streaming only
  if (saving.has(r.file) || await isSaved(r)) return;
  saving.add(r.file); audStatus();
  try {
    if (IS_WEB) { const c = await caches.open('monajat-audio'); await c.add(AUDIO_BASE + r.file); }
    else {
      const res = await fetch(remoteUrl(r)); if (!res.ok) throw new Error(res.status);
      await idb.put(r.file, await res.blob());
    }
  } catch (e) { r.noSave = true; }
  saving.delete(r.file); audStatus();
}
async function audStatus() {
  const el = $('#audState'); if (!el || !AUD.dataset.file) return;
  const r = (AUDIO[AUD.dataset.dua] || []).find(x => x.file === AUD.dataset.file); if (!r) return;
  el.textContent = await isSaved(r) ? '✓ روی این دستگاه ذخیره شده؛ دفعه‌های بعد بدون اینترنت پخش می‌شود.'
    : saving.has(r.file) ? 'در حال ذخیره برای دفعه‌های بعد…'
      : r.noSave ? (IS_WEB ? 'پخش از سرور برنامه.' : 'پخش از اینترنت (erfan.ir)؛ این منبع اجازه‌ی ذخیره نمی‌دهد.')
        : (IS_WEB ? 'بار اول از سرور برنامه گرفته و برای دفعه‌های بعد ذخیره می‌شود.' : 'بار اول از اینترنت گرفته و برای دفعه‌های بعد ذخیره می‌شود.');
}
async function setReciter(id, i) {
  const list = AUDIO[id]; if (!list) return;
  const r = list[i] || list[0];
  if (AUD.dataset.file === r.file) { audStatus(); return; }
  const playing = !AUD.paused;
  AUD.dataset.file = r.file; AUD.dataset.dua = id;
  let src = IS_WEB ? AUDIO_BASE + r.file : remoteUrl(r);
  if (!IS_WEB) { try { const b = await idb.get(r.file); if (b) { if (objUrl) URL.revokeObjectURL(objUrl); src = objUrl = URL.createObjectURL(b); } } catch (e) { } }
  AUD.src = src;
  if (playing) AUD.play().catch(() => { });
  if (SM && SM.id === id) { SM.pauses = r.pauses; SM.prevT = null; }
  audStatus();
}
AUD.addEventListener('playing', () => { const r = (AUDIO[AUD.dataset.dua] || []).find(x => x.file === AUD.dataset.file); if (r && !AUD.src.startsWith('blob:')) saveCopy(r); });

const SAHAR_IDS = ['sahar', 'abuhamza'];
const mins = s => N(Math.round(s / 60));
function audioCard(id) {
  const list = AUDIO[id]; if (!list) return '';
  const cur = S.reciter[id] || 0, sahar = SAHAR_IDS.includes(id), running = SM && SM.id === id;
  if (AUD.dataset.dua !== id && !SM) setReciter(id, cur);
  return '<div class="card player"><h3>🌙 ' + (sahar ? 'صوت به همراه اعلام زمان تا اذان صبح' : 'صوت دعا') + '</h3>'
    + '<div class="inl"><select class="sel" id="recSel" style="flex:1;width:auto">' + list.map((r, i) => '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + esc(r.reciter) + ' · ' + mins(r.dur) + ' دقیقه</option>').join('') + '</select>'
    + '</div>'
    + '<div id="audSlot"></div>'
    + (sahar && !running ? '<div class="readdone" style="margin-top:8px"><button class="btn pri" id="saharStart">▶ شروع با اعلام زمان تا اذان</button></div>' : '')
    + '<div class="hint" id="audState" style="margin-bottom:0"></div>'
    + (sahar ? '<div class="hint" style="margin:2px 0 0">از یک ساعت مانده به اذان صبح، هر ده دقیقه و سپس در پنج و دو دقیقه‌ی آخر، زمان باقی‌مانده در مکث بین دو فراز اعلام می‌شود.</div>' : '') + '</div>';
}

let SM = null, AC = null, VBUF = null, VEL = null, WL = null;
function minsToFajr() {          // minutes until the next dawn azan in the chosen city
  const c = city(), cn = cityNow(), today = prayerTimes(c, cn.dayMs).fajr;
  const f = cn.h < today ? today : 24 + prayerTimes(c, cn.dayMs + DAY).fajr;
  return (f - cn.h) * 60;
}
const MARKS = [60, 50, 40, 30, 20, 10, 5, 2];     // minutes before the azan; each is said once
function dueMark() {             // the mark to say now: from 30 s before it until 90 s after it, else it is skipped
  const m = minsToFajr(); if (isNaN(m) || !SM) return null;
  for (const M of MARKS) {
    if (SM.said[M]) continue;
    if (m < M - 1.5) { SM.said[M] = true; continue; }
    if (m <= M + 0.5) return M;
  }
  return null;
}
function nextMark() { const m = minsToFajr(); return MARKS.find(M => !SM.said[M] && M < m + 0.5); }
function voiceReady() {          // call from a click: the audio context must be created inside it
  const C = window.AudioContext || window.webkitAudioContext;
  try { if (!AC && C) AC = new C(); } catch (e) { AC = null; }
  return (async () => {
    try {
      if (AC && AC.state === 'suspended') await AC.resume();
      if (AC && !VBUF) VBUF = await AC.decodeAudioData(await (await fetch(VOICE_SRC)).arrayBuffer());
    } catch (e) { VBUF = null; }
    if (!VBUF && !VEL) { VEL = new Audio(VOICE_SRC); VEL.preload = 'auto'; }
  })();
}
function playClip(k) {
  const [st, du] = VOICE.clips[k];
  return new Promise(res => {
    if (AC && VBUF) { const n = AC.createBufferSource(); n.buffer = VBUF; n.connect(AC.destination); n.onended = res; n.start(0, st, du); return; }
    VEL.currentTime = st; VEL.play().catch(res); setTimeout(() => { VEL.pause(); res(); }, du * 1000 + 150);
  });
}
async function keepAwake() { try { if ('wakeLock' in navigator && !document.hidden) WL = await navigator.wakeLock.request('screen'); } catch (e) { } }
const due = () => SM && !SM.busy && dueMark() != null;
async function announce() {
  if (!SM || SM.busy) return;
  const M = dueMark(); if (M == null) return;
  SM.said[M] = true;
  const k = 'm' + M; if (!VOICE.clips[k]) { toast(N(M) + ' دقیقه تا اذان صبح'); return; }
  SM.busy = true; updBar();
  const resume = !AUD.paused;
  if (!AUD.paused) AUD.pause();
  toast(VOICE.text[k]);
  await playClip(k);
  if (!SM) return;
  SM.busy = false;
  if (resume) setTimeout(() => { if (SM) AUD.play().catch(() => toast('پخش صوت ممکن نشد')); }, 350);
  updBar();
}
function startSahar(id) {
  const r = recOf(id); if (!r) return;
  if (VIEW !== 'dua' || ARG !== id) go('dua', id);
  SM = { id, said: {}, busy: false, pauses: r.pauses, prevT: null, tick: null };
  voiceReady();                  // inside the click: phones allow audio only then
  setReciter(id, S.reciter[id] || 0).then(() => AUD.play().catch(() => toast('پخش صوت ممکن نشد')));
  keepAwake();
  dueMark();                     // marks already passed are skipped
  const m = minsToFajr();
  if (isNaN(m)) toast('در این شهر امروز اذان صبح محاسبه نمی‌شود');
  else if (m > 60.5) toast('اعلام زمان از یک ساعت مانده به اذان صبح شروع می‌شود');
  SM.tick = setInterval(() => {
    const t = minsToFajr();
    if (t <= 0 || (SM.said[2] && t > 3)) { endSahar('fajr'); return; }     // after the azan the count jumps to tomorrow's
    updBar();
    // no pause between phrases came in time (or the recitation is paused): say it anyway, still close to the mark
    const M = due() ? dueMark() : null;
    if (M != null && (AUD.paused || t <= M - 0.4)) announce();
  }, 10000);
  render();
}
function endSahar(why) {
  if (!SM) return;
  clearInterval(SM.tick); SM = null;
  if (why !== 'ended' && why !== 'fajr') AUD.pause();
  try { WL && WL.release(); } catch (e) { } WL = null;
  $('#saharBar').classList.remove('on'); document.body.classList.remove('sahar-on');
  toast(why === 'fajr' ? 'وقت اذان صبح است' : why === 'ended' ? 'دعا به پایان رسید' : 'پخش و اعلام زمان متوقف شد');
  if (VIEW === 'dua') render();
}
function updBar() {
  const b = $('#saharBar'); if (!SM) { b.classList.remove('on'); return; }
  const m = minsToFajr(), left = isNaN(m) ? '—' : m >= 60 ? N(Math.floor(m / 60)) + ' ساعت و ' + N(Math.floor(m % 60)) + ' دقیقه' : N(Math.max(0, Math.floor(m))) + ' دقیقه';
  const nm = nextMark(), nextTxt = nm == null ? 'اعلام دیگری نمانده است' : m > 60.5 ? 'اعلام از یک ساعت مانده به اذان' : 'اعلام بعدی: ' + N(nm) + ' دقیقه مانده به اذان، در مکث بین فرازها';
  b.innerHTML = '<div class="sb-t"><b>🌙 تا اذان صبح: ' + left + '</b><small>' + (SM.busy ? 'در حال اعلام…' : (AUD.paused ? 'صوت متوقف است · ' : '') + nextTxt) + '</small></div>'
    + (VIEW === 'dua' && ARG === SM.id ? '' : '<button class="btn sm" id="sbGo">بازگشت به دعا</button>')
    + '<button class="btn sm" id="sbPlay">' + (AUD.paused ? '▶ ادامه' : '❚❚ مکث') + '</button>'
    + '<button class="btn sm" id="sbStop">■ پایان</button>';
  b.classList.add('on'); document.body.classList.add('sahar-on');
}
AUD.addEventListener('timeupdate', () => {
  if (!SM || SM.busy || !SM.pauses || AUD.dataset.dua !== SM.id) return;
  const t = AUD.currentTime, prev = SM.prevT; SM.prevT = t;
  if (prev == null || t < prev || t - prev > 2) return;          // a seek, not playback
  if (due() && SM.pauses.some(p => p > prev && p <= t)) announce();
});
['play', 'pause'].forEach(ev => AUD.addEventListener(ev, () => { if (SM) updBar(); }));
AUD.addEventListener('ended', () => { if (SM) endSahar('ended'); });
AUD.addEventListener('error', () => { if (AUD.getAttribute('src')) toast(IS_WEB ? 'صوت بارگذاری نشد' : 'صوت بارگذاری نشد؛ اینترنت را بررسی کنید'); });

/* today page: the sahar duas as a section of their own */
function saharSection(R, n) {
  const y = Y(), ctx = 's' + n;
  return '<div class="card sahar-sec"><h3>🌙 دعای سحر و ابوحمزه<span class="sp"></span><small>سحر روز ' + N(n) + '</small></h3>'
    + '<div class="hint" style="margin-top:-4px">صوت به همراه اعلام زمان تا اذان صبح</div>'
    + SAHAR_IDS.map(id => {
      const d = dua(id), k = ctx + ':d:' + id, on = !!y.done[k], list = AUDIO[id] || [];
      return '<div class="row' + (on ? ' done' : '') + '" data-dua="' + id + '" data-ctx="' + ctx + '"><span class="chk' + (on ? ' on' : '') + '" data-tick="' + k + '">' + chkSvg + '</span><div class="nm"><div>' + esc(d.title) + '</div><div class="meta">' + N(list.length) + ' قاری · ' + esc(recOf(id) ? recOf(id).reciter : '') + '</div></div>'
        + (list.length ? '<button class="btn sm pri" data-sahargo="' + id + '">▶ شروع</button>' : '') + '</div>';
    }).join('') + '</div>';
}
function inSaharTime(R) {     // between the shar'i midnight and the dawn azan
  const pt = prayerTimes(city(), R.cn.dayMs), t = R.cn.h;
  if (isNaN(pt.midnight) || isNaN(pt.fajr)) return { on: false };
  if (pt.midnight > pt.fajr && t >= pt.midnight) return { on: true, next: true };   // still before the civil midnight: tomorrow's sahar
  return { on: pt.midnight > pt.fajr ? t < pt.fajr : t >= pt.midnight && t < pt.fajr, next: false };
}

/* ============================================================
   EVENTS
   ============================================================ */
function bindEvents() {
  $('#menuBtn').onclick = () => openDrawer();
  $('#closeDr').onclick = closeDrawer; $('#scrim').onclick = closeDrawer;
  $$('.tab').forEach(b => b.onclick = () => setTab(b.dataset.t));
  $('#duaFilter').oninput = renderDrawer;
  $('#themeBtn').onclick = () => { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme(); };
  $('#setBtn').onclick = e => { e.stopPropagation(); if ($('#setp').classList.contains('on')) closeSet(); else openSet(); };
  $('#contBtn').onclick = () => { if (S.last && dua(S.last)) go('dua', S.last); else toast('هنوز جای خواندنی ثبت نشده است. روی یک فراز دعا بزنید.'); };
  document.addEventListener('click', e => { if (!e.target.isConnected) return; if (!e.target.closest('#setp') && !e.target.closest('#setBtn') && !e.target.closest('[data-openset]')) closeSet(); });

  $('#setp').addEventListener('click', e => {
    const cr = e.target.closest('[data-city]');
    if (cr) { S.city = cr.dataset.city; cityOpen = false; save(); toast('شهر: ' + city().fa); renderSet(); render(); return; }
    const b = e.target.closest('button,a'); if (!b) return;
    if (b.id === 'cityBtn') { cityOpen = !cityOpen; renderSet(); return; }
    if (b.dataset.go) { e.preventDefault(); go(b.dataset.go); return; }
    if (b.dataset.fz) S.afs = Math.max(18, Math.min(44, S.afs + +b.dataset.fz));
    else if (b.dataset.adj) S.adj += +b.dataset.adj;
    else if (b.dataset.v != null) { const k = b.parentElement.dataset.k; let v = b.dataset.v; if (k === 'vibrate') v = v === 'true'; S[k] = v; }
    else return;
    save(); applyTheme(); applyLook(); renderSet(); render();
  });
  $('#setp').addEventListener('input', e => {
    if (e.target.id === 'padRange') { S.imsakPad = +e.target.value; $('#padVal').textContent = S.imsakPad ? N(S.imsakPad) + ' دقیقه' : 'بدون احتیاط'; save(); render(); }
    if (e.target.id === 'cityQ') $('#cityList').innerHTML = cityRows();
  });
  $('#setp').addEventListener('change', e => {
    if (e.target.id !== 'daySel') return;
    const v = e.target.value;
    if (v === 'auto') { S.calMode = 'auto'; }
    else if (v === 'clear') { S.manualStart = null; }
    else if (v) { setDay(+v); toast('امروز: روز ' + N(v) + ' · از فردا خودکار جلو می‌رود'); }
    save(); renderSet(); render();
  });

  document.addEventListener('click', e => {
    const t = e.target;
    if (!t.isConnected || t.closest('#setp')) return;
    if (t.closest('[data-openset]')) { e.stopPropagation(); cityOpen = true; openSet(); return; }
    if (t.closest('details>summary')) return;
    const tick = t.closest('[data-tick]');
    if (tick) { e.stopPropagation(); const k = tick.dataset.tick; setTick(k, !Y().done[k]); return; }
    const all = t.closest('[data-amalall]');
    if (all) {
      const id = all.dataset.amalall, ctx = amalCtx(id), y = Y(), p = amalProgress(id), on = p.done !== p.total;
      flat(id).filter(s => s.t !== 'group').forEach(s => { const k = ctx + ':' + id + ':' + s.k; if (on) y.done[k] = true; else delete y.done[k]; }); save(); render(); return;
    }
    if (t.id === 'dayQuickBtn') { setDay(+$('#dayQuick').value); toast('امروز: روز ' + N($('#dayQuick').value) + ' · از فردا خودکار جلو می‌رود'); render(); return; }
    if (t.id === 'readDone') { const k = t.dataset.k, on = !Y().done[k]; setTick(k, on); t.textContent = on ? '✓ خوانده شد' : 'خواندم ✓'; t.classList.toggle('pri', !on); if (on) toast('ثبت شد'); return; }
    const tq = t.closest('.tq .peek'); if (tq) { tq.closest('.tq').classList.add('open'); return; }
    const tqc = t.closest('[data-tqclose]'); if (tqc) { const q = tqc.closest('.tq'); q.classList.remove('open'); q.scrollIntoView({ block: 'nearest' }); return; }
    const cnt = t.closest('[data-cnt]'); if (cnt) { bump(cnt.dataset.cnt, +cnt.dataset.max, 1); return; }
    const dec = t.closest('[data-dec]'); if (dec) { const r = $('[data-cnt="' + dec.dataset.dec + '"]'); bump(dec.dataset.dec, +r.dataset.max, -1); return; }
    const zero = t.closest('[data-zero]'); if (zero) { const k = zero.dataset.zero, r = $('[data-cnt="' + k + '"]'); bump(k, +r.dataset.max, -(Y().cnt[k] || 0)); return; }
    const seg = t.closest('.seg[data-seg]');
    if (seg && VIEW === 'dua') { const i = +seg.dataset.seg; S.pos[ARG] = i; S.last = ARG; save(); $$('.seg.last').forEach(x => x.classList.remove('last')); seg.classList.add('last'); toast('تا اینجا خواندم · با «ادامه» برمی‌گردید'); return; }
    if (t.closest('#saharStart')) { startSahar(ARG); return; }
    const sg = t.closest('[data-sahargo]'); if (sg) { e.stopPropagation(); startSahar(sg.dataset.sahargo); return; }
    if (t.closest('#sbPlay')) { if (AUD.paused) AUD.play().catch(() => toast('پخش صوت ممکن نشد')); else AUD.pause(); return; }
    if (t.closest('#sbStop')) { endSahar(); return; }
    if (t.closest('#sbGo')) { if (SM) go('dua', SM.id); return; }
    const g = t.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
    const d = t.closest('[data-dua]'); if (d) { go('dua', d.dataset.dua, { ctx: d.dataset.ctx, seg: d.dataset.seg != null ? +d.dataset.seg : null }); return; }
    const a = t.closest('[data-amal]'); if (a) { go('amal', a.dataset.amal); return; }
    const f = t.closest('[data-font]'); if (f) { S.font = f.dataset.font; save(); applyLook(); render(); toast('قلم عربی تغییر کرد'); return; }
    if (t.id === 'resetAmal') { if (!confirm('همه‌ی تیک‌ها و شمارش‌های این عمل صفر شود؟')) return; const y = Y(), pre = ':' + ARG + ':'; Object.keys(y.done).forEach(k => k.includes(pre) && delete y.done[k]); Object.keys(y.cnt).forEach(k => k.includes(pre) && delete y.cnt[k]); save(); render(); return; }
    // counter
    if (t.closest('#tapBtn')) { tapCounter(1); return; }
    if (t.id === 'cDec') { tapCounter(-1); return; }
    if (t.id === 'cZero') { S.counter = 0; save(); render(); return; }
    // quran
    const q = Y().quran;
    const qm = t.closest('#qMode button'); if (qm) { q.mode = qm.dataset.m; save(); render(); return; }
    if (t.closest('#jNext')) { setPage(juzEnd(Math.min(30, doneJuzSeq(q.page) + 1))); toast('جزء ' + N(doneJuzSeq(q.page)) + ' تمام شد'); return; }
    if (t.closest('#jPrev')) { const dn = doneJuzSeq(q.page); setPage(dn <= 1 ? 0 : juzEnd(dn - 1)); return; }
    const pa = t.closest('[data-padd]'); if (pa) { setPage(q.page + +pa.dataset.padd); return; }
    const jc = t.closest('[data-j]'); if (jc && q.mode === 'juz') { const j = +jc.dataset.j; q.juz = q.juz.includes(j) ? q.juz.filter(x => x !== j) : q.juz.concat(j); save(); render(); return; }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'recSel') { S.reciter[ARG] = +e.target.value; save(); setReciter(ARG, +e.target.value).then(() => { if (SM && SM.id === ARG) AUD.play().catch(() => { }); }); }
  });
  document.addEventListener('change', e => { if (e.target.id === 'qPage') { const p = +toEn(e.target.value); if (p >= 0 && p <= 604) setPage(p); else { toast('شماره‌ی صفحه بین ۰ تا ۶۰۴'); render(); } } });
  document.addEventListener('keydown', e => {
    if (VIEW === 'counter' && e.code === 'Space' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); tapCounter(1); }
    if (e.key === 'Enter' && e.target.id === 'qPage') e.target.blur();
    if (e.key === 'Escape') { closeDrawer(); closeSet(); }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  addEventListener('resize', applyUI);
  // a new day while the app stays open: refresh the today page
  document.addEventListener('visibilitychange', () => { if (!document.hidden && VIEW === 'today') render(); if (!document.hidden && SM) keepAwake(); });
}

/* phones: the bottom bar must live outside the header (its blur makes it a containing block), as in the Quran app */
function applyUI() {
  const mob = matchMedia('(max-width:640px)').matches, tools = $('#tools');
  if (mob && tools.parentElement !== document.body) document.body.appendChild(tools);
  if (!mob && tools.parentElement !== $('#bar')) $('#bar').appendChild(tools);
}

/* ---------- start ---------- */
async function start() {
  applyTheme(); applyLook(); applyUI();
  try {
    const [d, a, c, au, vo] = await Promise.all(['duas', 'amal', 'cities', 'audio', 'voice'].map(n => loadJSON('data/' + n + '.json')));
    DUAS = d; AMAL = a; AUDIO = au; VOICE = vo;
    CITIES = c.map(r => ({ id: r[0], fa: r[1], en: r[2], country: r[3], lat: r[4], lon: r[5], tz: r[6], key: norm(r[1] + ' ' + r[2] + ' ' + r[3]) }));
  } catch (e) {
    $('#view').innerHTML = '<div class="card"><b>داده‌ها بارگذاری نشد.</b><div class="hint">' + esc(e.message) + '<br>نسخه‌ی وب باید از روی سرور (http) باز شود؛ برای استفاده‌ی بدون سرور، فایل تکی را باز کنید.</div></div>';
    return;
  }
  if (!S.city || !CITIES.find(x => x.id === S.city)) { S.city = guessCity(); save(); }
  bindEvents(); render();
  if (IS_WEB && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // the page came from the old cache: when the new version takes over, reload once to show it
    // (not in the middle of a sahar recitation: then on the next start instead)
    const had = !!navigator.serviceWorker.controller; let done = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had || done) return; done = true;
      if (SM) toast('نسخه‌ی تازه آماده است؛ بعد از پایان دعا صفحه را دوباره باز کنید'); else location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => { });
  }
}
start();
