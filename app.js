'use strict';

const GOAL_MIN = 180; // 4단계에서 설정으로 바뀜
const STORE_KEY = 'my3hrs.v1';
const LEGACY_ENTRIES = 'my3hr.entries';
const LEGACY_TIMER = 'my3hr.timerStart';

// ---------- 저장 ----------
// data = { version: 1, entries: [{ id, date: 'YYYY-MM-DD', minutes, tagId, note? }],
//          pending: { 아직 클라우드에 안 올린 기록 id: 변경 번호 }, syncUser, syncedAt,
//          activities: [활동 버튼 이름] (고친 적 없으면 없음), activitiesPending: 변경 번호 }
function readJSON(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
}
function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch { /* 저장 불가 환경 */ }
}
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

function loadData() {
  const stored = readJSON(STORE_KEY);
  if (stored && Array.isArray(stored.entries)) return { pending: {}, ...stored };
  // 초안(타이머·메모 버전) 데이터 이전: 메모는 버리고 태그 없음으로
  const legacy = readJSON(LEGACY_ENTRIES);
  const migrated = { version: 1, entries: [], pending: {} };
  if (Array.isArray(legacy)) {
    for (const e of legacy) {
      if (e && typeof e.date === 'string' && e.minutes > 0) {
        migrated.entries.push({ id: newId(), date: e.date, minutes: Math.round(e.minutes), tagId: null });
      }
    }
  }
  try { localStorage.removeItem(LEGACY_TIMER); } catch {}
  return migrated;
}
let data = loadData();
persist();
// 같은 브라우저의 다른 탭에서 바뀐 내용을 따라간다
window.addEventListener('storage', ev => { if (ev.key === STORE_KEY) { data = loadData(); render(); } });

// 기록이 바뀌면 부른다: 저장하고, 다시 그리고, 동기화(sync.js)에 알린다
let onLocalChange = () => {};
function markPending(id) { data.pending[id] = newId(); }
function changed(id) { markPending(id); persist(); render(); onLocalChange(); }

// ---------- 분류와 활동 ----------
// 분류(왜)와 활동(무엇)은 따로 고른다. 기록에는 tagId = '분류 id:활동 이름'으로 남긴다 (둘 다 없으면 null).
// 분류 이름은 여기서만 바꾸면 된다. id는 저장된 기록이 쓰므로 바꾸지 않는다.
const CATEGORIES = [
  { id: 'body', name: 'Body', hint: '몸',
    doodle: 'M2 27c6 4 13-1 15-9 2-9-8-10-8-1 0 10 12 12 17 3 4-8-4-13-6-5-2 9 8 15 18 8' },
  { id: 'mind', name: 'Mind', hint: '마음',
    doodle: 'M19 22c0-4 6-4 7 0 1 6-8 8-12 3-5-7 2-15 10-14 9 1 13 11 8 18-6 7-18 6-23-2C4 18 8 7 18 4c4-1 8-1 11 1' },
  { id: 'joy', name: 'Joy', hint: '즐거움',
    doodle: 'M17.3 15.2C8.6 -1.5 35.7 3.1 23.8 16.0C37.1 3.1 41.5 31.9 24.8 22.8C41.5 33.1 17.6 43.4 19.3 25.5C16.7 43.0 -1.2 24.4 14.6 21.0C-4.9 24.1 6.9 -2.5 17.3 15.2' },
  { id: 'craft', name: 'Craft', hint: '성장',
    doodle: 'M20 38c2-7-1-12 0-19M20 24C11 25 5 20 4 11c10-1 16 4 16 13M20 19c-1-8 5-14 15-14 0 10-6 15-15 14' },
];
const DEFAULT_ACTIVITIES = ['독서', '운동', '산책', '명상', '공부', '휴식'];
const categoryName = id => (CATEGORIES.find(c => c.id === id) || { name: id }).name;
function splitTag(tagId) {
  if (!tagId) return { cat: '', act: '' };
  const i = tagId.indexOf(':');
  return i < 0 ? { cat: '', act: tagId } : { cat: tagId.slice(0, i), act: tagId.slice(i + 1) };
}
const joinTag = (cat, act) => (cat || act ? `${cat}:${act}` : null);
const cleanName = s => s.trim().replace(/\s+/g, ' ');

const activities = () => data.activities || DEFAULT_ACTIVITIES;
function setActivities(list) {
  data.activities = list;
  data.activitiesPending = newId();
  persist(); onLocalChange();
}
function addActivity(name) {
  if (name && !activities().includes(name)) setActivities([...activities(), name]);
}
// 이 활동에 가장 최근에 고른 분류
function lastCategoryOf(act) {
  const same = data.entries.map((e, i) => ({ date: e.date, i, ...splitTag(e.tagId) }))
    .filter(t => t.act === act && t.cat)
    .sort((a, b) => b.date.localeCompare(a.date) || b.i - a.i);
  return same.length ? same[0].cat : '';
}

