import { firebaseConfig } from './firebase-config.js';

/* ---------- утилиты ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const todayStr = () => ymd(new Date());
const dm = s => { const d = parseYmd(s); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`; };
const longDate = s => parseYmd(s).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
const clean = o => JSON.parse(JSON.stringify(o));
const fmtNum = n => {
  if (n == null || isNaN(n)) return '';
  const r = Math.round(n * 100) / 100;
  return String(r).replace('.', ',');
};
// "1/6", "0,5", "2" → число
function parseAmount(v) {
  v = String(v ?? '').trim().replace(',', '.');
  if (!v) return null;
  const f = v.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (f) return Number(f[1]) / Number(f[2]);
  const n = Number(v);
  return isNaN(n) ? null : n;
}
function randomKey() {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const SLOTS = { morning: 'Утро', evening: 'Вечер', day: 'В течение дня' };
const FOODS = ['RC Gastro сухой', 'Влажный (паучи)', 'Паштет', 'Другое'];
const BREATH_MAX = 30;
const NO_FOOD_HOURS = 20;

/* ---------- назначения по умолчанию (из листка на холодильнике) ---------- */
const DEFAULT_MEDS = [
  { id: 'nefopam', name: 'Нефопам', detail: 'обезболивающее, 30 мг', dose: '1/6 таб', amount: 1 / 6, unit: 'таб',
    slots: ['morning', 'evening'], order: 10, start: '2026-12-06', end: '2026-12-11',
    note: 'Через 1 час — Квамател', waitAfterMin: 60, stock: null },
  { id: 'kvamatel', name: 'Квамател', detail: '20 мг', dose: '1/4 таб', amount: 0.25, unit: 'таб',
    slots: ['morning', 'evening'], order: 20, start: '2026-12-06', end: '2026-12-11',
    note: 'За 20 минут до еды', waitAfterMin: 20, stock: null },
  { id: 'meal', kind: 'meal', name: 'Кормление', detail: 'Royal Canin Gastrointestinal / влажные Gastro', dose: '',
    slots: ['morning', 'evening'], order: 30, start: '2026-12-05', end: '2099-12-31',
    note: 'Нажмите, чтобы записать сколько съел' },
  { id: 'actiflora', name: 'Актифлора', detail: 'пробиотик', dose: '1 пакетик', amount: 1, unit: 'пак',
    slots: ['morning'], order: 35, start: '2026-12-05', end: '2026-12-15',
    note: 'Смешать с едой, 1 раз в день', stock: null },
  { id: 'duspatalin', name: 'Дюспаталин Дуо', detail: '135 мг', dose: '1/3 таб', amount: 1 / 3, unit: 'таб',
    slots: ['morning', 'evening'], order: 40, start: '2026-12-06', end: '2026-12-11',
    note: 'Строго после еды', stock: null },
  { id: 'mouth', name: 'Обработка рта', detail: 'Мирамистин или Регинокс гель', dose: '', amount: null, unit: '',
    slots: ['morning', 'evening'], order: 50, start: '2026-12-06', end: '2026-12-20', note: '' },
  { id: 'uspokoin', name: 'Экспресс Успокоин', detail: 'вместо Габитабса', dose: 'по весу', amount: null, unit: 'таб',
    slots: ['day'], order: 60, start: '2026-12-06', end: '2026-12-11',
    note: '1 раз в день, доза по весу (5,84 кг) — по инструкции', stock: null },
  { id: 'ringer', name: 'Рингер', detail: 'подкожно', dose: '60 мл', amount: 60, unit: 'мл',
    slots: ['evening'], order: 70, start: '2026-12-06', end: '2026-12-11', note: 'Вечером', stock: null },
];

/* ---------- хранилище: Firebase ---------- */
async function firebaseBackend(cfg, hh) {
  const V = '10.14.1';
  const base = `https://www.gstatic.com/firebasejs/${V}`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  await new Promise((resolve, reject) => {
    const off = A.onAuthStateChanged(auth, user => {
      if (user) { off(); resolve(); }
      else A.signInAnonymously(auth).catch(e => { off(); reject(e); });
    });
  });
  let db;
  try {
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch { db = F.getFirestore(app); }
  const root = `households/${hh}`;
  const medsCol = F.collection(db, root, 'meds');
  const evCol = F.collection(db, root, 'events');
  const remCol = F.collection(db, root, 'reminders');
  const list = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  return {
    mode: 'firebase',
    watchMeds: (cb, err) => F.onSnapshot(medsCol, { includeMetadataChanges: true }, s => cb(list(s), s.metadata), err),
    watchEvents: (from, cb, err) => F.onSnapshot(F.query(evCol, F.where('date', '>=', from)), { includeMetadataChanges: true }, s => cb(list(s), s.metadata), err),
    setEvent: (id, data) => F.setDoc(F.doc(evCol, id), clean(data)),
    addEvent: data => F.addDoc(evCol, clean(data)),
    deleteEvent: id => F.deleteDoc(F.doc(evCol, id)),
    saveMed: m => { const { id, ...rest } = m; return F.setDoc(F.doc(medsCol, id), clean(rest)); },
    deleteMed: id => F.deleteDoc(F.doc(medsCol, id)),
    watchReminders: (cb, err) => F.onSnapshot(remCol, { includeMetadataChanges: true }, s => cb(list(s), s.metadata), err),
    saveReminder: r => { const { id, ...rest } = r; return F.setDoc(F.doc(remCol, id), clean(rest)); },
    adjustStock: (id, delta) => F.updateDoc(F.doc(medsCol, id), { stock: F.increment(delta) }),
  };
}

/* ---------- хранилище: локальное (если Firebase ещё не настроен) ---------- */
function localBackend(hh) {
  const K = `gk_local_${hh}`;
  const load = () => { try { return JSON.parse(localStorage.getItem(K)) || { meds: {}, events: {} }; } catch { return { meds: {}, events: {} }; } };
  let st = load();
  const subs = new Set();
  const meta = { hasPendingWrites: false, fromCache: false };
  const emit = () => subs.forEach(f => f());
  const save = () => { localStorage.setItem(K, JSON.stringify(st)); emit(); return Promise.resolve(); };
  addEventListener('storage', e => { if (e.key === K) { st = load(); emit(); } });
  const sub = f => { subs.add(f); f(); return () => subs.delete(f); };
  return {
    mode: 'local',
    watchMeds: cb => sub(() => cb(Object.entries(st.meds).map(([id, v]) => ({ id, ...v })), meta)),
    watchEvents: (from, cb) => sub(() => cb(Object.entries(st.events).map(([id, v]) => ({ id, ...v })).filter(e => e.date >= from), meta)),
    setEvent: (id, d) => { st.events[id] = clean(d); return save(); },
    addEvent: d => { st.events['e' + Date.now() + Math.random().toString(36).slice(2, 6)] = clean(d); return save(); },
    deleteEvent: id => { delete st.events[id]; return save(); },
    saveMed: m => { const { id, ...rest } = m; st.meds[id] = clean(rest); return save(); },
    deleteMed: id => { delete st.meds[id]; return save(); },
    watchReminders: cb => sub(() => cb(Object.entries(st.reminders || {}).map(([id, v]) => ({ id, ...v })), meta)),
    saveReminder: r => { const { id, ...rest } = r; (st.reminders ||= {})[id] = clean(rest); return save(); },
    adjustStock: (id, delta) => { if (st.meds[id] && typeof st.meds[id].stock === 'number') st.meds[id].stock += delta; return save(); },
  };
}

/* ---------- состояние ---------- */
const S = {
  meds: [], events: [], reminders: [], medsLoaded: false, eventsLoaded: false,
  calMonth: todayStr().slice(0, 7),
  date: todayStr(), followToday: true, tab: 'today',
  name: localStorage.getItem('gk_name') || '',
  hh: localStorage.getItem('gk_hh') || '',
  sync: { cls: '', text: 'загрузка…' },
};
let api = null;

const run = p => Promise.resolve(p).catch(e => { console.error(e); toast('Ошибка: ' + (e.code || e.message)); });

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}

