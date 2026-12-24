'use strict';
// 기기 간 동기화 (Supabase). app.js 다음에 불러온다.
// 기록은 늘 이 기기에 먼저 저장되고, 바뀐 기록의 id를 data.pending에 모아 두었다가 연결될 때 올린다.
// 올린 뒤에는 서버의 전체 기록을 받아 이 기기의 기록을 맞춘다. 같은 기록을 두 곳에서 고치면 나중에 올린 쪽이 남는다.
const SESSION_KEY = 'my3hrs.session';
const syncEnabled = Boolean(SUPABASE_URL && SUPABASE_KEY);

class AuthError extends Error {}

function saveSession(s) {
  const session = {
    access: s.access_token, refresh: s.refresh_token,
    expiresAt: Date.now() + s.expires_in * 1000,
    userId: s.user.id, email: s.user.email,
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

async function request(path, { token, method = 'GET', body, headers } = {}) {
  const res = await fetch(SUPABASE_URL.replace(/\/+$/, '') + path, {
    method, cache: 'no-store',
    headers: {
      apikey: SUPABASE_KEY,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res;
}
async function requestToken(grant, body) {
  try {
    return saveSession(await (await request(`/auth/v1/token?grant_type=${grant}`, { method: 'POST', body })).json());
  } catch (err) {
    if ([400, 401, 403].includes(err.status)) throw new AuthError();
    throw err;
  }
}
async function freshSession() {
  const s = readJSON(SESSION_KEY);
  if (!s) throw new AuthError();
  if (s.expiresAt - Date.now() > 60000) return s;
  try {
    return await requestToken('refresh_token', { refresh_token: s.refresh });
  } catch (err) {
    // 다른 탭이 먼저 갱신했으면 그 로그인을 쓴다
    const latest = readJSON(SESSION_KEY);
    if (err instanceof AuthError && latest && latest.refresh !== s.refresh) return latest;
    throw err;
  }
}

// ---------- 올리고 받기 ----------
const TABLE = '/rest/v1/entries';
// 서버의 tag_id 한 칸에 첫 줄은 '분류:활동', 다음 줄부터 한마디를 담는다 (표를 고치지 않아도 되도록)
const packTag = e => (e.note ? `${e.tagId || ''}\n${e.note}` : e.tagId);
function unpackTag(tag) {
  const i = tag ? tag.indexOf('\n') : -1;
  return i < 0 ? { tagId: tag, note: '' } : { tagId: tag.slice(0, i) || null, note: tag.slice(i + 1) };
}
async function push(token) {
  const sent = { ...data.pending };
  const live = new Map(data.entries.map(e => [e.id, e]));
  const ids = Object.keys(sent);
  const upserts = ids.filter(id => live.has(id)).map(id => {
    const e = live.get(id);
    return { id, date: e.date, minutes: e.minutes, tag_id: packTag(e) };
  });
  const deletes = ids.filter(id => !live.has(id));
  if (upserts.length) {
    await request(`${TABLE}?on_conflict=user_id,id`, {
      token, method: 'POST', body: upserts, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  }
  for (let i = 0; i < deletes.length; i += 50) {
    const list = deletes.slice(i, i + 50).map(id => `"${id}"`).join(',');
    await request(`${TABLE}?id=in.(${encodeURIComponent(list)})`, { token, method: 'DELETE' });
  }
  // 올리는 사이 또 바뀐 기록은 다음 차례로 남긴다
  for (const id of ids) if (data.pending[id] === sent[id]) delete data.pending[id];
  persist();
}
async function pull(token) {
  const rows = [];
  for (;;) {
    const page = await (await request(
      `${TABLE}?select=id,date,minutes,tag_id&order=id&limit=1000&offset=${rows.length}`, { token })).json();
    rows.push(...page);
    if (!page.length) return rows;
  }
}

// 활동 버튼 목록은 계정 정보(user_metadata)에 둔다. 목록 전체를 나중에 올린 쪽이 남는다.
async function syncActivities(token, firstLogin) {
  const user = await (await request('/auth/v1/user', { token })).json();
  const remote = user.user_metadata && user.user_metadata.activities;
  if (Array.isArray(remote)) {
    if (!data.activitiesPending) { data.activities = remote; return; }
    // 이 계정으로 처음 로그인: 이 기기에서 만든 활동을 서버 목록에 보탠다
    if (firstLogin) data.activities = [...new Set([...remote, ...data.activities])];
  }
  const sent = data.activitiesPending;
  if (!sent) return;
  await request('/auth/v1/user', { token, method: 'PUT', body: { data: { activities: data.activities } } });
  if (data.activitiesPending === sent) delete data.activitiesPending;
}

let syncing = null, again = false, syncTimer = null, state = 'idle';
async function syncOnce() {
  const s = await freshSession();
  const firstLogin = data.syncUser !== s.userId;
  if (firstLogin) {
    // 이 계정으로 처음 로그인: 이 기기에 있던 기록을 모두 올린다
    for (const e of data.entries) markPending(e.id);
    if (data.activities) data.activitiesPending = newId();
    data.syncUser = s.userId;
    persist();
  }
  await push(s.access);
  const rows = await pull(s.access);
  // 받는 사이 로그아웃했거나 다른 계정으로 바뀌었으면 버린다
  if (readJSON(SESSION_KEY)?.userId !== s.userId) return;
  const pending = data.pending;
  data.entries = rows.filter(r => !pending[r.id])
    .map(r => ({ id: r.id, date: r.date, minutes: r.minutes, ...unpackTag(r.tag_id) }))
    .concat(data.entries.filter(e => pending[e.id]));
  persist(); render();
  await syncActivities(s.access, firstLogin);
  data.syncedAt = Date.now();
  persist();
}
function sync() {
  if (!syncEnabled || !readJSON(SESSION_KEY)) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  state = 'busy'; renderSync();
  syncing = syncOnce().then(() => { state = 'idle'; }, err => {
    if (err instanceof AuthError) localStorage.removeItem(SESSION_KEY);
    state = err instanceof AuthError ? 'expired' : 'failed';
  }).then(() => {
    syncing = null; renderSync();
    if (again) { again = false; if (state === 'idle') return sync(); }
  });
  return syncing;
}
onLocalChange = () => {
  renderSync();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 800);
};

// ---------- 화면 ----------
function renderSync() {
  const s = readJSON(SESSION_KEY);
  const waiting = Object.keys(data.pending).length;
  $('sync-btn').textContent = s ? '로그아웃' : '로그인';
  let text;
  if (!s) {
    text = state === 'expired' ? '로그인이 풀렸어요. 다시 로그인해 주세요.'
      : '로그인하면 다른 기기에서도 같은 기록을 볼 수 있어요.';
  } else if (state === 'failed') {
    text = waiting ? `아직 올리지 못한 변경 ${waiting}개가 있어요. 연결되면 다시 올릴게요.`
      : '클라우드에 연결하지 못했어요. 나중에 다시 시도할게요.';
  } else if (state === 'busy' || waiting || !data.syncedAt) {
    text = '맞추는 중…';
  } else {
    const t = new Date(data.syncedAt);
    text = `클라우드에 저장됨 · ${fmtShort(t)} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  }
  if ($('sync-text').textContent !== text) $('sync-text').textContent = text;
}

if (syncEnabled) {
  $('sync').hidden = false;
  $('sync-btn').onclick = () => {
    if (readJSON(SESSION_KEY)) {
      // 이 기기의 기록은 남겨 둔다
      localStorage.removeItem(SESSION_KEY);
      state = 'idle';
      renderSync();
      toast('로그아웃했어요. 기록은 이 기기에 남아 있어요.');
      return;
    }
    $('login-error').hidden = true;
    $('login').showModal();
  };
  $('login-cancel').onclick = () => $('login').close();
  $('login-form').onsubmit = async ev => {
    ev.preventDefault();
    if (!$('login-email').value.trim() || !$('login-password').value) {
      $('login-error').textContent = '이메일과 비밀번호를 입력해 주세요.';
      $('login-error').hidden = false;
      return;
    }
    const btn = $('login-submit');
    btn.disabled = true;
    $('login-error').hidden = true;
    try {
      await requestToken('password', { email: $('login-email').value.trim(), password: $('login-password').value });
      $('login-password').value = '';
      $('login').close();
      sync();
    } catch (err) {
      $('login-error').textContent = err instanceof AuthError
        ? '이메일이나 비밀번호가 맞지 않아요.' : '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
      $('login-error').hidden = false;
    } finally {
      btn.disabled = false;
    }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  window.addEventListener('focus', sync);
  window.addEventListener('online', sync);
  setInterval(() => { if (!document.hidden) sync(); }, 5 * 60000);
  renderSync();
  sync();
}