// ---------- 날짜 (월요일 시작) ----------
const pad = n => String(n).padStart(2, '0');
function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(x, -((x.getDay() + 6) % 7));
}
function fmtShort(d) { return `${d.getMonth() + 1}/${d.getDate()}`; }
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
function fmtMin(min) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}
function thisWeek() {
  const start = weekStart(new Date());
  return { start, from: ymd(start), to: ymd(addDays(start, 6)) };
}
function inRange(e, from, to) { return e.date >= from && e.date <= to; }
function weekOf(start) {
  const from = ymd(start), to = ymd(addDays(start, 6));
  return data.entries.filter(e => inRange(e, from, to)).sort((a, b) => a.date.localeCompare(b.date));
}
function weekMinutes(start) { return weekOf(start).reduce((s, e) => s + e.minutes, 0); }
// 이번 주(오늘까지)만 추가·수정 가능, 지난 주는 잠금
function isEditableDate(date) {
  const { from } = thisWeek();
  return date >= from && date <= ymd(new Date());
}

// ---------- 기록 조작 ----------
function addEntry(date, minutes, tagId = null, note = '') {
  const e = { id: newId(), date, minutes, tagId, note };
  data.entries.push(e);
  changed(e.id);
  return e;
}
function updateEntry(id, date, minutes, tagId, note) {
  const e = data.entries.find(x => x.id === id);
  if (!e || !isEditableDate(e.date)) return;
  e.date = date; e.minutes = minutes; e.tagId = tagId; e.note = note;
  changed(id);
}
function removeEntry(id) {
  const i = data.entries.findIndex(x => x.id === id);
  if (i < 0) return null;
  const [e] = data.entries.splice(i, 1);
  changed(id);
  return e;
}

// ---------- 토스트 (되돌리기) ----------
const $ = id => document.getElementById(id);
let toastTimer = null, undoFn = null;
function toast(text, undo) {
  $('toast-text').textContent = text;
  undoFn = undo;
  $('toast-undo').hidden = !undo;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}
function hideToast() { $('toast').hidden = true; undoFn = null; }
$('toast-undo').onclick = () => { const f = undoFn; hideToast(); if (f) f(); };