/* ---------- модель ---------- */
const medById = id => S.meds.find(m => m.id === id);
const activeOn = (m, d) => m.active !== false && (!m.start || m.start <= d) && (!m.end || d <= m.end);
const sortMeds = a => [...a].sort((x, y) => (x.order ?? 0) - (y.order ?? 0));

function planFor(date) {
  const out = { morning: [], evening: [], day: [] };
  for (const m of sortMeds(S.meds.filter(m => m.kind !== 'meal' && activeOn(m, date))))
    for (const s of m.slots || []) if (out[s]) out[s].push(m);
  return out;
}
const eventsOn = date => S.events.filter(e => e.date === date);
const doseId = (date, medId, slot) => `d_${date}_${medId}_${slot}`;

function doneInfo(m, slot, evs) {
  if (m.kind === 'meal') {
    const f = evs.filter(e => e.type === 'food' && e.slot === slot).sort((a, b) => a.ts - b.ts);
    if (!f.length) return null;
    const grams = f.reduce((s, e) => s + (e.grams || 0), 0);
    return { ts: f[f.length - 1].ts, by: f[f.length - 1].by, grams, refused: f.every(e => e.refused) };
  }
  return evs.find(e => e.type === 'dose' && e.medId === m.id && e.slot === slot) || null;
}

function countDay(date) {
  const plan = planFor(date), evs = eventsOn(date);
  let total = 0, given = 0; const left = [];
  for (const slot of Object.keys(plan)) for (const m of plan[slot]) {
    if (m.kind === 'meal') continue;
    total++;
    if (doneInfo(m, slot, evs)) given++; else left.push({ m, slot });
  }
  const food = evs.filter(e => e.type === 'food');
  const grams = food.reduce((s, e) => s + (e.grams || 0), 0);
  return { total, given, left, grams, food, evs };
}

function lastMeal() {
  const f = S.events.filter(e => e.type === 'food' && !e.refused && (e.grams || 0) > 0);
  return f.length ? f.reduce((a, b) => (a.ts > b.ts ? a : b)) : null;
}

/* ---------- отрисовка ---------- */
function render() {
  if (S.followToday && S.date !== todayStr()) S.date = todayStr();
  const sy = $('#sync'); sy.textContent = S.sync.text; sy.className = S.sync.cls;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  renderDatebar();
  const v = $('#view');
  if (!S.medsLoaded || !S.eventsLoaded) { v.innerHTML = '<div class="loading">Загрузка…</div>'; return; }
  v.innerHTML = { today: viewToday, calendar: viewCalendar, meds: viewMeds, more: viewMore }[S.tab]();
}

function renderDatebar() {
  const b = $('#datebar');
  if (S.tab !== 'today') { b.innerHTML = ''; return; }
  const isToday = S.date === todayStr();
  b.innerHTML = `
    <button data-act="day" data-n="-1" aria-label="Предыдущий день">‹</button>
    <button class="d" data-act="open-cal">📅 ${isToday ? 'Сегодня, ' : ''}${esc(longDate(S.date))}</button>
    ${isToday ? '' : '<button class="today-btn" data-act="gotoday">Сегодня</button>'}
    <button data-act="day" data-n="1" aria-label="Следующий день">›</button>`;
}

function viewToday() {
  const date = S.date, isToday = date === todayStr();
  const c = countDay(date);
  const plan = planFor(date);
  let h = '';

  // предупреждения
  if (isToday) h += reminderAlerts();
  if (date > todayStr()) h += `<div class="alert warn"><b>Этот день ещё не наступил</b>Здесь видно, что будет назначено.</div>`;
  const lm = lastMeal();
  if (isToday && lm && Date.now() - lm.ts > NO_FOOD_HOURS * 3600e3) {
    const hrs = Math.floor((Date.now() - lm.ts) / 3600e3);
    h += `<div class="alert bad"><b>Геральт не ел ${hrs} ч</b>Врач: при отказе от еды более ${NO_FOOD_HOURS} часов — обратиться в клинику.</div>`;
  }
  const breaths = c.evs.filter(e => e.type === 'breath');
  if (breaths.some(e => e.value > BREATH_MAX))
    h += `<div class="alert bad"><b>Дыхание выше ${BREATH_MAX} в минуту</b>Если в покое больше ${BREATH_MAX} — подойти в клинику. При одышке — срочно.</div>`;

  // сводка
  const pct = c.total ? Math.round(c.given / c.total * 100) : 100;
  const left = c.total - c.given;
  h += `<div class="summary">
    <div class="stat ${left === 0 ? 'done' : ''}">
      <div class="n">${left === 0 ? '✓' : left}</div>
      <div class="l">${left === 0 ? 'всё дано' : 'осталось дать'} · ${c.given} из ${c.total}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>
    <button class="stat" data-act="food">
      <div class="n">${c.grams} <small style="font-size:15px">г</small></div>
      <div class="l">съел за день${lm && isToday ? ` · посл. в ${hm(lm.ts)}` : ''}</div>
    </button>
  </div>`;

  // еда за день
  h += `<div class="card"><h3>Еда за день <button class="btn sm soft" data-act="food">+ Записать</button></h3>`;
  const food = [...c.food].sort((a, b) => a.ts - b.ts);
  h += food.length ? `<div class="rows">${food.map(e => `
      <div class="row" data-act="edit-ev" data-id="${esc(e.id)}"><span class="t">${hm(e.ts)}</span>
        <span class="m">${e.refused ? '<b style="color:var(--bad)">Отказался</b>' : `<b>${e.grams || 0} г</b>`} · ${esc(e.food || '')}
          <small>${e.note ? esc(e.note) + ' · ' : ''}${esc(e.by || '')}</small></span>
        <button class="x" data-act="del-ev" data-id="${esc(e.id)}" aria-label="Удалить">✕</button></div>`).join('')}</div>`
    : '<div class="empty">Пока ничего не записано</div>';
  h += `<div class="muted" style="margin-top:8px;font-size:14px">Итого за день: <b style="color:var(--text)">${c.grams} г</b></div></div>`;

  // шаги по слотам
  const now = Date.now();
  for (const slot of ['morning', 'evening', 'day']) {
    const items = plan[slot];
    if (!items.length) continue;
    const medsOnly = items.filter(m => m.kind !== 'meal');
    const doneCnt = medsOnly.filter(m => doneInfo(m, slot, c.evs)).length;
    h += `<div class="slot-title"><h2>${SLOTS[slot]}</h2><span>${doneCnt} из ${medsOnly.length}</span></div>`;

    // подсказка ожидания: после последнего данного шага с интервалом
    let waitHtml = '', nextIdx = -1;
    const firstUndone = items.findIndex(m => !doneInfo(m, slot, c.evs));
    if (firstUndone > 0) {
      const prev = items[firstUndone - 1];
      const pd = doneInfo(prev, slot, c.evs);
      if (pd && prev.waitAfterMin) {
        const until = pd.ts + prev.waitAfterMin * 60e3;
        if (until > now) {
          const mins = Math.ceil((until - now) / 60e3);
          waitHtml = `<div class="wait">⏳ ${esc(items[firstUndone].name)} — в ${hm(until)} (через ${mins} мин)</div>`;
        }
      }
    }
    if (firstUndone >= 0 && isToday) nextIdx = firstUndone;

    items.forEach((m, i) => {
      if (i === nextIdx && waitHtml) h += waitHtml;
      h += stepHtml(m, slot, doneInfo(m, slot, c.evs), i === nextIdx && !waitHtml);
    });
  }
  if (!plan.morning.length && !plan.evening.length && !plan.day.length)
    h += `<div class="card empty">На этот день назначений нет. Добавьте во вкладке «Лекарства».</div>`;

  // дыхание
  h += `<div class="card"><h3>Дыхание в покое <button class="btn sm soft" data-act="breath">+ Записать</button></h3>
    <div class="muted" style="font-size:13.5px;margin-bottom:6px">Считать, когда спит или лежит. Норма 17–${BREATH_MAX} в минуту.</div>`;
  h += breaths.length ? `<div class="rows">${breaths.sort((a, b) => a.ts - b.ts).map(e => `
      <div class="row" data-act="edit-ev" data-id="${esc(e.id)}"><span class="t">${hm(e.ts)}</span>
        <span class="m"><b style="${e.value > BREATH_MAX ? 'color:var(--bad)' : ''}">${e.value}</b> / мин <small>${esc(e.by || '')}</small></span>
        <button class="x" data-act="del-ev" data-id="${esc(e.id)}" aria-label="Удалить">✕</button></div>`).join('')}</div>`
    : '<div class="empty">Сегодня не измеряли</div>';
  h += `</div>`;

  // заметки
  const notes = c.evs.filter(e => e.type === 'note').sort((a, b) => a.ts - b.ts);
  h += `<div class="card"><h3>Заметки <button class="btn sm soft" data-act="note">+ Добавить</button></h3>`;
  h += notes.length ? `<div class="rows">${notes.map(e => `
      <div class="row" data-act="edit-ev" data-id="${esc(e.id)}"><span class="t">${hm(e.ts)}</span>
        <span class="m">${esc(e.text)}<small>${esc(e.by || '')}</small></span>
        <button class="x" data-act="del-ev" data-id="${esc(e.id)}" aria-label="Удалить">✕</button></div>`).join('')}</div>`
    : '<div class="empty">Стул, рвота, настроение, что-то необычное…</div>';
  h += `</div>`;
  return h;
}

