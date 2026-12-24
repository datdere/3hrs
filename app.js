'use strict';

const GOAL_MIN = 180; // 4단계에서 설정으로 바뀜
const STORE_KEY = 'my3hrs.v1';
const LEGACY_ENTRIES = 'my3hr.entries';
const LEGACY_TIMER = 'my3hr.timerStart';

// ---------- 저장 ----------
// data = { version: 1, entries: [{ id, date: 'YYYY-MM-DD', minutes, tagId }],
//          pending: { 아직 클라우드에 안 올린 기록 id: 변경 번호 }, syncUser, syncedAt }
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
function weekMinutes(start) {
  const from = ymd(start), to = ymd(addDays(start, 6));
  return data.entries.filter(e => inRange(e, from, to)).reduce((s, e) => s + e.minutes, 0);
}
// 이번 주(오늘까지)만 추가·수정 가능, 지난 주는 잠금
function isEditableDate(date) {
  const { from } = thisWeek();
  return date >= from && date <= ymd(new Date());
}

// ---------- 기록 조작 ----------
function addEntry(date, minutes) {
  const e = { id: newId(), date, minutes, tagId: null };
  data.entries.push(e);
  changed(e.id);
  return e;
}
function updateEntry(id, date, minutes) {
  const e = data.entries.find(x => x.id === id);
  if (!e || !isEditableDate(e.date)) return;
  e.date = date; e.minutes = minutes;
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
// 흐린 전체 햇살 위에, 채운 만큼 안쪽부터 켜지는 광선을 겹친다
function makeSun(size, r1, r2) {
  const count = GOAL_MIN / RAY_MIN, c = size / 2;
  const svg = svgEl('svg', { viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' });
  const lit = [];
  for (let i = 0; i < count; i++) {
    const deg = i * 360 / count;
    lit.push(ray(c, c, r1, r2, deg, 'lit'));
    lit[i].style.strokeDasharray = `${r2 - r1} ${2 * r2}`;
    svg.append(ray(c, c, r1, r2, deg, 'ghost'), lit[i]);
  }
  return { svg, lit, length: r2 - r1, minutes: 0 };
}
function setSun(sun, minutes) {
  // 바뀌는 광선만 차례로 켜지고(꺼지고) 나머지는 가만히 있는다
  const last = sun.lit.length - 1;
  const at = m => Math.min(last, Math.floor(m / RAY_MIN));
  const from = at(sun.minutes);
  sun.lit.forEach((line, i) => {
    const part = Math.max(0, Math.min(1, minutes / RAY_MIN - i));
    line.style.transitionDelay = `${Math.abs(i - from) * 25}ms`;
    line.style.strokeDashoffset = sun.length * (1 - part);
    line.style.visibility = part || i < sun.minutes / RAY_MIN ? 'visible' : 'hidden';
  });
  sun.minutes = minutes;
}
const mainSun = makeSun(320, 68, 158);
$('sun').prepend(mainSun.svg);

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
function render() {
  const now = new Date();
  const { start, from, to } = thisWeek();
  $('week-label').textContent = `이번 주 ${fmtShort(start)}(월) – ${fmtShort(addDays(start, 6))}(일)`;

  const done = weekMinutes(start);
  const pct = Math.min(100, Math.round((done / GOAL_MIN) * 100));
  setSun(mainSun, done);
  $('sun').setAttribute('aria-valuenow', pct);
  $('sun').setAttribute('aria-valuetext', `${fmtMin(GOAL_MIN)} 중 ${fmtMin(done)}`);
  $('done-text').textContent = fmtMin(done);
  $('goal-text').textContent = `/ ${fmtMin(GOAL_MIN)}`;
  setSunny(done >= GOAL_MIN);

  if (done >= GOAL_MIN) {
    $('pace').textContent = '이번 주 목표 달성! 잘했어요.';
  } else {
    const remaining = GOAL_MIN - done;
    const daysLeft = 7 - ((now.getDay() + 6) % 7); // 오늘 포함
    const perDay = Math.ceil(remaining / daysLeft / 5) * 5;
    $('pace').textContent = daysLeft === 1
      ? `${fmtMin(remaining)} 남음 · 오늘이 이번 주 마지막 날이에요`
      : `${fmtMin(remaining)} 남음 · 남은 ${daysLeft}일 동안 하루 ${fmtMin(perDay)}`;
  }

  // 이번 주 기록
  const week = data.entries.filter(e => inRange(e, from, to))
    .sort((a, b) => b.date.localeCompare(a.date));
  const list = $('entries');
  list.innerHTML = '';
  for (const e of week) {
    const d = parseYmd(e.date);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'entry';
    const label = document.createElement('span');
    label.textContent = `${fmtShort(d)}(${DOW[d.getDay()]}) · ${fmtMin(e.minutes)}`;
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
    const sun = makeSun(80, 13, 38);
    setSun(sun, m);
    const range = document.createElement('span');
    range.textContent = `${fmtShort(ws)}–${we.getMonth() === ws.getMonth() ? we.getDate() : fmtShort(we)}`;
    const total = document.createElement('span');
    total.textContent = ok ? `✓ ${fmtMin(m)}` : fmtMin(m);
    li.append(sun.svg, range, total);
    hist.append(li);
  }
  $('streak').textContent = streak ? `연속 ${streak}주 달성 중` : '지난주까지 연속 달성 기록이 없어요.';
}

// ---------- 빠른 입력 ----------
// 버튼 그림은 이 버튼으로 켜지는 광선 수만큼 떠오른 해
function makeSunrise(minutes) {
  const n = minutes / RAY_MIN, step = 360 * RAY_MIN / GOAL_MIN;
  // 그림이 카드 가운데 오도록, 가장 낮은 광선 끝까지만 높이를 잡는다
  const low = -Math.cos((n - 1) / 2 * step * Math.PI / 180);
  const height = 50 + low * (low > 0 ? 48 : 15);
  const svg = svgEl('svg', { viewBox: `0 0 100 ${height.toFixed(1)}`, 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) svg.append(ray(50, 50, 15, 48, (i - (n - 1) / 2) * step, 'lit'));
  return svg;
}
document.querySelectorAll('.quick-btn').forEach(btn => {
  btn.append(makeSunrise(Number(btn.dataset.min)));
  btn.onclick = () => {
    const minutes = Number(btn.dataset.min);
    const e = addEntry(ymd(new Date()), minutes);
    toast(`${fmtMin(minutes)} 기록했어요`, () => removeEntry(e.id));
  };
});

// ---------- 직접 입력 / 수정 다이얼로그 ----------
let editingId = null;
function openEditor(entry) {
  const { from } = thisWeek();
  const today = ymd(new Date());
  editingId = entry ? entry.id : null;
  const locked = entry && !isEditableDate(entry.date);
  $('editor-title').textContent = entry ? '기록 수정' : '직접 입력';
  $('ed-date').min = from;
  $('ed-date').max = today;
  $('ed-date').value = entry ? entry.date : today;
  const min = entry ? entry.minutes : 0;
  $('ed-h').value = Math.floor(min / 60);
  $('ed-m').value = min % 60;
  $('ed-delete').hidden = !entry;
  $('ed-error').hidden = true;
  for (const el of ['ed-date', 'ed-h', 'ed-m']) $(el).disabled = !!locked;
  $('editor').showModal();
  if (!entry) $('ed-h').focus();
}
function showError(msg) { $('ed-error').textContent = msg; $('ed-error').hidden = false; }

$('custom-btn').onclick = () => openEditor(null);
$('ed-cancel').onclick = () => $('editor').close();
$('editor-form').onsubmit = ev => {
  ev.preventDefault();
  const date = $('ed-date').value;
  const minutes = (Number($('ed-h').value) || 0) * 60 + (Number($('ed-m').value) || 0);
  if (!isEditableDate(date)) return showError('이번 주의 오늘까지 날짜만 고를 수 있어요.');
  if (minutes < 1) return showError('시간을 입력해 주세요.');
  if (minutes > 24 * 60) return showError('하루 24시간을 넘을 수 없어요.');
  if (editingId) {
    updateEntry(editingId, date, minutes);
    toast('기록을 수정했어요');
  } else {
    const e = addEntry(date, minutes);
    toast(`${fmtMin(minutes)} 기록했어요`, () => removeEntry(e.id));
  }
  $('editor').close();
};
$('ed-delete').onclick = () => {
  const e = removeEntry(editingId);
  $('editor').close();
  if (e) toast('기록을 삭제했어요', () => { data.entries.push(e); changed(e.id); });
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