// ---------- 햇살 ----------
// 광선 하나가 5분. 목표(3시간)를 채우면 36개가 모두 켜진다.
const RAY_MIN = 5;
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(name, attrs) {
  const el = document.createElementNS(SVG_NS, name);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
// 중심 (cx, cy)에서 deg 방향(12시가 0도, 시계 방향)으로 뻗는 선
function ray(cx, cy, r1, r2, deg, cls) {
  const a = deg * Math.PI / 180, x = Math.sin(a), y = -Math.cos(a);
  return svgEl('line', {
    x1: (cx + r1 * x).toFixed(2), y1: (cy + r1 * y).toFixed(2),
    x2: (cx + r2 * x).toFixed(2), y2: (cy + r2 * y).toFixed(2),
    class: cls,
  });
}
// 분류마다 하나씩 있는 손그림
function doodle(cat, attrs = {}) {
  const c = CATEGORIES.find(c => c.id === cat);
  if (!c) return null;
  const svg = svgEl('svg', { viewBox: '0 0 40 40', class: 'doodle', 'aria-hidden': 'true', ...attrs });
  svg.append(svgEl('path', { d: c.doodle, pathLength: 1 }));
  return svg;
}
// 기록 하나가 꽃잎 하나. 가운데 광선이 길고 양 끝이 짧으며, 오래 보낸 시간일수록 높이 솟는다.
// t는 꽃잎 안의 위치(0~1), 결과는 광선 길이(0~1)
const bud = i => (i % 6 === 0 ? .42 : .26); // 아직 채우지 않은 자리의 길이 (30분마다 조금 길게)
function petalLen(t, minutes) {
  const peak = .55 + .45 * Math.min(1, minutes / 120);
  return .26 + (peak - .26) * Math.pow(Math.sin(Math.PI * t), .75);
}
// 기록들을 광선으로 펼친다. 목표까지는 36개, 넘기면 그만큼 광선이 늘어 촘촘해진다.
function sunRays(entries) {
  const total = entries.reduce((s, e) => s + e.minutes, 0);
  const n = Math.min(72, Math.max(GOAL_MIN, total) / RAY_MIN | 0), per = Math.max(GOAL_MIN, total) / n;
  const rays = [];
  let k = 0, from = 0;
  for (let i = 0; i < n; i++) {
    const m = (i + .5) * per;
    while (k < entries.length && m >= from + entries[k].minutes) from += entries[k++].minutes;
    const e = entries[k];
    rays.push({ deg: (i + .5) * 360 / n, petal: e ? k : -1, len: e ? petalLen((m - from) / e.minutes, e.minutes) : bud(i) });
  }
  return rays;
}
function makeSun(entries, size, r1, r2) {
  const svg = svgEl('svg', { viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' });
  for (const r of sunRays(entries)) {
    svg.append(ray(size / 2, size / 2, r1, r1 + (r2 - r1) * r.len, r.deg, r.petal < 0 ? 'ghost' : 'lit'));
  }
  return svg;
}

// 큰 햇살: 광선이 자라고, 손가락을 대면 그 꽃잎이 일어나며 무슨 시간이었는지 보여 준다
const SUN = { size: 296, r1: 62, r2: 143 };
const sunBox = $('sun'), sunSvg = svgEl('svg', { viewBox: `0 0 ${SUN.size} ${SUN.size}`, 'aria-hidden': 'true' });
sunBox.prepend(sunSvg);
const still = matchMedia('(prefers-reduced-motion: reduce)');
let weekEntries = [], sunLines = [], sunTips = [], sunPick = null, sunDeg = 0, sunFrame = 0, sunLast = 0, pickTimer = 0;
function drawSun() {
  const rays = sunRays(weekEntries), first = !sunLines.length, now = performance.now();
  while (sunLines.length > rays.length) sunLines.pop().el.remove();
  rays.forEach((r, i) => {
    let l = sunLines[i];
    if (!l) {
      l = sunLines[i] = { el: svgEl('line', {}), deg: r.deg, len: 0, op: 1, wait: first ? now + i * 18 : 0 };
      sunSvg.append(l.el);
    }
    // 새로 켜진 광선은 차례로 자란다
    if (!first && r.petal >= 0 && l.to?.petal < 0) l.wait = now + 25 * rays.slice(0, i).filter(x => x.petal === r.petal).length;
    l.to = r;
    l.el.setAttribute('class', r.petal < 0 ? 'ghost' : 'lit');
  });
  // 꽃잎 끝에 분류 그림을 단다. 이미 있던 그림은 그대로 두어 새 그림만 그려진다
  const old = new Map(sunTips.map(t => [t.key, t]));
  sunTips = weekEntries.flatMap((e, k) => {
    const cat = splitTag(e.tagId).cat, own = rays.flatMap((r, i) => (r.petal === k ? [i] : []));
    if (own.length < 4) return []; // 짧은 꽃잎은 그림이 겹친다
    const key = `${e.id} ${cat}`, el = old.get(key)?.el || doodle(cat, { width: 27, height: 27 });
    if (!el) return [];
    old.delete(key);
    if (!el.parentNode) { el.style.animationDelay = first ? `${own[0] * 18 + 250}ms` : '.3s'; sunSvg.append(el); }
    return [{ key, el, a: own[(own.length - 1) >> 1], b: own[own.length >> 1] }];
  });
  old.forEach(t => t.el.remove());
  wakeSun();
}
function wakeSun() { if (!sunFrame) { sunLast = performance.now(); sunFrame = requestAnimationFrame(stepSun); } }
function stepSun(now) {
  const ease = still.matches ? 1 : 1 - Math.exp(-(now - sunLast) / 95), c = SUN.size / 2;
  sunLast = now;
  let moving = false;
  for (const l of sunLines) {
    if (now < l.wait && !still.matches) { moving = true; continue; }
    let len = l.to.len, op = 1;
    if (sunPick !== null) {
      const on = l.to.petal === sunPick;
      op = on ? 1 : .28;
      // 손가락 가까운 광선일수록 더 길어진다
      const gap = Math.abs((l.to.deg - sunDeg + 540) % 360 - 180);
      len = (on ? len * 1.05 : len * .9) + .1 * Math.exp(-gap * gap / 260);
    }
    for (const [key, to] of [['deg', l.to.deg], ['len', len], ['op', op]]) {
      l[key] += (to - l[key]) * ease;
      if (Math.abs(to - l[key]) > .002) moving = true; else l[key] = to;
    }
    const a = l.deg * Math.PI / 180, x = Math.sin(a), y = -Math.cos(a), r = SUN.r1 + (SUN.r2 - SUN.r1) * l.len;
    l.el.setAttribute('x1', (c + SUN.r1 * x).toFixed(2)); l.el.setAttribute('y1', (c + SUN.r1 * y).toFixed(2));
    l.el.setAttribute('x2', (c + r * x).toFixed(2)); l.el.setAttribute('y2', (c + r * y).toFixed(2));
    l.el.style.opacity = l.op;
  }
  // 그림은 가운데 광선 끝에 얹혀 함께 움직인다
  for (const t of sunTips) {
    const p = sunLines[t.a], q = sunLines[t.b], a = (p.deg + q.deg) / 2 * Math.PI / 180;
    const r = SUN.r1 + (SUN.r2 - SUN.r1) * Math.max(p.len, q.len) + 17;
    t.el.setAttribute('x', (c + r * Math.sin(a) - 13.5).toFixed(2));
    t.el.setAttribute('y', (c - r * Math.cos(a) - 13.5).toFixed(2));
    t.el.style.opacity = p.op;
  }
  sunFrame = moving ? requestAnimationFrame(stepSun) : 0;
}
// 가운데 글자: 평소에는 이번 주 합계, 고르고 있을 때는 그 기록
function drawSunText() {
  const done = weekEntries.reduce((s, e) => s + e.minutes, 0), e = weekEntries[sunPick];
  let big = fmtMin(done), small = `/ ${fmtMin(GOAL_MIN)}`;
  if (e) {
    const { cat, act } = splitTag(e.tagId);
    big = fmtMin(e.minutes);
    small = `${DOW[parseYmd(e.date).getDay()]}요일 ${act || (cat && categoryName(cat)) || ''}`;
  } else if (sunPick === -1) { big = fmtMin(GOAL_MIN - done); small = '남았어요'; }
  $('done-text').textContent = big;
  $('goal-text').textContent = small;
}
function pickPetal(petal, deg = sunDeg) {
  clearTimeout(pickTimer);
  sunDeg = deg;
  if (petal !== sunPick) { sunPick = petal; drawSunText(); }
  wakeSun();
}
function pointSun(ev) {
  const box = sunSvg.getBoundingClientRect(), x = ev.clientX - box.left - box.width / 2, y = ev.clientY - box.top - box.height / 2;
  const deg = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, far = Math.hypot(x, y) / box.width * SUN.size;
  if (far < SUN.r1 * .6 || far > SUN.r2 + 24) return null;
  return { deg, petal: sunLines[Math.min(sunLines.length - 1, Math.floor(deg / 360 * sunLines.length))].to.petal };
}
// 세로로 밀면 화면이 스크롤되고(touch-action), 누르거나 옆으로 훑으면 꽃잎을 고른다
let touch = null;
const letGo = () => { pickTimer = setTimeout(() => pickPetal(null), 2500); };
sunBox.onpointerdown = ev => { touch = { x: ev.clientX, y: ev.clientY, moved: false, was: sunPick }; };
sunBox.onpointermove = ev => {
  if (ev.pointerType !== 'mouse') {
    if (!touch || !touch.moved && Math.hypot(ev.clientX - touch.x, ev.clientY - touch.y) < 6) return;
    touch.moved = true;
  }
  const at = pointSun(ev);
  if (at) pickPetal(at.petal, at.deg); else if (ev.pointerType === 'mouse') pickPetal(null);
};
sunBox.onpointerup = ev => {
  if (ev.pointerType === 'mouse' || !touch) return;
  const at = pointSun(ev);
  if (!touch.moved) pickPetal(at && at.petal !== touch.was ? at.petal : null, at ? at.deg : sunDeg);
  touch = null;
  if (sunPick !== null) letGo();
};
sunBox.onpointercancel = () => { touch = null; pickPetal(null); };
sunBox.onpointerleave = ev => { if (ev.pointerType === 'mouse') pickPetal(null); };

// ---------- 렌더 ----------
// 목표를 채운 주에는 바탕이 햇빛 색으로 바뀐다 (상태 표시줄 색도 함께)
function setSunny(on) {
  const root = document.documentElement;
  root.classList.toggle('sunny', on);
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    if (matchMedia(m.media).matches) m.content = bg;
  });
}
// 여러 항목을 구분점 없이 여백으로 나눠 놓는다
function spaced(parts) {
  return parts.filter(Boolean).flatMap(text => {
    const s = document.createElement('span');
    s.className = 'part';
    s.textContent = text;
    return [s, ' '];
  });
}
// '12/24(목)  30분  독서  Mind'와 그 아래 한마디
function entryLabel(e) {
  const d = parseYmd(e.date), { cat, act } = splitTag(e.tagId);
  const label = document.createElement('span');
  label.append(...spaced([`${fmtShort(d)}(${DOW[d.getDay()]})`, fmtMin(e.minutes), act, cat && categoryName(cat)]));
  if (e.note) {
    const note = document.createElement('q');
    note.textContent = e.note;
    label.append(note);
  }
  return label;
}
function render() {
  const now = new Date();
  const { start, from, to } = thisWeek();
  $('week-label').textContent = `이번 주 ${fmtShort(start)}(월) – ${fmtShort(addDays(start, 6))}(일)`;

  const done = weekMinutes(start);
  const pct = Math.min(100, Math.round((done / GOAL_MIN) * 100));
  weekEntries = weekOf(start);
  pickPetal(null);
  drawSun();
  drawSunText();
  $('sun').setAttribute('aria-valuenow', pct);
  $('sun').setAttribute('aria-valuetext', `${fmtMin(GOAL_MIN)} 중 ${fmtMin(done)}`);
  setSunny(done >= GOAL_MIN);

  if (done >= GOAL_MIN) {
    $('pace').textContent = '이번 주 목표 달성! 잘했어요.';
  } else {
    const remaining = GOAL_MIN - done;
    const daysLeft = 7 - ((now.getDay() + 6) % 7); // 오늘 포함
    const perDay = Math.ceil(remaining / daysLeft / 5) * 5;
    $('pace').textContent = daysLeft === 1
      ? `${fmtMin(remaining)} 남음, 오늘이 이번 주 마지막 날이에요`
      : `${fmtMin(remaining)} 남음, ${daysLeft}일 동안 하루 ${fmtMin(perDay)}씩`;
  }

  // 이번 주 기록
  const week = data.entries.filter(e => inRange(e, from, to))
    .sort((a, b) => b.date.localeCompare(a.date));
  const list = $('entries');
  list.innerHTML = '';
  for (const e of week) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'entry';
    const label = entryLabel(e);
    const hint = document.createElement('span');
    hint.className = 'voice';
    hint.textContent = '수정';
    btn.append(label, hint);
    btn.onclick = () => openEditor(e);
    li.append(btn);
    list.append(li);
  }
  list.hidden = week.length === 0;
  $('entries-empty').hidden = week.length > 0;

  renderStats();

  // 지난 8주 (잠금, 보기 전용)
  const hist = $('history');
  hist.innerHTML = '';
  let streak = 0, counting = true;
  for (let i = 1; i <= 8; i++) {
    const ws = addDays(start, -7 * i);
    const m = weekMinutes(ws);
    const ok = m >= GOAL_MIN;
    if (counting) { if (ok) streak++; else counting = false; }
    const we = addDays(ws, 6);
    const li = document.createElement('li');
    const sun = makeSun(weekOf(ws), 80, 13, 38);
    const range = document.createElement('span');
    range.textContent = `${fmtShort(ws)}–${we.getMonth() === ws.getMonth() ? we.getDate() : fmtShort(we)}`;
    const total = document.createElement('span');
    total.textContent = ok ? `✓ ${fmtMin(m)}` : fmtMin(m);
    li.append(sun, range, total);
    hist.append(li);
  }
  $('streak').textContent = streak ? `연속 ${streak}주 달성 중` : '지난주까지 연속 달성 기록이 없어요.';
}