function stepHtml(m, slot, d, isNext) {
  const meal = m.kind === 'meal';
  let cls = 'step' + (meal ? ' meal' : '') + (d ? ' done' : '') + (d && d.refused ? ' refused' : '') + (isNext ? ' next' : '');
  let sub = [m.detail, meal && d ? '' : m.note].filter(Boolean).map(esc).join(' · ');
  let who = '';
  if (d) {
    if (meal) who = d.refused ? `✕ ${hm(d.ts)} · отказался · ${esc(d.by)}` : `✓ ${hm(d.ts)} · ${d.grams} г · ${esc(d.by)}`;
    else who = `✓ ${hm(d.ts)} · ${esc(d.by)}`;
  }
  return `<button class="${cls}" data-act="${meal ? 'food' : 'toggle'}" data-med="${esc(m.id)}" data-slot="${slot}">
    <span class="chk"></span>
    <span class="body"><span class="name">${esc(m.name)}</span>${m.dose ? `<span class="dose">${esc(m.dose)}</span>` : ''}
      ${sub ? `<small>${sub}</small>` : ''}
      ${who ? `<small class="who">${who}</small>` : ''}</span>
  </button>`;
}

function viewHistory() {
  const t = todayStr();
  const dates = new Set(S.events.map(e => e.date));
  let first = t;
  for (const d of dates) if (d < first) first = d;
  const n = Math.min(60, daysBetween(first, t));
  let h = `<div class="card"><h3>Последние дни</h3>`;
  for (let i = 0; i <= n; i++) {
    const d = addDays(t, -i);
    const c = countDay(d);
    const br = c.evs.filter(e => e.type === 'breath').map(e => e.value);
    const refused = c.food.some(e => e.refused);
    const ringCls = c.total === 0 ? '' : c.given === c.total ? 'full' : 'part';
    h += `<button class="hist row" data-act="openday" data-d="${d}" style="background:none;padding:10px 0;border-top:${i ? '1px solid var(--line)' : '0'}">
      <span class="d"><b>${dm(d)}</b><small>${esc(parseYmd(d).toLocaleDateString('ru-RU', { weekday: 'short' }))}</small></span>
      <span class="info">Еда: <b>${c.grams} г</b>${refused ? ' · <span style="color:var(--bad)">отказ</span>' : ''}
        ${br.length ? `<br>Дыхание: <b>${br.join(', ')}</b>` : ''}
        ${c.evs.some(e => e.type === 'note') ? '<br>📝 есть заметки' : ''}</span>
      <span class="ring ${ringCls}">${c.total ? `${c.given}/${c.total}` : '—'}</span>
    </button>`;
  }
  h += `</div><p class="muted" style="font-size:13px;text-align:center">Нажмите на день, чтобы открыть его и поправить отметки.</p>`;
  return h;
}

function stockInfo(m) {
  if (typeof m.stock !== 'number') return '';
  const perDay = (m.amount || 0) * (m.slots || []).length;
  const days = perDay > 0 ? Math.floor(m.stock / perDay + 1e-9) : null;
  const needed = perDay > 0 && m.end ? Math.max(0, daysBetween(todayStr(), m.end) + 1) : null;
  const low = needed != null && days != null && days < needed;
  return `<span class="pill ${low ? 'low' : m.stock <= 0 ? 'low' : ''}">осталось ${fmtNum(m.stock)} ${esc(m.unit || '')}${days != null ? ` · на ${days} дн.` : ''}</span>
    ${low ? `<div class="meta" style="color:var(--bad)">До конца курса не хватит ~${fmtNum(perDay * needed - m.stock)} ${esc(m.unit || '')} — докупить</div>` : ''}`;
}

function courseInfo(m) {
  const t = todayStr();
  if (!m.start || !m.end || m.end >= '2099') return '';
  const total = daysBetween(m.start, m.end) + 1;
  if (t < m.start) return `<span class="pill warn">начнётся ${dm(m.start)}</span>`;
  if (t > m.end) return `<span class="pill">курс завершён</span>`;
  return `<span class="pill on">день ${daysBetween(m.start, t) + 1} из ${total}</span>`;
}

function viewMeds() {
  const t = todayStr();
  const meds = sortMeds(S.meds.filter(m => m.kind !== 'meal'));
  const cur = meds.filter(m => m.active !== false && (!m.end || m.end >= t));
  const old = meds.filter(m => !cur.includes(m));
  const card = m => `<button class="card med" data-act="edit-med" data-id="${esc(m.id)}">
      <div class="top"><span class="name">${esc(m.name)} ${m.dose ? `<span class="dose" style="font-size:14px;color:var(--accent)">${esc(m.dose)}</span>` : ''}</span>${courseInfo(m)}</div>
      <div class="meta">${(m.slots || []).map(s => SLOTS[s]).join(', ')}${m.start ? ` · ${dm(m.start)}–${m.end >= '2099' ? '…' : dm(m.end)}` : ''}</div>
      ${m.detail ? `<div class="meta">${esc(m.detail)}</div>` : ''}
      ${m.kind === 'meal' ? '' : `<div style="margin-top:6px">${stockInfo(m) || '<span class="pill">остаток не ведётся</span>'}</div>`}
    </button>`;
  let h = `<button class="btn wide" data-act="new-med" style="margin-top:8px">+ Добавить лекарство</button>`;
  h += cur.map(card).join('');
  if (old.length) h += `<div class="slot-title"><h2>Завершённые</h2></div>` + old.map(card).join('');
  h += `<p class="muted" style="font-size:13px;text-align:center">Укажите в лекарстве «сколько в упаковке» — и остаток будет уменьшаться сам при каждой отметке.</p>`;
  return h;
}

function viewMore() {
  const link = `${location.origin}${location.pathname}#join=${S.hh}`;
  return `
  <div class="card"><h3>Геральт</h3>
    <div>Метис, кот · вес <b>5,84 кг</b></div>
    <div class="muted" style="font-size:14px;margin-top:4px">ГКМП B1 — следить за дыханием 3 недели (с 26.11). Клиника СитиВет, Николая Рубцова 5, тел. 223-44-13.</div>
  </div>
  <div class="card"><h3>Когда срочно в клинику</h3>
    <ul class="tips">
      <li>Не ест больше ${NO_FOOD_HOURS} часов</li>
      <li>Дыхание в покое больше ${BREATH_MAX} в минуту</li>
      <li>Одышка, быстрая утомляемость — незамедлительно</li>
      <li>Рвота или диарея</li>
      <li>Ухудшение общего состояния</li>
    </ul>
    <div class="muted" style="font-size:14px">Повторный приём у Бичёва А.М. — через 2 недели после 05.12 (≈ 19.12). Контроль клыка 404 — каждые 6 месяцев.</div>
  </div>
  <div class="card"><h3>Вы</h3>
    <div>Отмечаю как: <b>${esc(S.name)}</b></div>
    <div class="btns"><button class="btn soft" data-act="rename">Изменить имя</button></div>
  </div>
  <div class="card"><h3>Семья <span class="h-right">код: <b style="color:var(--accent);font-size:18px;letter-spacing:.08em">${esc(familyCode())}</b></span></h3>
    <div class="muted" style="font-size:13.5px">Код должен совпадать на обоих телефонах. Если отличается — данные не общие: на одном из телефонов нажмите «Подключиться по ссылке» и вставьте ссылку со второго.</div>
    <div class="btns"><button class="btn soft" data-act="switch-hh">Подключиться по ссылке</button></div>
  </div>
  <div class="card"><h3>Второй телефон</h3>
    ${api && api.mode === 'firebase'
      ? `<div style="font-size:14.5px">Откройте эту ссылку на втором телефоне — он подключится к тем же данным:</div>
         <div class="code" style="margin-top:8px">${esc(link)}</div>
         <div class="btns"><button class="btn" data-act="share">Поделиться ссылкой</button></div>
         <div class="muted" style="font-size:13px;margin-top:8px">Ссылка — как ключ: не пересылайте её посторонним.</div>`
      : `<div class="alert warn" style="margin:0"><b>Локальный режим</b>Данные хранятся только на этом устройстве. Чтобы делить их между двумя телефонами, вставьте настройки Firebase в firebase-config.js (см. ИНСТРУКЦИЯ.md).</div>`}
  </div>
  <div class="card"><h3>Обновление</h3>
    <div class="btns"><button class="btn soft" data-act="reload">Перезагрузить приложение</button></div>
  </div>`;
}

/* ---------- календарь и напоминания ---------- */
const DEFAULT_REMINDERS = [
  { id: 'vet-repeat', date: '2026-12-19', time: '', title: 'Повторный приём у Бичёва А.М.',
    note: 'Через 2 недели после операции 05.12 — заранее записаться. СитиВет, Николая Рубцова 5, тел. 223-44-13.' },
];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const liveReminders = () => S.reminders.filter(r => !r.deleted);
const realEnd = m => m.end && m.end < '2099';
const medsReal = () => S.meds.filter(m => m.kind !== 'meal' && m.active !== false);

function inDays(d) {
  const n = daysBetween(todayStr(), d);
  return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n === -1 ? 'вчера' : n > 0 ? `через ${n} дн.` : `${-n} дн. назад`;
}

// что происходит в конкретный день
function dayMarks(d) {
  return {
    ends: medsReal().filter(m => realEnd(m) && m.end === d),
    starts: medsReal().filter(m => m.start === d),
    rems: liveReminders().filter(r => r.date === d).sort((a, b) => (a.time || '').localeCompare(b.time || '')),
    treat: medsReal().some(m => activeOn(m, d)),
  };
}

function firstEventDate() {
  let f = null;
  for (const e of S.events) if (!f || e.date < f) f = e.date;
  return f;
}

// список ближайших событий начиная с сегодня
function upcoming(limit = 12) {
  const t = todayStr(), out = [];
  for (const r of liveReminders()) if (r.date >= t && !r.done) out.push({ date: r.date, kind: 'rem', r, text: r.title, time: r.time });
  const ends = {}, starts = {};
  for (const m of medsReal()) {
    if (realEnd(m) && m.end >= t) (ends[m.end] ||= []).push(m.name);
    if (m.start > t) (starts[m.start] ||= []).push(m.name);
  }
  for (const [d, n] of Object.entries(ends)) out.push({ date: d, kind: 'end', text: `Последний день: ${n.join(', ')}` });
  for (const [d, n] of Object.entries(starts)) out.push({ date: d, kind: 'start', text: `Начало: ${n.join(', ')}` });
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '')).slice(0, limit);
}

function viewCalendar() {
  const [y, mo] = S.calMonth.split('-').map(Number);
  const startDow = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  const daysIn = new Date(y, mo, 0).getDate();
  const t = todayStr(), fe = firstEventDate();
  let h = `<div class="card cal">
    <div class="cal-head">
      <button data-act="cal-month" data-n="-1" aria-label="Предыдущий месяц">‹</button>
      <b>${MONTHS[mo - 1]} ${y}</b>
      <button data-act="cal-month" data-n="1" aria-label="Следующий месяц">›</button>
    </div>
    <div class="cal-grid">${WD.map(w => `<span class="wd">${w}</span>`).join('')}`;
  for (let i = 0; i < startDow; i++) h += '<span></span>';
  for (let day = 1; day <= daysIn; day++) {
    const d = `${y}-${pad(mo)}-${pad(day)}`;
    const mk = dayMarks(d);
    let dot = '';
    if (d <= t && fe && d >= fe) {
      const c = countDay(d);
      if (c.total && !(d === t && !c.given)) dot = `<i class="${c.given === c.total ? 'ok' : c.given ? 'part' : 'none'}"></i>`;
    }
    const cls = ['cal-day', mk.treat ? 'treat' : '', d === t ? 'today' : '', d === S.date ? 'sel' : ''].join(' ');
    h += `<button class="${cls}" data-act="cal-day" data-d="${d}">
      <span class="num">${day}</span>
      <span class="dots">${dot}${mk.ends.length ? '<i class="end"></i>' : ''}${mk.rems.length ? '<i class="rem"></i>' : ''}</span>
    </button>`;
  }
  h += `</div>
    <div class="legend">
      <span><i class="ok"></i>всё дано</span><span><i class="part"></i>не всё</span>
      <span><i class="end"></i>конец курса</span><span><i class="rem"></i>напоминание</span>
      <span><b class="treat-sw"></b>идёт лечение</span>
    </div>
  </div>`;

  const up = upcoming();
  h += `<div class="card"><h3>Ближайшее <button class="btn sm soft" data-act="new-rem">+ Напоминание</button></h3>`;
  h += up.length ? `<div class="rows">${up.map(u => `
    <div class="row" ${u.kind === 'rem' ? `data-act="edit-rem" data-id="${esc(u.r.id)}"` : `data-act="cal-day" data-d="${u.date}"`}>
      <span class="t" style="width:52px"><b style="color:var(--text)">${dm(u.date)}</b><br><small>${esc(parseYmd(u.date).toLocaleDateString('ru-RU', { weekday: 'short' }))}</small></span>
      <span class="m"><span class="ev-ic ${u.kind}"></span>${esc(u.text)}${u.time ? ` · ${esc(u.time)}` : ''}
        <small>${inDays(u.date)}${u.kind === 'rem' && u.r.note ? ' · ' + esc(u.r.note) : ''}</small></span>
    </div>`).join('')}</div>`
    : '<div class="empty">Ничего не запланировано</div>';
  h += `</div>`;

  h += viewHistory();
  return h;
}