// ---------- 어디에 썼나 (분류·활동으로 걸러 보기) ----------
// filter의 값이 null이면 거르지 않음, ''이면 고르지 않은 기록만
const NOTES_STEP = 5;
const filter = { period: 'week', cat: null, act: null };
let notesShown = NOTES_STEP;
function periodEntries() {
  if (filter.period === 'all') return data.entries;
  const { start, to } = thisWeek();
  const from = ymd(filter.period === 'month' ? addDays(start, -21) : start);
  return data.entries.filter(e => inRange(e, from, to));
}
function renderStats() {
  const tagged = periodEntries().map(e => ({ minutes: e.minutes, ...splitTag(e.tagId) }));
  const match = (t, key) => filter[key] === null || t[key] === filter[key];
  const sum = list => list.reduce((s, t) => s + t.minutes, 0);
  const name = { cat: id => (id ? categoryName(id) : '분류 없음'), act: a => a || '활동 없음' };

  document.querySelectorAll('#periods button').forEach(b => {
    b.setAttribute('aria-pressed', b.dataset.period === filter.period);
  });
  const picked = ['act', 'cat'].filter(k => filter[k] !== null);
  $('stats-label').replaceChildren(...spaced(picked.length ? picked.map(k => name[k](filter[k])) : ['모든 시간']));
  $('stats-total').textContent = fmtMin(sum(tagged.filter(t => match(t, 'cat') && match(t, 'act'))));
  $('stats-reset').hidden = !picked.length;

  // 한쪽을 고르면 다른 쪽 막대는 그 안에서 나뉜 시간을 보여 준다
  const draw = (key, other, keys) => {
    const rows = tagged.filter(t => match(t, other));
    const mins = new Map(keys.map(k => [k, 0]));
    for (const t of rows) mins.set(t[key], (mins.get(t[key]) || 0) + t.minutes);
    if (filter[key] !== null && !mins.has(filter[key])) mins.set(filter[key], 0);
    let list = [...mins];
    if (key === 'act') list.sort((a, b) => !a[0] - !b[0] || b[1] - a[1]);
    else list = list.filter(([k, m]) => k || m || filter.cat === '').sort((a, b) => !a[0] - !b[0]);
    const max = Math.max(1, ...mins.values());
    const box = $(`stats-${key}`);
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    box.replaceChildren(...list.map(([k, m]) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'stat';
      row.dataset.key = k;
      row.setAttribute('aria-pressed', filter[key] === k);
      const label = document.createElement('span');
      label.append(...[key === 'cat' && doodle(k), name[key](k)].filter(Boolean));
      const bar = document.createElement('i');
      bar.style.setProperty('--w', m / max);
      const value = document.createElement('span');
      value.textContent = fmtMin(m);
      row.append(label, bar, value);
      row.onclick = () => { filter[key] = filter[key] === k ? null : k; notesShown = NOTES_STEP; renderStats(); };
      return row;
    }));
    if (focused !== null) [...box.children].find(r => r.dataset.key === focused)?.focus();
    box.parentElement.hidden = !list.length;
  };
  draw('cat', 'act', CATEGORIES.map(c => c.id));
  draw('act', 'cat', []);

  // 고른 조건에 맞는 한마디 (최근 것부터)
  const notes = periodEntries().filter(e => {
    const t = splitTag(e.tagId);
    return e.note && match(t, 'cat') && match(t, 'act');
  }).sort((a, b) => b.date.localeCompare(a.date));
  $('notes').replaceChildren(...notes.slice(0, notesShown).map(e => {
    const li = document.createElement('li');
    li.append(entryLabel(e));
    return li;
  }));
  $('notes-box').hidden = !notes.length;
  $('notes-more').hidden = notes.length <= notesShown;
}
document.querySelectorAll('#periods button').forEach(b => {
  b.onclick = () => { filter.period = b.dataset.period; notesShown = NOTES_STEP; renderStats(); };
});
$('stats-reset').onclick = () => { filter.cat = filter.act = null; notesShown = NOTES_STEP; renderStats(); };
$('notes-more').onclick = () => { notesShown += 20; renderStats(); };