function calDaySheet(d) {
  const mk = dayMarks(d), t = todayStr();
  const plan = planFor(d), evs = eventsOn(d);
  let body = '';
  if (mk.rems.length) body += `<div class="rows">${mk.rems.map(r => `
    <div class="row" data-act="edit-rem" data-id="${esc(r.id)}">${r.time ? `<span class="t">${esc(r.time)}</span>` : ''}
      <span class="m"><span class="ev-ic rem"></span><b style="${r.done ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(r.title)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span></div>`).join('')}</div>`;
  if (mk.ends.length) body += `<div class="alert info" style="margin:8px 0"><span class="ev-ic end"></span>Последний день приёма: <b style="display:inline">${mk.ends.map(m => esc(m.name)).join(', ')}</b></div>`;
  if (mk.starts.length) body += `<div class="alert info" style="margin:8px 0">Начинаем: <b style="display:inline">${mk.starts.map(m => esc(m.name)).join(', ')}</b></div>`;
  const slots = Object.keys(plan).filter(s => plan[s].length);
  if (slots.length) {
    body += `<label class="f">Лекарства</label><div class="card" style="margin:0">` + slots.map(s => `
      <div style="margin:4px 0"><b>${SLOTS[s]}:</b> ${plan[s].map(m => {
        const done = d <= t && doneInfo(m, s, evs);
        return `<span style="${done ? 'color:var(--ok)' : ''}">${done ? '✓ ' : ''}${esc(m.name)}${m.dose ? ' ' + esc(m.dose) : ''}</span>`;
      }).join(', ')}</div>`).join('') + `</div>`;
  } else body += `<div class="empty" style="margin-top:8px">Лекарств в этот день нет</div>`;
  if (d <= t) {
    const c = countDay(d);
    body += `<div class="muted" style="margin-top:8px;font-size:14px">Еда: <b style="color:var(--text)">${c.grams} г</b>${c.total ? ` · дано ${c.given} из ${c.total}` : ''}</div>`;
  }
  openSheet(`
    <h2>${esc(longDate(d))}</h2>
    <div class="sub">${inDays(d)}</div>
    ${body}
    <div class="btns">
      <button class="btn soft" data-act="new-rem" data-d="${d}">+ Напоминание</button>
      <button class="btn" data-act="openday" data-d="${d}">Открыть день</button>
    </div>
    <button class="btn ghost wide" data-close>Закрыть</button>`);
}