// ---------- 빠른 입력 ----------
// 버튼 그림은 이 버튼으로 피어날 꽃잎
function makeSunrise(minutes) {
  const n = minutes / RAY_MIN, step = 360 * RAY_MIN / GOAL_MIN;
  const rays = Array.from({ length: n }, (_, i) => ({ deg: (i - (n - 1) / 2) * step, r: 15 + 33 * petalLen((i + .5) / n, minutes) }));
  // 그림이 카드 가운데 오도록 광선이 닿는 높이만 잡는다
  const ys = rays.flatMap(({ deg, r }) => [15, r].map(d => -Math.cos(deg * Math.PI / 180) * d));
  const top = Math.min(...ys), svg = svgEl('svg', { viewBox: `-44 ${top.toFixed(1)} 88 ${(Math.max(...ys) - top).toFixed(1)}`, 'aria-hidden': 'true' });
  for (const { deg, r } of rays) svg.append(ray(0, 0, 15, r, deg, 'lit'));
  return svg;
}
document.querySelectorAll('.quick-btn').forEach(btn => {
  btn.append(makeSunrise(Number(btn.dataset.min)));
  btn.onclick = () => {
    const minutes = Number(btn.dataset.min);
    // 먼저 기록하고, 무엇을 했는지는 이어서 묻는다 (건너뛰어도 기록은 남는다)
    openEditor(addEntry(ymd(new Date()), minutes), true);
  };
});

// ---------- 분류·활동 고르기 ----------
const pick = { cat: '', act: '', catTouched: false, typing: false, editing: false };
function chip(text, pressed, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.textContent = text;
  if (pressed !== null) b.setAttribute('aria-pressed', pressed);
  b.onclick = onclick;
  return b;
}
function renderPicker() {
  // 목록에서 뺀 활동이라도 이 기록에 붙어 있으면 보여 준다
  const names = activities().includes(pick.act) || !pick.act || pick.editing ? activities() : [...activities(), pick.act];
  const chips = names.map(a => {
    if (!pick.editing) {
      return chip(a, !pick.typing && pick.act === a, () => {
        pick.act = pick.act === a && !pick.typing ? '' : a;
        pick.typing = false;
        if (!pick.catTouched) pick.cat = pick.act ? lastCategoryOf(pick.act) : '';
        renderPicker();
      });
    }
    const b = chip(`${a} ×`, null, () => { setActivities(activities().filter(x => x !== a)); renderPicker(); });
    b.setAttribute('aria-label', `${a} 버튼 빼기`);
    return b;
  });
  if (!pick.editing) {
    chips.push(chip('+ 직접 입력', pick.typing, () => {
      pick.typing = !pick.typing;
      renderPicker();
      if (pick.typing) $('act-input').focus();
    }));
  }
  $('act-chips').replaceChildren(...chips);
  $('act-new').hidden = !pick.typing && !pick.editing;
  $('act-add').hidden = !pick.editing;
  $('act-hint').hidden = !pick.editing;
  $('act-edit').textContent = pick.editing ? '편집 끝내기' : '활동 편집';
  $('cat-chips').replaceChildren(...CATEGORIES.map(c => {
    const b = chip(c.name, pick.cat === c.id, () => {
      pick.cat = pick.cat === c.id ? '' : c.id;
      pick.catTouched = true;
      renderPicker();
    });
    const hint = document.createElement('small');
    hint.textContent = c.hint;
    b.prepend(doodle(c.id));
    b.append(hint);
    return b;
  }));
}
function addTyped() {
  const name = cleanName($('act-input').value);
  $('act-input').value = '';
  addActivity(name);
  return name;
}
$('act-add').onclick = () => { addTyped(); renderPicker(); $('act-input').focus(); };
$('act-input').onkeydown = ev => {
  // 편집 중 Enter는 저장이 아니라 추가 (한글 조합 중 Enter는 무시)
  if (ev.key === 'Enter' && pick.editing) { ev.preventDefault(); if (!ev.isComposing) $('act-add').click(); }
};
$('act-edit').onclick = () => {
  if (pick.editing) addTyped();
  pick.editing = !pick.editing;
  pick.typing = false;
  $('act-input').value = '';
  renderPicker();
};