function reminderSheet(id, date) {
  const r = id ? S.reminders.find(x => x.id === id) : null;
  const d = r ? r.date : (date || todayStr());
  openSheet(`
    <h2>${r ? 'Напоминание' : 'Новое напоминание'}</h2>
    <label class="f">Что сделать</label>
    <input class="in" id="r-title" value="${esc(r?.title || '')}" placeholder="например: записаться к врачу">
    <div class="grid2">
      <div><label class="f">Дата</label><input class="in" id="r-date" type="date" value="${esc(d)}"></div>
      <div><label class="f">Время (необяз.)</label><input class="in" id="r-time" type="time" value="${esc(r?.time || '')}"></div>
    </div>
    <label class="f">Подробности</label>
    <textarea class="in" id="r-note" rows="3" placeholder="адрес, телефон, что взять с собой">${esc(r?.note || '')}</textarea>
    ${r ? `<label style="display:flex;gap:10px;align-items:center;margin-top:12px;font-weight:600"><input type="checkbox" id="r-done" ${r.done ? 'checked' : ''} style="width:22px;height:22px"> Сделано</label>` : ''}
    <div class="btns">${r ? '<button class="btn danger" id="r-del">Удалить</button>' : ''}<button class="btn" id="r-save">Сохранить</button></div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    if (!r) $('#r-title', s).focus();
    $('#r-save', s).onclick = () => {
      const title = $('#r-title', s).value.trim();
      const date = $('#r-date', s).value;
      if (!title) return toast('Напишите, что сделать');
      if (!date) return toast('Укажите дату');
      const data = { ...(r || {}), id: r ? r.id : 'r' + Date.now().toString(36), title, date,
        time: $('#r-time', s).value, note: $('#r-note', s).value.trim(),
        done: r ? $('#r-done', s).checked : false, by: r?.by || S.name, deleted: false };
      run(api.saveReminder(data)); closeSheet(); toast('Сохранено');
    };
    const del = $('#r-del', s);
    if (del) del.onclick = () => {
      if (!confirm(`Удалить «${r.title}»?`)) return;
      run(api.saveReminder({ ...r, deleted: true })); closeSheet();
    };
  });
}

// напоминания на ближайшие дни — на главном экране
function reminderAlerts() {
  const t = todayStr();
  let h = '';
  for (const r of liveReminders().filter(r => !r.done && r.date >= t && daysBetween(t, r.date) <= 3).sort((a, b) => a.date.localeCompare(b.date)))
    h += `<div class="alert info" data-act="edit-rem" data-id="${esc(r.id)}" style="cursor:pointer"><b>📅 ${inDays(r.date)[0].toUpperCase() + inDays(r.date).slice(1)}${r.date !== t ? ` (${dm(r.date)})` : ''}${r.time ? ' в ' + esc(r.time) : ''}: ${esc(r.title)}</b>${r.note ? esc(r.note) : ''}</div>`;
  const ending = medsReal().filter(m => m.end === t);
  if (ending.length) h += `<div class="alert info"><b>Сегодня последний день приёма</b>${ending.map(m => esc(m.name)).join(', ')}</div>`;
  return h;
}

/* ---------- шторки (формы) ---------- */
function openSheet(html, onMount) {
  const w = $('#sheet-wrap'), s = $('#sheet');
  s.innerHTML = html; w.hidden = false;
  onMount && onMount(s);
}
function closeSheet() { $('#sheet-wrap').hidden = true; $('#sheet').innerHTML = ''; }
$('#sheet-wrap').addEventListener('click', e => { if (e.target.id === 'sheet-wrap') closeSheet(); });

// время по умолчанию: для сегодня — сейчас, для прошлого дня — текущее время на тот день
function eventTs() {
  if (S.date === todayStr()) return Date.now();
  const d = parseYmd(S.date), n = new Date();
  d.setHours(n.getHours(), n.getMinutes());
  return d.getTime();
}
// "HH:MM" в выбранный день → метка времени
function tsAt(date, hhmm) {
  const d = parseYmd(date);
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  d.setHours(h, m, 0, 0);
  return d.getTime();
}
const timeField = (id, ts) => `<label class="f">Время</label>
    <input class="in" id="${id}" type="time" value="${hm(ts)}" style="font-size:20px;font-weight:600">`;
const readTime = (s, id, date) => {
  const ts = tsAt(date, $('#' + id, s).value);
  if (ts == null) toast('Укажите время');
  return ts;
};
const deleteBtn = ev => ev ? `<button class="btn danger" id="x-del">Удалить</button>` : '';
function wireDelete(s, ev) {
  const b = $('#x-del', s);
  if (b) b.onclick = () => { if (confirm('Удалить запись?')) { run(api.deleteEvent(ev.id)); closeSheet(); } };
}
// сохранить: новая запись или правка существующей
function saveEvent(ev, data) {
  if (ev) { const { id, ...old } = ev; run(api.setEvent(id, { ...old, ...data, editedBy: S.name })); }
  else run(api.addEvent({ ...data, by: S.name }));
}

function foodSheet(ev = null) {
  const date = ev ? ev.date : S.date;
  let food = ev ? ev.food : (localStorage.getItem('gk_lastfood') || FOODS[0]);
  let refused = false;
  const foods = FOODS.includes(food) || !food ? FOODS : [...FOODS, food];
  openSheet(`
    <h2>${ev ? 'Изменить запись' : 'Покормили Геральта'}</h2>
    <div class="sub">${esc(longDate(date))}${ev ? ' · записал(а) ' + esc(ev.by || '') : ''}</div>
    ${timeField('f-time', ev ? ev.ts : eventTs())}
    <label class="f">Что</label>
    <div class="chips" id="f-food">${foods.map(f => `<button class="chip ${f === food ? 'on' : ''}" data-v="${esc(f)}">${esc(f)}</button>`).join('')}</div>
    <label class="f">Сколько съел, грамм</label>
    <div class="grams">
      <button class="btn soft" data-d="-5">−5</button>
      <input class="in" id="f-g" type="number" inputmode="numeric" min="0" value="${ev && !ev.refused ? esc(ev.grams || '') : ''}" placeholder="0">
      <button class="btn soft" data-d="5">+5</button>
    </div>
    <div class="chips" style="margin-top:8px">${[10, 20, 30, 40, 50, 85].map(g => `<button class="chip" data-g="${g}">${g} г</button>`).join('')}</div>
    <label class="f">Заметка (необязательно)</label>
    <input class="in" id="f-note" value="${esc(ev?.note || '')}" placeholder="например: ел неохотно">
    <div class="btns">
      <button class="btn danger" id="f-ref">Отказался есть</button>
      <button class="btn" id="f-save">Сохранить</button>
    </div>
    ${ev ? `<div class="btns">${deleteBtn(ev)}</div>` : ''}
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    const g = $('#f-g', s);
    s.querySelectorAll('#f-food .chip').forEach(b => b.onclick = () => { food = b.dataset.v; s.querySelectorAll('#f-food .chip').forEach(x => x.classList.toggle('on', x === b)); });
    s.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { g.value = Math.max(0, (Number(g.value) || 0) + Number(b.dataset.d)); });
    s.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { g.value = b.dataset.g; });
    const save = () => {
      const ts = readTime(s, 'f-time', date); if (ts == null) return;
      const grams = refused ? 0 : Math.round(Number(g.value) || 0);
      if (!refused && grams <= 0) { toast('Укажите граммы или нажмите «Отказался есть»'); return; }
      localStorage.setItem('gk_lastfood', food);
      saveEvent(ev, { type: 'food', date, grams, food, refused, note: $('#f-note', s).value.trim(), ts });
      closeSheet(); toast(refused ? 'Записано: отказался' : `Записано: ${grams} г`);
    };
    $('#f-save', s).onclick = save;
    $('#f-ref', s).onclick = () => { refused = true; save(); };
    wireDelete(s, ev);
  });
}

function breathSheet(ev = null) {
  const date = ev ? ev.date : S.date;
  openSheet(`
    <h2>Частота дыхания</h2>
    <div class="sub">Посчитайте вдохи за 30 секунд и умножьте на 2 — или считайте целую минуту. Норма 17–${BREATH_MAX}.</div>
    ${timeField('b-time', ev ? ev.ts : eventTs())}
    <label class="f">Вдохов в минуту</label>
    <input class="in" id="b-v" type="number" inputmode="numeric" min="1" max="120" value="${esc(ev?.value ?? '')}" style="font-size:24px;text-align:center;font-weight:700">
    <div class="btns">${deleteBtn(ev)}<button class="btn" id="b-save">Сохранить</button></div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    const i = $('#b-v', s); if (!ev) i.focus();
    $('#b-save', s).onclick = () => {
      const ts = readTime(s, 'b-time', date); if (ts == null) return;
      const v = Math.round(Number(i.value));
      if (!v) return toast('Введите число');
      saveEvent(ev, { type: 'breath', date, value: v, ts });
      closeSheet();
      toast(v > BREATH_MAX ? `⚠️ ${v} — выше нормы!` : `Записано: ${v}`);
    };
    wireDelete(s, ev);
  });
}

function noteSheet(ev = null) {
  const date = ev ? ev.date : S.date;
  openSheet(`
    <h2>Заметка</h2>
    ${timeField('n-time', ev ? ev.ts : eventTs())}
    <label class="f">Текст</label>
    <textarea class="in" id="n-t" rows="4" placeholder="Что произошло?">${esc(ev?.text || '')}</textarea>
    <div class="btns">${deleteBtn(ev)}<button class="btn" id="n-save">Сохранить</button></div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    const t = $('#n-t', s); if (!ev) t.focus();
    $('#n-save', s).onclick = () => {
      const ts = readTime(s, 'n-time', date); if (ts == null) return;
      const v = t.value.trim(); if (!v) return;
      saveEvent(ev, { type: 'note', date, text: v, ts });
      closeSheet();
    };
    wireDelete(s, ev);
  });
}

function editEvent(id) {
  const ev = S.events.find(e => e.id === id); if (!ev) return;
  if (ev.type === 'food') foodSheet(ev);
  else if (ev.type === 'breath') breathSheet(ev);
  else if (ev.type === 'note') noteSheet(ev);
}

function toggleDose(medId, slot) {
  const m = medById(medId); if (!m) return;
  const evs = eventsOn(S.date);
  const d = doneInfo(m, slot, evs);
  if (!d) {
    const tracked = typeof m.stock === 'number' && m.amount > 0;
    const stockDelta = tracked ? m.amount : 0;
    run(api.setEvent(doseId(S.date, m.id, slot), {
      type: 'dose', date: S.date, medId: m.id, slot, name: m.name, dose: m.dose || '', ts: eventTs(), by: S.name, stockDelta,
    }));
    if (tracked) run(api.adjustStock(m.id, -stockDelta));
    if (navigator.vibrate) navigator.vibrate(15);
    return;
  }
  openSheet(`
    <h2>${esc(m.name)}</h2>
    <div class="sub">${SLOTS[slot]} · ${esc(m.dose || '')} · дал(а) ${esc(d.by)}</div>
    ${timeField('u-time', d.ts)}
    <div class="btns"><button class="btn" id="u-save">Сохранить время</button></div>
    <div class="btns"><button class="btn danger" id="u-undo">Отменить отметку</button></div>
    <button class="btn ghost wide" data-close>Закрыть</button>`, s => {
    $('#u-save', s).onclick = () => {
      const ts = readTime(s, 'u-time', d.date); if (ts == null) return;
      const { id, ...old } = d;
      run(api.setEvent(id, { ...old, ts, editedBy: S.name }));
      closeSheet(); toast(`Время: ${hm(ts)}`);
    };
    $('#u-undo', s).onclick = () => {
      run(api.deleteEvent(d.id));
      const med = medById(m.id);
      if (d.stockDelta && med && typeof med.stock === 'number') run(api.adjustStock(m.id, d.stockDelta));
      closeSheet();
    };
  });
}