// ---------- 눈금자 (좌우로 밀어 시간 고르기) ----------
// 눈금 하나가 5분. 가운데 선에 온 눈금이 고른 시간이고, 지나온 눈금은 햇살처럼 켜진다.
const TICK_PX = 12, TICK_MAX = 24 * 60 / RAY_MIN;
const ruler = $('ruler'), ticks = [];
let pickedMin = 0, tickAt = 0;
for (let i = 0; i <= TICK_MAX; i++) {
  const t = document.createElement('i');
  const min = i * RAY_MIN;
  if (min % 60 === 0) { t.className = 'hour'; t.dataset.h = min / 60; } else if (min % 30 === 0) t.className = 'half';
  ticks.push(t);
}
ruler.append(document.createElement('b'), ...ticks, document.createElement('b'));
function showMinutes(min, at) {
  pickedMin = min;
  for (let i = Math.min(at, tickAt); i <= Math.max(at, tickAt); i++) ticks[i].classList.toggle('on', i <= at);
  tickAt = at;
  $('ed-time').textContent = fmtMin(min);
  ruler.setAttribute('aria-valuenow', min);
  ruler.setAttribute('aria-valuetext', fmtMin(min));
}
function setMinutes(min) {
  min = Math.max(0, Math.min(24 * 60, min));
  showMinutes(min, Math.round(min / RAY_MIN));
  ruler.scrollLeft = tickAt * TICK_PX;
}
ruler.onscroll = () => {
  if (!ruler.clientWidth) return; // 숨겨질 때 나는 스크롤은 무시
  const at = Math.max(0, Math.min(TICK_MAX, Math.round(ruler.scrollLeft / TICK_PX)));
  // 눈금이 그대로면 5분 단위가 아닌 기존 기록(예: 33분)도 그대로 둔다
  if (at !== tickAt) showMinutes(at * RAY_MIN, at);
};
ruler.onkeydown = ev => {
  const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[ev.key];
  if (step || ev.key === 'Home') { ev.preventDefault(); setMinutes(step ? tickAt * RAY_MIN + step : 0); }
};
// 마우스는 끌거나 눈금을 눌러서 고른다 (터치는 기본 스크롤)
let drag = null;
ruler.onpointerdown = ev => {
  if (ev.pointerType !== 'mouse') return;
  drag = { x: ev.clientX, left: ruler.scrollLeft, moved: false };
  ruler.setPointerCapture(ev.pointerId);
};
ruler.onpointermove = ev => {
  if (!drag) return;
  if (Math.abs(ev.clientX - drag.x) > 3) { drag.moved = true; ruler.classList.add('dragging'); }
  if (drag.moved) ruler.scrollLeft = drag.left - (ev.clientX - drag.x);
};
ruler.onpointerup = ruler.onpointercancel = () => {
  if (!drag) return;
  ruler.classList.remove('dragging');
  if (drag.moved) { ruler.scrollLeft = tickAt * TICK_PX; setTimeout(() => { drag = null; }); } else drag = null;
};
ruler.onclick = ev => {
  if (drag) return;
  const box = ruler.getBoundingClientRect();
  const at = tickAt + Math.round((ev.clientX - box.left - box.width / 2) / TICK_PX);
  ruler.scrollTo({ left: at * TICK_PX, behavior: 'smooth' });
};