function medSheet(id) {
  const m = id ? { ...medById(id) } : { id: '', name: '', detail: '', dose: '', amount: null, unit: 'таб', slots: ['morning', 'evening'], order: 45, start: todayStr(), end: addDays(todayStr(), 4), note: '', stock: null, waitAfterMin: null };
  const meal = m.kind === 'meal';
  const amtStr = m.amount == null ? '' : (() => {
    for (const den of [2, 3, 4, 6, 8]) { const num = Math.round(m.amount * den); if (Math.abs(num / den - m.amount) < 1e-6 && num < den) return `${num}/${den}`; }
    return fmtNum(m.amount);
  })();
  openSheet(`
    <h2>${id ? 'Изменить' : 'Новое лекарство'}</h2>
    <label class="f">Название</label>
    <input class="in" id="m-name" value="${esc(m.name)}" placeholder="например, Амклав">
    <label class="f">Описание</label>
    <input class="in" id="m-detail" value="${esc(m.detail || '')}" placeholder="дозировка в таблетке, для чего">
    ${meal ? '' : `
    <div class="grid2">
      <div><label class="f">Доза за раз</label><input class="in" id="m-amount" value="${esc(amtStr)}" placeholder="1/4" inputmode="decimal"></div>
      <div><label class="f">Ед.</label>
        <select class="in" id="m-unit">${['таб', 'мл', 'пак', 'капл', 'раз', ''].map(u => `<option ${u === (m.unit || '') ? 'selected' : ''} value="${u}">${u || '—'}</option>`).join('')}</select></div>
    </div>
    <label class="f">Как показывать дозу (если не число)</label>
    <input class="in" id="m-dose" value="${esc(m.dose || '')}" placeholder="например: по весу">`}
    <label class="f">Когда</label>
    <div class="chips" id="m-slots">${Object.entries(SLOTS).map(([k, v]) => `<button class="chip ${(m.slots || []).includes(k) ? 'on' : ''}" data-v="${k}">${v}</button>`).join('')}</div>
    <div class="grid2">
      <div><label class="f">С</label><input class="in" id="m-start" type="date" value="${esc(m.start || '')}"></div>
      <div><label class="f">По (включительно)</label><input class="in" id="m-end" type="date" value="${esc(m.end && m.end < '2099' ? m.end : '')}"></div>
    </div>
    <label class="f">Подсказка</label>
    <input class="in" id="m-note" value="${esc(m.note || '')}" placeholder="например: строго после еды">
    <div class="grid2">
      <div><label class="f">Порядок в списке</label><input class="in" id="m-order" type="number" inputmode="numeric" value="${esc(m.order ?? 50)}"></div>
      <div><label class="f">Пауза до след. шага, мин</label><input class="in" id="m-wait" type="number" inputmode="numeric" value="${esc(m.waitAfterMin ?? '')}" placeholder="—"></div>
    </div>
    ${meal ? '' : `
    <label class="f">Сколько осталось в упаковке (${esc(m.unit || 'таб')})</label>
    <input class="in" id="m-stock" inputmode="decimal" value="${typeof m.stock === 'number' ? esc(fmtNum(m.stock)) : ''}" placeholder="пусто — не считать остаток">`}
    <div class="btns">
      ${id && !meal ? '<button class="btn danger" id="m-del">Удалить</button>' : ''}
      <button class="btn" id="m-save">Сохранить</button>
    </div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    s.querySelectorAll('#m-slots .chip').forEach(b => b.onclick = () => b.classList.toggle('on'));
    $('#m-save', s).onclick = () => {
      const name = $('#m-name', s).value.trim();
      if (!name) return toast('Введите название');
      const slots = [...s.querySelectorAll('#m-slots .chip.on')].map(b => b.dataset.v);
      if (!slots.length) return toast('Выберите, когда давать');
      const out = { ...m, name, detail: $('#m-detail', s).value.trim(), slots,
        start: $('#m-start', s).value || todayStr(), end: $('#m-end', s).value || '2099-12-31',
        note: $('#m-note', s).value.trim(), order: Number($('#m-order', s).value) || 0,
        waitAfterMin: Number($('#m-wait', s).value) || null };
      if (!meal) {
        out.amount = parseAmount($('#m-amount', s).value);
        out.unit = $('#m-unit', s).value;
        const doseTxt = $('#m-dose', s).value.trim();
        const autoTxt = amtStr && m.dose === `${amtStr} ${m.unit}`.trim();
        const rawAmt = $('#m-amount', s).value.trim();
        out.dose = doseTxt && !autoTxt ? doseTxt : (rawAmt ? `${rawAmt} ${out.unit}`.trim() : doseTxt);
        out.stock = parseAmount($('#m-stock', s).value);
      }
      if (!out.id) out.id = 'm' + Date.now().toString(36);
      run(api.saveMed(out)); closeSheet(); toast('Сохранено');
    };
    const del = $('#m-del', s);
    if (del) del.onclick = () => {
      if (!confirm(`Удалить «${m.name}»? Отметки в истории останутся.`)) return;
      run(api.deleteMed(m.id)); closeSheet();
    };
  });
}

function nameSheet() {
  openSheet(`
    <h2>Как вас зовут?</h2>
    <div class="sub">Это имя будет видно рядом с отметками.</div>
    <input class="in" id="nm" value="${esc(S.name)}">
    <div class="btns"><button class="btn" id="nm-save">Сохранить</button></div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    $('#nm-save', s).onclick = () => {
      const v = $('#nm', s).value.trim(); if (!v) return;
      S.name = v; localStorage.setItem('gk_name', v); closeSheet(); render();
    };
  });
}

/* ---------- события интерфейса ---------- */
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) return closeSheet();
  const tab = e.target.closest('#tabs button');
  if (tab) { S.tab = tab.dataset.tab; render(); scrollTo(0, 0); return; }
  const a = e.target.closest('[data-act]');
  if (!a || !api) return;
  const { act } = a.dataset;
  if (act === 'day') {
    const nd = addDays(S.date, Number(a.dataset.n));
    if (daysBetween(todayStr(), nd) > 400) return;
    S.date = nd; S.followToday = nd === todayStr(); render();
  } else if (act === 'gotoday') { S.date = todayStr(); S.followToday = true; render(); }
  else if (['toggle', 'food', 'breath', 'note'].includes(act) && S.date > todayStr()) toast('Этот день ещё не наступил');
  else if (act === 'toggle') toggleDose(a.dataset.med, a.dataset.slot);
  else if (act === 'food') foodSheet();
  else if (act === 'open-cal') { S.calMonth = S.date.slice(0, 7); S.tab = 'calendar'; render(); scrollTo(0, 0); }
  else if (act === 'cal-month') { const [y, m] = S.calMonth.split('-').map(Number); const d = new Date(y, m - 1 + Number(a.dataset.n), 1); S.calMonth = ymd(d).slice(0, 7); render(); }
  else if (act === 'cal-day') calDaySheet(a.dataset.d);
  else if (act === 'new-rem') reminderSheet(null, a.dataset.d);
  else if (act === 'edit-rem') reminderSheet(a.dataset.id);
  else if (act === 'edit-ev') editEvent(a.dataset.id);
  else if (act === 'breath') breathSheet();
  else if (act === 'note') noteSheet();
  else if (act === 'del-ev') { if (confirm('Удалить запись?')) run(api.deleteEvent(a.dataset.id)); }
  else if (act === 'openday') { closeSheet(); S.date = a.dataset.d; S.followToday = S.date === todayStr(); S.tab = 'today'; render(); scrollTo(0, 0); }
  else if (act === 'edit-med') medSheet(a.dataset.id);
  else if (act === 'new-med') medSheet(null);
  else if (act === 'rename') nameSheet();
  else if (act === 'reload') location.reload();
  else if (act === 'switch-hh') switchSheet();
  else if (act === 'share') {
    const url = `${location.origin}${location.pathname}#join=${S.hh}`;
    if (navigator.share) navigator.share({ title: 'Геральт — лекарства', text: 'Открой, чтобы вместе отмечать таблетки Геральта', url }).catch(() => {});
    else navigator.clipboard.writeText(url).then(() => toast('Ссылка скопирована'));
  }
});

const familyCode = () => (S.hh || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
const keyFrom = v => (String(v).trim().match(/join=([A-Za-z0-9_-]{16,})/) || String(v).trim().match(/^([A-Za-z0-9_-]{16,})$/) || [])[1];

function switchSheet() {
  openSheet(`
    <h2>Подключиться к другой семье</h2>
    <div class="sub">Вставьте ссылку из «Ещё → Поделиться ссылкой» со второго телефона. Записи этого телефона, которых нет на втором, останутся в старой семье и видны не будут.</div>
    <input class="in" id="sw-key" placeholder="https://avrolis.github.io/geralt/#join=…">
    <div class="btns"><button class="btn" id="sw-go">Подключиться</button></div>
    <button class="btn ghost wide" data-close>Отмена</button>`, s => {
    $('#sw-key', s).focus();
    $('#sw-go', s).onclick = () => {
      const k = keyFrom($('#sw-key', s).value);
      if (!k) return toast('Не похоже на ссылку или код');
      if (k === S.hh) return toast('Этот телефон уже в этой семье');
      localStorage.setItem('gk_hh', k);
      location.replace(location.pathname);
    };
  });
}

/* ---------- первый запуск ---------- */
function showSetup(joinKey) {
  $('#datebar').innerHTML = '';
  $('#tabs').style.display = 'none';
  $('#sync').textContent = '';
  $('#view').innerHTML = `
  <div class="setup">
    <h1>Привет! 🐾</h1>
    <p>Здесь вы вдвоём отмечаете, какие лекарства Геральт уже получил, сколько осталось дать и сколько он съел.</p>
    <label class="f">Как вас зовут?</label>
    <input class="in" id="s-name" value="${esc(S.name)}" placeholder="например, Андрей">
    ${joinKey ? `
      <div class="alert info"><b>Вас пригласили</b>Вы подключитесь к общим данным Геральта.</div>
      <button class="btn wide" id="s-join">Подключиться</button>` : `
      <div class="btns" style="flex-direction:column">
        <button class="btn wide" id="s-new">Начать — я первый</button>
        <button class="btn soft wide" id="s-code">У меня есть ссылка или код</button>
      </div>
      <div id="s-codebox" hidden>
        <label class="f">Вставьте ссылку или код со второго телефона</label>
        <input class="in" id="s-key" placeholder="https://…#join=…">
        <div class="btns"><button class="btn" id="s-join2">Подключиться</button></div>
      </div>`}
    ${firebaseConfig ? '' : '<p style="font-size:13px">⚠️ Firebase ещё не настроен — данные будут храниться только на этом телефоне.</p>'}
  </div>`;
  const getName = () => { const n = $('#s-name').value.trim(); if (!n) { toast('Введите имя'); return null; } return n; };
  const finish = async (hh, seed) => {
    const n = getName(); if (!n) return;
    S.name = n; S.hh = hh;
    localStorage.setItem('gk_name', n); localStorage.setItem('gk_hh', hh);
    $('#tabs').style.display = '';
    await start(seed);
  };
  if (joinKey) $('#s-join').onclick = () => finish(joinKey, false);
  else {
    $('#s-new').onclick = () => finish(randomKey(), true);
    $('#s-code').onclick = () => { $('#s-codebox').hidden = false; $('#s-key').focus(); };
    $('#s-join2').onclick = () => {
      const v = $('#s-key').value.trim();
      const k = keyFrom(v);
      if (!k) return toast('Не похоже на ссылку или код');
      finish(k, false);
    };
  }
}

async function start(seed) {
  $('#view').innerHTML = '<div class="loading">Подключение…</div>';
  try {
    api = firebaseConfig ? await firebaseBackend(firebaseConfig, S.hh) : localBackend(S.hh);
  } catch (e) {
    console.error(e);
    $('#view').innerHTML = `<div class="alert bad"><b>Не удалось подключиться</b>${esc(e.code || e.message)}<br>Проверьте интернет и настройки Firebase.</div>
      <button class="btn wide" data-act-reload onclick="location.reload()">Попробовать снова</button>`;
    S.sync = { cls: 'err', text: 'нет связи' }; $('#sync').textContent = S.sync.text; $('#sync').className = 'err';
    return;
  }
  if (seed) for (const m of DEFAULT_MEDS) run(api.saveMed(m));

  let mMeta = {}, eMeta = {};
  const updSync = () => {
    if (api.mode === 'local') S.sync = { cls: 'local', text: 'только на этом телефоне' };
    else if (mMeta.hasPendingWrites || eMeta.hasPendingWrites) S.sync = { cls: 'pending', text: 'ждёт отправки…' };
    else if (eMeta.fromCache) S.sync = { cls: 'pending', text: 'нет сети — данные сохранены' };
    else S.sync = { cls: 'ok', text: 'синхронизировано' };
  };
  const onErr = e => { console.error(e); S.sync = { cls: 'err', text: 'ошибка: ' + (e.code || e.message) }; render(); };
  api.watchMeds((list, meta) => { S.meds = list; S.medsLoaded = true; mMeta = meta || {}; updSync(); render(); }, onErr);
  api.watchEvents(addDays(todayStr(), -60), (list, meta) => { S.events = list; S.eventsLoaded = true; eMeta = meta || {}; updSync(); render(); }, onErr);
  let remSeeded = false;
  api.watchReminders((list, meta) => {
    S.reminders = list; render();
    if (!remSeeded && !(meta && meta.fromCache)) {
      remSeeded = true;
      for (const r of DEFAULT_REMINDERS)
        if (!list.some(x => x.id === r.id)) run(api.saveReminder({ ...r, done: false, deleted: false, by: '' }));
    }
  }, onErr);
  setInterval(() => { if ($('#sheet-wrap').hidden) render(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#sheet-wrap').hidden) render(); });
}

function boot() {
  const m = location.hash.match(/join=([A-Za-z0-9_-]{16,})/);
  if (m) history.replaceState(null, '', location.pathname);
  if (m && m[1] !== S.hh) return showSetup(m[1]);
  if (!S.hh || !S.name) return showSetup(null);
  start(false);
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