// ---------- 기록 다이얼로그 (빠른 입력 직후 / 직접 입력 / 수정) ----------
let editingId = null, quick = false, pickedDate = '';
// 이번 주 월–일 중에서 고른다 (오늘 이후는 못 고름)
function renderDays() {
  const { start } = thisWeek();
  $('ed-days').replaceChildren(...DOW.map((_, i) => {
    const d = addDays(start, i), date = ymd(d), dow = DOW[d.getDay()];
    const b = chip(dow, pickedDate === date, () => { pickedDate = date; renderDays(); $('ed-days').children[i].focus(); });
    b.setAttribute('aria-label', `${d.getMonth() + 1}월 ${d.getDate()}일 ${dow}요일`);
    b.disabled = !isEditableDate(date);
    const num = document.createElement('small');
    num.textContent = d.getDate();
    b.append(num);
    return b;
  }));
}
function openEditor(entry, justAdded = false) {
  editingId = entry ? entry.id : null;
  quick = justAdded;
  const min = entry ? entry.minutes : 30;
  $('editor-title').textContent = quick ? `${fmtMin(min)} 기록했어요` : entry ? '기록 수정' : '직접 입력';
  $('ed-when').hidden = quick;
  pickedDate = entry ? entry.date : ymd(new Date());
  renderDays();
  $('ed-delete').hidden = !entry;
  $('ed-delete').textContent = quick ? '기록 취소' : '삭제';
  $('ed-cancel').textContent = quick ? '건너뛰기' : '취소';
  $('ed-error').hidden = true;
  const { cat, act } = splitTag(entry && entry.tagId);
  Object.assign(pick, { cat, act, catTouched: !!cat, typing: false, editing: false });
  $('act-input').value = '';
  $('ed-note').value = entry && entry.note || '';
  renderPicker();
  $('editor').showModal();
  setMinutes(min); // 눈금자 위치는 창이 열린 뒤에 맞춘다
  $('editor').scrollTop = 0;
  $('editor-title').focus(); // 입력 칸에 포커스가 가서 키보드가 저절로 뜨지 않도록
}
function showError(msg) { $('ed-error').textContent = msg; $('ed-error').hidden = false; }

$('custom-btn').onclick = () => openEditor(null);
$('ed-cancel').onclick = () => $('editor').close();
$('editor-form').onsubmit = ev => {
  ev.preventDefault();
  const date = pickedDate;
  const minutes = pickedMin;
  if (!isEditableDate(date)) return showError('이번 주의 오늘까지 날짜만 고를 수 있어요.');
  if (minutes < 1) return showError('시간을 골라 주세요.');
  // 새로 입력한 활동은 다음부터 버튼으로 나온다
  const typed = pick.typing || pick.editing ? addTyped() : '';
  const tagId = joinTag(pick.cat, pick.typing ? typed : pick.act);
  const note = $('ed-note').value.trim();
  if (editingId) {
    updateEntry(editingId, date, minutes, tagId, note);
    toast(quick ? `${fmtMin(minutes)} 기록했어요` : '기록을 수정했어요');
  } else {
    const e = addEntry(date, minutes, tagId, note);
    toast(`${fmtMin(minutes)} 기록했어요`, () => removeEntry(e.id));
  }
  $('editor').close();
};
$('ed-delete').onclick = () => {
  const e = removeEntry(editingId);
  $('editor').close();
  if (e) toast(quick ? '기록을 취소했어요' : '기록을 삭제했어요', () => { data.entries.push(e); changed(e.id); });
};

render();
// 자정·주가 바뀌는 것을 반영
setInterval(render, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

// ---------- 오프라인 (서비스 워커) ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 오프라인 미지원 환경 */ });
  });
}
// 기록이 이 기기에만 있으므로, 브라우저가 저장 공간을 정리할 때 지우지 않도록 요청
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
}
