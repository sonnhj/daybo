import { getAllDays, putDay, deleteDay, putDays } from './db.js';
import { PALETTE, loadImage, loadSrc, resize, extractColor, cropThumb } from './image.js';

// ---------- 기본 ----------
const KINDS = [
  { id: 'book', label: '책', color: '#c98a6b' },
  { id: 'video', label: '영상', color: '#6f8fb8' },
  { id: 'show', label: '공연', color: '#b8798f' },
  { id: 'exhibit', label: '전시', color: '#7aa896' },
  { id: 'etc', label: '기타', color: '#a39a8c' },
];
// 예전 '영화'·'드라마' 기록은 '영상'으로 본다
const normKind = id => (id === 'movie' || id === 'drama') ? 'video' : id;
const kindOf = id => KINDS.find(k => k.id === normKind(id)) || KINDS[KINDS.length - 1];
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
// 아이콘: Lucide (ISC 라이선스)
const svg = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  left: svg('<path d="m15 18-6-6 6-6"/>'),
  right: svg('<path d="m9 18 6-6-6-6"/>'),
  plus: svg('<path d="M5 12h14"/><path d="M12 5v14"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  x: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  pen: svg('<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>'),
  star: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/></svg>',
  image: svg('<path d="M16 5h6"/><path d="M19 2v6"/><path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/><circle cx="9" cy="9" r="2"/>'),
};
const MAX_TEXT = 200;

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const uid = () => Math.random().toString(36).slice(2, 10);

function todayKey() {
  const t = new Date();
  return keyOf(t.getFullYear(), t.getMonth(), t.getDate());
}
function dateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const w = WEEK[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 ${w}요일`;
}

const state = {
  year: new Date().getFullYear(),
  days: new Map(),
};

// ---------- 하루 기록 다루기 ----------
function featuredItem(day) {
  if (!day?.items?.length) return null;
  return day.items.find(i => i.id === day.featured) || day.items[day.items.length - 1];
}
function cellColor(day) {
  const f = featuredItem(day);
  return (f && f.color) || day.color || null;
}
function isEmpty(day) {
  return !day.text.trim() && !day.color && !day.photo && day.items.length === 0 && !day.link && !day.tripName;
}

// ---------- 기간(여행): 하루마다 '전날과 이어짐'(link) 표시, 이름은 첫날에 ----------
const dayAt = k => (draft && k === draft.date) ? draft : state.days.get(k);
function tripInfo(key) {
  let start = key, n = 0;
  while (dayAt(start)?.link && n++ < 400) start = shiftDate(start, -1);
  let end = key; n = 0;
  while (dayAt(shiftDate(end, 1))?.link && n++ < 400) end = shiftDate(end, 1);
  if (start === end) return null;
  let index = 1, k = start;
  while (k !== key) { k = shiftDate(k, 1); index++; }
  let len = index; k = key;
  while (k !== end) { k = shiftDate(k, 1); len++; }
  return { start, end, index, len, name: dayAt(start)?.tripName || '' };
}
const inTrip = key => !!(dayAt(key)?.link || dayAt(shiftDate(key, 1))?.link);

// 오늘 기록이 있으면 '이어 쓰기' + 오늘 칸 모습(사진·색·표지)을 작게
let penIcon = null;
function renderTodayBtn() {
  const icon = $('#todayIcon');
  if (penIcon === null) penIcon = icon.innerHTML;
  const day = state.days.get(todayKey());
  const done = !!day && !isEmpty(day);
  $('#todayLabel').textContent = done ? '이어 쓰기' : '오늘 기록하기';
  const cover = day?.items?.find(i => i.id === day.featured)?.cover || day?.items?.find(i => i.cover)?.cover;
  const img = done && (day.thumb || day.photo || (!day.color && cover));
  icon.className = done && (img || day.color) ? 'is-day' : '';
  icon.style.background = done && !img && day.color ? day.color : '';
  icon.innerHTML = img ? `<img src="${img}" alt="">` : done && day.color ? '' : penIcon;
}

// ---------- 연력 그리기 ----------
function renderBoard() {
  $('#yearTitle').textContent = state.year;
  $('#todayDate').textContent = dateLabel(todayKey());
  renderTodayBtn();
  const today = todayKey();
  const [ty, tm] = today.split('-').map(Number);
  const board = $('#board');
  const frag = document.createDocumentFragment();

  for (let m = 0; m < 12; m++) {
    const col = document.createElement('div');
    col.className = 'month';
    const label = document.createElement('div');
    label.className = 'month-label' + (state.year === ty && m === tm - 1 ? ' current' : '');
    label.textContent = m + 1;
    col.appendChild(label);

    let filledCount = 0, tripBox = null;
    const total = daysIn(state.year, m);
    for (let d = 1; d <= total; d++) {
      const key = keyOf(state.year, m, d);
      const day = state.days.get(key);
      const cell = document.createElement('button');
      cell.className = 'cell';
      cell.dataset.key = key;
      cell.setAttribute('aria-label', `${m + 1}월 ${d}일`);
      if (key < today) cell.classList.add('past');
      else if (key > today) cell.classList.add('future');
      else cell.classList.add('today');

      if (day) {
        const look = lookOf(day);
        if (look || day.text.trim()) filledCount++;
        // 표지를 고른 날만 칸이 길어지고, 사진·색을 고르면 보통 칸
        const f = look === 'cover' ? featuredItem(day) : null;
        if (!look && day.text.trim()) cell.classList.add('written-only');
        else if (!f && look === 'color') {
          cell.classList.add('filled');
          cell.style.backgroundColor = day.color;
        } else if (!f && look === 'photo') {
          cell.classList.add('filled', 'photo');
          cell.style.backgroundColor = day.color || 'var(--line)';
          if (day.thumb) cell.style.backgroundImage = `url(${day.thumb})`;
        }
        if (f) {
          cell.classList.add('tall', 'filled');
          cell.innerHTML = coverHTML(f, 'cover');
          if (day.items.length > 1) cell.insertAdjacentHTML('beforeend', `<span class="count">${day.items.length}</span>`);
        }
      }
      if (inTrip(key)) {
        if (!tripBox || !day?.link) { tripBox = document.createElement('div'); tripBox.className = 'trip'; col.appendChild(tripBox); }
        tripBox.appendChild(cell);
      } else { tripBox = null; col.appendChild(cell); }
    }
    if (filledCount === total) {
      const done = document.createElement('div');
      done.className = 'month-done';
      done.title = '이 달 완성';
      col.appendChild(done);
    }
    frag.appendChild(col);
  }
  board.replaceChildren(frag);
  renderBackupNotice();
  renderPage();
}

function coverHTML(item, cls) {
  if (item.cover) return `<img class="${cls}" src="${item.cover}" alt="">`;
  const k = kindOf(item.kind);
  // 표지 사진이 없으면 글자 없이 책등 띠만 있는 표지를 그린다 (종류는 색으로 구분)
  return `<span class="${cls} gen" style="background:${item.color || k.color}"><i class="band"></i></span>`;
}

$('#board').addEventListener('click', e => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  const key = cell.dataset.key;
  if (key > todayKey()) { toast('아직 오지 않은 날이에요'); return; }
  openView(key);
});
$('#todayBtn').addEventListener('click', () => openEditor(todayKey()));

// ---------- 메인 3쪽: 달력 · 감상 · 기간 (옆으로 밀거나 점을 눌러 이동) ----------
state.page = 0;
const PAGE_NAMES = ['달력', '감상', '기간'];
function yearKeys() {
  const out = [];
  for (let m = 0; m < 12; m++) for (let d = 1; d <= daysIn(state.year, m); d++) out.push(keyOf(state.year, m, d));
  return out;
}
function tileHTML(day) {
  if (!day) return '<i class="t-empty"></i>';
  const look = lookOf(day);
  if (look === 'cover') return `<i>${coverHTML(featuredItem(day), 't-img')}</i>`;
  if (look === 'photo') return `<i style="background:${day.color || '#e6e6ea'}${day.thumb ? `;background-image:url(${day.thumb})` : ''}" class="t-photo"></i>`;
  if (look === 'color') return `<i style="background:${day.color}"></i>`;
  return '<i class="t-empty"></i>';
}
function renderCovers() {
  const byMonth = Array.from({ length: 12 }, () => []);
  for (const k of yearKeys()) {
    const day = state.days.get(k);
    if (day?.items?.length) day.items.forEach(it => byMonth[Number(k.slice(5, 7)) - 1].push([k, it]));
  }
  let html = '';
  for (let m = 11; m >= 0; m--) {
    if (!byMonth[m].length) continue;
    html += `<div class="pg-h"><span>${m + 1}월</span><span>${byMonth[m].length}</span></div>
      <div class="pg-grid">${byMonth[m].map(([k, it]) => `<button class="pg-cv" data-key="${k}" aria-label="${esc(it.title)}">${coverHTML(it, 'pg-img')}</button>`).join('')}</div>`;
  }
  $('#pageCovers').innerHTML = html || `<div class="pg-empty">${state.year}년 감상이 아직 없어요</div>`;
}
function renderTrips() {
  const trips = [];
  for (const k of yearKeys()) {
    if (!inTrip(k) || dayAt(k)?.link) continue;   // 기간 첫날만
    const t = tripInfo(k);
    if (t) trips.push(t);
  }
  trips.reverse();
  const md = k => `${Number(k.slice(5, 7))}월 ${Number(k.slice(8))}일`;
  const range = t => t.start.slice(0, 7) === t.end.slice(0, 7) ? `${md(t.start)} – ${Number(t.end.slice(8))}일` : `${md(t.start)} – ${md(t.end)}`;
  $('#pageTrips').innerHTML = trips.map(t => {
    const keys = []; let k = t.start;
    for (let i = 0; i < t.len; i++) { keys.push(k); k = shiftDate(k, 1); }
    return `<button class="pg-trip" data-key="${t.start}">
      <b>${esc(t.name || '이름 없는 기간')}</b><small>${range(t)} · ${t.len}일</small>
      <span class="pg-strip">${keys.map(x => tileHTML(state.days.get(x))).join('')}</span>
    </button>`;
  }).join('') || `<div class="pg-empty">${state.year}년 기간이 아직 없어요<small>여행 둘째 날부터 하루 기록에서 '전날과 이어짐'을 켜 보세요</small></div>`;
}
function renderPage(dir = 0) {
  const p = state.page;
  $('#board').classList.toggle('hidden', p !== 0);
  $('#pageCovers').classList.toggle('hidden', p !== 1);
  $('#pageTrips').classList.toggle('hidden', p !== 2);
  if (p === 1) renderCovers();
  if (p === 2) renderTrips();
  document.querySelectorAll('#pager button').forEach(b => b.classList.toggle('on', Number(b.dataset.p) === p));
  if (dir) {
    const el = [$('#board'), $('#pageCovers'), $('#pageTrips')][p];
    el.classList.remove('from-r', 'from-l'); void el.offsetWidth;
    el.classList.add(dir > 0 ? 'from-r' : 'from-l');
  }
}
function goPage(p) {
  if (p < 0 || p > 2 || p === state.page) return;
  const dir = p > state.page ? 1 : -1;
  state.page = p;
  window.scrollTo(0, 0);
  renderPage(dir);
}
$('#pager').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) goPage(Number(b.dataset.p)); });
$('#pageCovers').addEventListener('click', e => { const b = e.target.closest('[data-key]'); if (b) openView(b.dataset.key); });
$('#pageTrips').addEventListener('click', e => { const b = e.target.closest('[data-key]'); if (b) openView(b.dataset.key); });
// 옆으로 밀기: 처음 10px 움직인 방향으로 가로/세로를 정하고, 가로일 때만 손가락을 따라 살짝 움직임.
// 가로로 스크롤되는 줄(표지·색 줄) 안에서 시작한 손짓은 넘기기로 보지 않음.
function swipe(el, getTarget, onSwipe, canGo = () => true) {
  let sx = 0, sy = 0, axis = null, live = false, tg = null;
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  const back = () => { if (!tg) return; tg.style.transition = `transform .25s ${ease}, opacity .25s`; tg.style.transform = ''; tg.style.opacity = ''; };
  el.addEventListener('touchstart', e => {
    live = e.touches.length === 1 && (el !== document.body || !e.target.closest('#sheet, #overlay')) && !e.target.closest('.m-shelf, .swatches, .looks, .shelf, input, textarea');
    if (!live) return;
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; axis = null;
    tg = getTarget(); if (tg) tg.style.transition = 'none';
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!live) return;
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (!axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (axis !== 'x') return;
    e.preventDefault();
    if (!tg) return;
    // 넘어갈 수 있으면 손가락을 그대로 따라가고, 끝이면 고무줄처럼 조금만
    const ok = canGo(dx < 0 ? 1 : -1);
    const x = ok ? dx : dx * 0.15;
    tg.style.transform = `translateX(${x}px)`;
    tg.style.opacity = ok ? String(1 - Math.min(Math.abs(dx) / 500, 0.4)) : '';
  }, { passive: false });
  el.addEventListener('touchend', e => {
    if (!live) return; live = false;
    const dx = e.changedTouches[0].clientX - sx, d = dx < 0 ? 1 : -1;
    if (axis !== 'x' || Math.abs(dx) < 50 || !canGo(d)) return back();
    if (!tg) return onSwipe(d);
    // 손을 뗀 방향으로 마저 빠져나간 뒤 새 화면이 반대편에서 들어옴
    const t = tg;
    t.style.transition = 'transform .14s ease-in, opacity .14s ease-in';
    t.style.transform = `translateX(${-d * innerWidth * 0.5}px)`;
    t.style.opacity = '0';
    setTimeout(() => { t.style.transition = 'none'; t.style.transform = ''; t.style.opacity = ''; onSwipe(d); }, 140);
  }, { passive: true });
  el.addEventListener('touchcancel', () => { live = false; back(); }, { passive: true });
}
swipe(document.body,
  () => state.page === 0 ? $('#board') : $(state.page === 1 ? '#pageCovers' : '#pageTrips'),
  d => goPage(state.page + d),
  d => { const p = state.page + d; return p >= 0 && p <= 2; });

$('#prevYear').addEventListener('click', () => { state.year--; renderBoard(); });
$('#nextYear').addEventListener('click', () => { state.year++; renderBoard(); });
$('#menuBtn').addEventListener('click', openMenu);

// ---------- 시트 공통 ----------
// 지난 날 보기에서 옆으로 밀어 전날·다음 날 (시트가 보기 화면일 때만)
let viewKey = null;
swipe($('#sheet'),
  () => $('#sheet').classList.contains('m-view') ? $('#sheet .m-body') : null,
  d => { if ($('#sheet').classList.contains('m-view') && viewKey) moveView(viewKey, d); },
  d => !!viewKey && $('#sheet').classList.contains('m-view') && shiftDate(viewKey, d) <= todayKey());
let onSheetClose = null;
function showSheet(html, onClose) {
  $('#sheet').className = 'sheet';
  $('#sheet').innerHTML = `<div class="grabber"></div>${html}`;
  $('#sheet').classList.remove('hidden');
  $('#overlay').classList.remove('hidden');
  $('#sheet').scrollTop = 0;
  onSheetClose = onClose || null;
  document.body.style.overflow = 'hidden';
}
function hideSheet() {
  draft = null;
  $('#sheet').classList.add('hidden');
  $('#sheet').classList.remove('tall-sheet', 'm', 'm-view');
  $('#sheet').ontouchstart = $('#sheet').ontouchend = null;
  $('#overlay').classList.add('hidden');
  $('#sheet').innerHTML = '';
  onSheetClose = null;
  document.body.style.overflow = '';
}
function requestClose() {
  if (onSheetClose && onSheetClose() === false) return;
  hideSheet();
}
$('#overlay').addEventListener('click', requestClose);

// 앱 안에서 그리는 확인 창. 고른 버튼의 값을 돌려준다 (바깥을 누르면 null)
function ask(message, buttons) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="dialog" role="alertdialog"><p>${esc(message)}</p>
      <div class="dialog-btns">${buttons.map((b, i) => `<button class="${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const done = v => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-i]');
      if (b) done(buttons[Number(b.dataset.i)].value);
      else if (e.target === wrap) done(null);
    });
    ($('.phone') || document.body).appendChild(wrap);
  });
}

let toastTimer = null;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 1800);
}

// ---------- 보기 (칸을 누르면 항상 이 화면부터) ----------
function openView(key, askDelete = false, dir = 0) {
  draft = null;
  const day = state.days.get(key);
  const isToday = key === todayKey();
  let body;
  if (!day) {
    body = `<div class="m-empty"><button class="m-chip k big" data-act="edit">${ICON.pen}기록하기</button></div>`;
  } else {
    const hero = day.photo
      ? `<div class="m-hero"><img src="${day.photo}" style="${dayPhotoStyle(day)}" alt=""></div>`
      : day.color && !day.items.length ? `<div class="m-hero color" style="background:${day.color}"></div>` : '';
    const text = day.text ? `<div class="m-card m-text">${esc(day.text)}</div>` : '';
    const items = day.items.length ? `<div class="m-label">감상</div><div class="m-list">${day.items.map(viewRowHTML).join('')}</div>` : '';
    const t = tripInfo(key);
    const tag = t ? `<div class="m-ttag"><i></i>${esc(t.name || '기간')} · ${t.index}일째</div>` : '';
    body = tag + hero + text + items;
  }
  showSheet(`
    <div class="m-top">
      <button class="m-circle" data-act="close" aria-label="닫기">${ICON.x}</button>
      ${day ? `<div class="m-top-r"><button class="m-chip" data-act="ask-delete">지우기</button><button class="m-chip" data-act="edit">수정</button></div>` : ''}
    </div>
    ${askDelete ? `
      <div class="m-confirm">
        <span>이 날 기록을 모두 지울까요?</span>
        <button class="m-chip" data-act="cancel-delete">취소</button>
        <button class="m-chip k" data-act="do-delete">지우기</button>
      </div>` : ''}
    <div class="m-body">${body}</div>
    <div class="m-datebar">
      <button class="m-circle" data-act="vprev" aria-label="전날">${ICON.left}</button>
      <b>${dateLabel(key)}</b>
      <button class="m-circle" data-act="vnext" aria-label="다음 날" ${isToday ? 'disabled' : ''}>${ICON.right}</button>
    </div>
  `);
  $('#sheet').classList.add('m', 'm-view');
  if (dir) $('#sheet .m-body').classList.add(dir > 0 ? 'from-r' : 'from-l');
  viewKey = key;
  $('#sheet').onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    if (act === 'close') hideSheet();
    if (act === 'edit') openEditor(key);
    if (act === 'vprev' || act === 'vnext') moveView(key, act === 'vprev' ? -1 : 1);
    if (act === 'ask-delete') openView(key, true);
    if (act === 'cancel-delete') openView(key);
    if (act === 'do-delete') {
      await deleteDay(key);
      state.days.delete(key);
      renderBoard();
      openView(key);
      toast('지웠어요');
    }
  };
}

function moveView(key, delta) {
  const k = shiftDate(key, delta);
  if (k > todayKey()) return;
  if (Number(k.slice(0, 4)) !== state.year) { state.year = Number(k.slice(0, 4)); renderBoard(); }
  openView(k, false, delta);
}

function viewRowHTML(item) {
  const k = kindOf(item.kind);
  const stars = item.rating ? ' · ' + '★'.repeat(item.rating) : '';
  return `
    <div class="m-row">
      ${coverHTML(item, 'm-thumb')}
      <div class="m-row-t"><b>${esc(item.title)}</b><small>${item.kind ? k.label : '기타'}${stars}</small>${item.memo ? `<span>${esc(item.memo)}</span>` : ''}</div>
    </div>`;
}

// ---------- 기록하기 ----------
let draft = null;
let original = '';
let sub = null;   // null: 기본 화면, 'crop': 사진 위치 맞추기, 'item': 본 것 추가·수정
let form = null;  // 본 것 입력 중인 내용
let formOriginal = '';
// 감상 추가·수정 중 적은 게 있으면 묻고 돌아가기
function leaveForm() {
  const back = () => { form = null; sub = null; renderEditor(); };
  if (form && JSON.stringify(form) !== formOriginal) {
    ask(form.id ? '고친 내용을 저장하지 않고 돌아갈까요?' : '추가하지 않고 돌아갈까요?', [{ label: '취소', value: false }, { label: '돌아가기', value: true, cls: 'strong' }])
      .then(ok => { if (ok) back(); });
  } else back();
}
let crop = null;  // 위치 맞추는 중인 값
let delArmed = false;
let moreOpen = false;

function blankDay(key) {
  return { date: key, text: '', color: null, photo: null, photoPos: null, thumb: null, items: [], featured: null, cellLook: null, link: false, tripName: null, updatedAt: null };
}
const posCSS = day => `${day.photoPos?.x ?? 50}% ${day.photoPos?.y ?? 50}%`;
// 사진 보일 부분: 위치(object-position) + 확대(scale, 위치를 기준으로)
const photoStyle = (pos, zoom) => {
  const p = `${pos?.x ?? 50}% ${pos?.y ?? 50}%`;
  return `object-position:${p};transform-origin:${p};transform:scale(${zoom || 1})`;
};
const dayPhotoStyle = day => photoStyle(day.photoPos, day.photoZoom);
let tripNameEdit = null;  // 기간 이름을 고치는 중이면 그 값
const isDirty = () => draft && (JSON.stringify(draft) !== original || tripNameEdit !== null);

// 연력 칸에 보일 것: 'cover' | 'photo' | 'color' | null
// 고른 것이 있으면 그것, 없으면 표지 → 사진 → 색 순서
function lookOf(day) {
  const f = featuredItem(day);
  const ok = { cover: !!f, photo: !!day.photo, color: !!day.color };
  if (day.cellLook && ok[day.cellLook]) return day.cellLook;
  return f ? 'cover' : day.photo ? 'photo' : day.color ? 'color' : null;
}

function loadDraft(key) {
  const existing = state.days.get(key);
  draft = existing ? { ...blankDay(key), ...structuredClone(existing) } : blankDay(key);
  original = JSON.stringify(draft);
  sub = null; form = null; crop = null; delArmed = false; moreOpen = false; tripNameEdit = null;
}

function openEditor(key) {
  $('#sheet').onclick = null;
  $('#sheet').ontouchstart = $('#sheet').ontouchend = null;
  const existing = state.days.get(key);
  loadDraft(key);
  showSheet('', () => {
    if (sub === 'item') { leaveForm(); return false; }
    if (sub) { sub = null; form = null; crop = null; renderEditor(); return false; }
    if (isDirty()) {
      ask('저장하지 않고 닫을까요?', [{ label: '취소', value: false }, { label: '닫기', value: true, cls: 'strong' }])
        .then(ok => { if (ok) hideSheet(); });
      return false;
    }
  });
  $('#sheet').classList.add('m');
  renderEditor();
  if (!existing) setTimeout(() => $('#text')?.focus(), 250);
}

function renderEditor() {
  if (sub === 'crop') return renderCrop();
  if (sub === 'item') return renderItemForm();
  const f = featuredItem(draft);
  const look = lookOf(draft);
  const many = draft.items.length > 1;

  // 감상 표지들 · 사진 · 색 6개를 같은 크기 칸으로 한 줄에
  const tiles = [];
  draft.items.forEach(it => tiles.push(`<button class="sw img ${look === 'cover' && f?.id === it.id ? 'on' : ''}" data-act="pick-cover" data-id="${it.id}" aria-label="${esc(it.title)} 표지">${coverHTML(it, 'mini')}<span class="tag">${ICON.star}</span></button>`));
  tiles.push(draft.photo
    ? `<button class="sw img ${look === 'photo' ? 'on' : ''}" data-act="pick-photo" aria-label="사진"><img src="${draft.photo}" style="${dayPhotoStyle(draft)}" alt=""><span class="tag">${ICON.image}</span></button>`
    : `<button class="sw add" data-act="photo" aria-label="사진 올리기">${ICON.image}</button>`);
  PALETTE.forEach(c => tiles.push(`<button class="sw ${look === 'color' && draft.color === c ? 'on' : ''}" data-act="color" data-color="${c}" style="--c:${c}" aria-label="색"></button>`));
  const lookHint = look === 'photo' && draft.photo ? '<p class="m-hint">사진 · 한 번 더 누르면 위치 조정이나 다른 사진으로 바꾸기</p>' : '';

  const cards = draft.items.map(it => `
    <button class="m-bk" data-act="edit-item" data-id="${it.id}">
      ${coverHTML(it, 'm-cv')}
      <span>${esc(it.title)}</span>
    </button>`).join('');
  const isToday = draft.date === todayKey();
  const trip = tripInfo(draft.date);

  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="m-nav">
      <button class="m-circle" data-act="cancel" aria-label="닫기">${ICON.x}</button>
      <div class="m-title">${dateLabel(draft.date)}</div>
      <button class="m-chip k" data-act="save">저장</button>
    </div>
    <div class="m-label">달력 칸</div>
    <div class="m-card m-looks"><div class="swatches" style="--n:${tiles.length}">${tiles.join('')}</div>${lookHint}</div>
    <div class="m-label">기간</div>
    <div class="m-card m-trip">
      <button class="m-switchrow" data-act="link" role="switch" aria-checked="${!!draft.link}"><span>전날과 이어짐</span><i class="m-switch ${draft.link ? 'on' : ''}"></i></button>
      ${trip ? `<div class="m-tripname"><input id="tripName" maxlength="20" placeholder="기간 이름" value="${esc(tripNameEdit ?? trip.name)}"><span>${trip.index}일째</span></div>` : ''}
    </div>
    <div class="m-label">감상</div>
    <div class="m-card m-shelf">
      ${cards}
      <button class="m-bk add" data-act="open-form" aria-label="감상 추가"><span class="m-cv">${ICON.plus}</span><span>추가</span></button>
    </div>
    <div class="m-label m-label-row"><span>${isToday ? '오늘 하루' : '하루'}</span><span id="counter">${draft.text.length}/${MAX_TEXT}</span></div>
    <textarea id="text" class="m-card m-write" maxlength="${MAX_TEXT}" placeholder="${isToday ? '오늘 하루는 어땠어요?' : '이 날은 어땠어요?'}">${esc(draft.text)}</textarea>
  `;
  $('#tripName')?.addEventListener('input', e => { tripNameEdit = e.target.value; });
  $('#text').addEventListener('input', e => {
    draft.text = e.target.value;
    $('#counter').textContent = `${draft.text.length}/${MAX_TEXT}`;
  });
}

// 사진 위치 맞추기: 연력 칸과 같은 비율의 틀에서 끌어서 맞춘다
function renderCrop() {
  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="m-nav">
      <button class="m-circle" data-act="crop-cancel" aria-label="돌아가기">${ICON.left}</button>
      <div class="m-title">사진 위치<small>${dateLabel(draft.date)}</small></div>
      <button class="m-chip k" data-act="crop-done">완료</button>
    </div>
    <div class="crop-frame" id="pv"><img id="pvImg" src="${draft.photo}" style="${photoStyle(crop, crop.z)}" alt="" draggable="false"></div>
    <div class="look-note center">끌어서 위치 · 두 손가락으로 확대</div>
    <div class="crop-actions">
      <button class="chip-btn" data-act="photo">다른 사진으로 바꾸기</button>
      <button class="chip-btn" data-act="remove-photo">사진 빼기</button>
    </div>`;
  setupPan();
}

function setupPan() {
  const box = $('#pv'), img = $('#pvImg');
  if (!box || !img) return;
  const pts = new Map();
  let start = null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const apply = () => { img.style.cssText = photoStyle(crop, crop.z); };
  const begin = () => {
    const r = box.getBoundingClientRect();
    const s0 = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const [a, b] = [...pts.values()];
    start = {
      pos: { ...crop }, a: { ...a }, w: r.width, h: r.height, s0,
      dist: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
      mid: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { ...a },
    };
  };
  box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin(); });
  box.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a, b] = [...pts.values()];
    const z = b && start.dist ? clamp(start.pos.z * Math.hypot(a.x - b.x, a.y - b.y) / start.dist, 1, 3) : start.pos.z;
    const cur = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    const dx = cur.x - start.mid.x, dy = cur.y - start.mid.y;
    // 확대된 사진이 틀보다 넘치는 만큼이 움직일 수 있는 범위
    const overX = img.naturalWidth * start.s0 * z - start.w;
    const overY = img.naturalHeight * start.s0 * z - start.h;
    crop = {
      x: overX > 1 ? clamp(start.pos.x - (dx / overX) * 100, 0, 100) : 50,
      y: overY > 1 ? clamp(start.pos.y - (dy / overY) * 100, 0, 100) : 50,
      z,
    };
    apply();
  });
  const end = e => { pts.delete(e.pointerId); if (pts.size) begin(); else start = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
}

// 감상 추가·수정: 같은 시트 안에서 넘어간다
function renderItemForm() {
  const editing = !!form.id;
  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="m-nav">
      <button class="m-circle" data-act="close-form" aria-label="돌아가기">${ICON.left}</button>
      <div class="m-title">${editing ? '감상' : '감상 추가'}<small>${dateLabel(draft.date)}</small></div>
      <button class="m-chip k ${form.title.trim() ? '' : 'dim'}" id="itemDone" data-act="item-done">${editing ? '완료' : '추가'}</button>
    </div>
    <div class="m-form">
      <button class="m-cover" data-act="cover">${form.cover ? `<img src="${form.cover}" alt="">` : `<span>${ICON.image}표지 넣기</span>`}</button>
      <div class="m-fields">
        <input type="text" id="itemTitle" class="m-input" placeholder="제목" value="${esc(form.title)}" maxlength="80">
        <div class="m-seg">
          ${KINDS.map(k => `<button class="${form.kind === k.id ? 'on' : ''}" data-act="kind" data-kind="${k.id}">${k.label}</button>`).join('')}
        </div>
        <div class="m-stars">
          ${[1, 2, 3, 4, 5].map(n => `<button class="${form.rating >= n ? 'on' : ''}" data-act="rate" data-n="${n}" aria-label="별 ${n}개">${ICON.star}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="m-label m-label-row"><span>한 줄 감상</span><span id="memoCount">${(form.memo || '').length}/100</span></div>
    <textarea id="itemMemo" class="m-card m-memo" rows="2" placeholder="어땠어요?" maxlength="100">${esc(form.memo)}</textarea>
    ${editing ? `<button class="m-rowbtn ${form.delArmed ? 'armed' : ''}" data-act="remove-item">${form.delArmed ? '한 번 더 눌러서 지우기' : '이 감상 지우기'}</button>` : ''}
  `;
  $('#itemTitle').addEventListener('input', e => {
    form.title = e.target.value;
    $('#itemDone').classList.toggle('dim', !form.title.trim());
  });
  $('#itemMemo').addEventListener('input', e => { form.memo = e.target.value; $('#memoCount').textContent = `${form.memo.length}/100`; });
  if (!editing) setTimeout(() => $('#itemTitle')?.focus(), 50);
}

async function goToDate(key) {
  if (!draft || key === draft.date) return;
  if (key > todayKey()) { toast('아직 오지 않은 날이에요'); renderEditor(); return; }
  if (isDirty()) {
    const choice = await ask('바꾼 내용을 저장할까요?', [{ label: '저장 안 함', value: 'skip' }, { label: '저장', value: 'save', cls: 'strong' }]);
    if (!choice) { renderEditor(); return; }
    if (choice === 'save' && !(await persist())) return;
  }
  state.year = Number(key.slice(0, 4));
  renderBoard();
  loadDraft(key);
  renderEditor();
}

function shiftDate(key, delta) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(y, m - 1, d + delta);
  return keyOf(t.getFullYear(), t.getMonth(), t.getDate());
}

function openCrop() {
  crop = { x: 50, y: 50, ...(draft.photoPos || {}), z: draft.photoZoom || 1 };
  sub = 'crop';
  renderEditor();
}

$('#sheet').addEventListener('click', async e => {
  if (!draft) return; // 기록하기 시트가 아닐 때
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act !== 'delete-day') delArmed = false;
  if (act !== 'delete-day' && act !== 'more') moreOpen = false;
  switch (act) {
    case 'cancel': requestClose(); break;
    case 'save': await saveDraft(); break;

    // 연력 칸
    case 'link': draft.link = !draft.link; renderEditor(); break;
    case 'pick-cover': draft.featured = btn.dataset.id || draft.featured; draft.cellLook = 'cover'; renderEditor(); break;
    case 'pick-photo':
      if (lookOf(draft) === 'photo') openCrop();
      else { draft.cellLook = 'photo'; renderEditor(); }
      break;
    case 'color':
      if (lookOf(draft) === 'color' && draft.color === btn.dataset.color) { draft.color = null; draft.cellLook = null; }
      else { draft.color = btn.dataset.color; draft.cellLook = 'color'; }
      renderEditor(); break;
    case 'photo': $('#photoInput').click(); break;
    case 'crop-cancel': sub = null; crop = null; renderEditor(); break;
    case 'crop-done': draft.photoPos = { x: crop.x, y: crop.y }; draft.photoZoom = crop.z > 1.01 ? crop.z : null; sub = null; crop = null; renderEditor(); break;
    case 'remove-photo':
      draft.photo = null; draft.photoPos = null; draft.photoZoom = null; draft.thumb = null;
      if (draft.cellLook === 'photo') draft.cellLook = null;
      sub = null; crop = null; renderEditor(); break;

    // 본 것
    case 'open-form': form = { id: null, kind: null, title: '', cover: null, color: null, rating: 0, memo: '' }; formOriginal = JSON.stringify(form); sub = 'item'; renderEditor(); break;
    case 'edit-item': {
      const it = draft.items.find(i => i.id === btn.dataset.id);
      if (!it) return;
      form = { ...it, kind: it.kind ? normKind(it.kind) : null };
      formOriginal = JSON.stringify(form);
      sub = 'item'; renderEditor(); break;
    }
    case 'close-form': leaveForm(); break;
    case 'kind': form.kind = form.kind === btn.dataset.kind ? null : btn.dataset.kind; renderEditor(); break;
    case 'rate': { const n = Number(btn.dataset.n); form.rating = form.rating === n ? 0 : n; renderEditor(); break; }
    case 'cover': $('#coverInput').click(); break;
    case 'feature': draft.featured = form.id; renderEditor(); break;
    case 'item-done': {
      if (!form.title.trim()) { toast('제목을 적어 주세요'); $('#itemTitle')?.focus(); return; }
      const kind = form.kind || null;
      const item = { id: form.id || uid(), kind, title: form.title.trim(), cover: form.cover, color: form.color || kindOf(kind).color, rating: form.rating, memo: (form.memo || '').trim() };
      const i = draft.items.findIndex(x => x.id === item.id);
      if (i >= 0) draft.items[i] = item;
      else {
        if (!draft.items.length) draft.cellLook = 'cover'; // 처음 본 것을 추가하면 칸은 표지로
        draft.items.push(item); draft.featured = item.id; // 새로 추가한 것이 칸에 보인다
      }
      form = null; sub = null; renderEditor(); break;
    }
    case 'remove-item':
      if (!form.delArmed) { form.delArmed = true; renderEditor(); return; }
      draft.items = draft.items.filter(i => i.id !== form.id);
      if (draft.featured === form.id) draft.featured = draft.items.at(-1)?.id || null;
      form = null; sub = null; renderEditor(); break;

    case 'delete-day':
      if (!delArmed) { delArmed = true; renderEditor(); return; }
      await deleteDay(draft.date);
      state.days.delete(draft.date);
      draft = null;
      hideSheet();
      renderBoard();
      toast('지웠어요');
      break;
  }
});

$('#photoInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !draft) return;
  try {
    const img = await loadImage(file);
    draft.photo = resize(img, 900, 0.8);
    draft.photoPos = { x: 50, y: 50 };
    draft.photoZoom = null;
    draft.cellLook = 'photo';
    if (!draft.color) draft.color = extractColor(img);
    openCrop(); // 올리자마자 보일 부분을 맞춘다
  } catch (err) { toast(err.message); }
});

$('#coverInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !form) return;
  try {
    const img = await loadImage(file);
    form.cover = resize(img, 360, 0.8);
    form.color = extractColor(img);
    renderEditor();
  } catch (err) { toast(err.message); }
});

async function persist() {
  draft.text = draft.text.slice(0, MAX_TEXT);
  if (sub) { toast('사진이나 감상 기록 입력을 먼저 마쳐 주세요'); return false; }
  // 기간 이름은 기간 첫날에 저장
  const trip = tripInfo(draft.date);
  const name = (tripNameEdit ?? trip?.name ?? '').trim() || null;
  let startRec = null;
  if (!trip) draft.tripName = null;
  else if (trip.start === draft.date) draft.tripName = name;
  else {
    draft.tripName = null;
    const old = state.days.get(trip.start);
    if ((old?.tripName || null) !== name) startRec = { ...blankDay(trip.start), ...(old ? structuredClone(old) : {}), tripName: name, updatedAt: new Date().toISOString() };
  }
  if (startRec && isEmpty(startRec)) { await deleteDay(startRec.date); state.days.delete(startRec.date); }
  else if (startRec) { await putDay(startRec); state.days.set(startRec.date, startRec); }
  tripNameEdit = null;
  if (isEmpty(draft)) {
    if (state.days.has(draft.date)) { await deleteDay(draft.date); state.days.delete(draft.date); }
  } else {
    draft.thumb = draft.photo ? cropThumb(await loadSrc(draft.photo), draft.photoPos || undefined, draft.photoZoom || 1) : null;
    draft.updatedAt = new Date().toISOString();
    await putDay(draft);
    state.days.set(draft.date, structuredClone(draft));
  }
  original = JSON.stringify(draft);
  return true;
}

async function saveDraft() {
  if (!(await persist())) return;
  const key = draft.date;
  draft = null;
  hideSheet();
  renderBoard();
  const cell = document.querySelector(`.cell[data-key="${key}"]`);
  if (cell && state.days.has(key)) {
    cell.scrollIntoView({ block: 'nearest' });
    cell.classList.add('just-saved');
  }
  toast('저장했어요');
}

// ---------- 백업 ----------
const LAST_BACKUP = 'daybo.lastBackup';

function lastBackupText() {
  const v = localStorage.getItem(LAST_BACKUP);
  if (!v) return '아직 백업 안 함';
  const d = new Date(v);
  return `마지막 백업 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 백업 안내: 띠 대신 ⋯ 버튼에 작은 점. 30일이 지났고 그 뒤로 기록이 바뀐 경우에만
function renderBackupNotice() {
  $('#backupNotice').classList.add('hidden');
  const v = localStorage.getItem(LAST_BACKUP);
  const last = v ? new Date(v).getTime() : 0;
  const changed = [...state.days.values()].some(d => d.updatedAt && new Date(d.updatedAt).getTime() > last);
  const due = state.days.size >= 3 && changed && Date.now() - last > 30 * 24 * 3600 * 1000;
  $('#menuBtn').classList.toggle('has-dot', due);
  return due;
}

async function exportBackup() {
  const days = [...state.days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const data = { app: 'daybo', version: 1, exportedAt: new Date().toISOString(), days };
  const t = new Date();
  const name = `Daybo-백업-${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    localStorage.setItem(LAST_BACKUP, new Date().toISOString());
    hideSheet();
    renderBackupNotice();
    toast('백업 파일을 만들었어요');
  } catch (err) {
    if (err.name !== 'AbortError') toast('백업하지 못했어요');
  }
}

$('#importInput').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'daybo' || !Array.isArray(data.days)) throw new Error();
    const days = data.days.filter(d => d && typeof d.date === 'string').map(d => ({ ...blankDay(d.date), ...d }));
    const ok = await ask(`${days.length}일치 기록을 불러올까요? 같은 날짜는 백업 내용으로 바뀌어요.`, [{ label: '취소', value: false }, { label: '불러오기', value: true, cls: 'strong' }]);
    if (!ok) return;
    await putDays(days);
    days.forEach(d => state.days.set(d.date, d));
    hideSheet();
    renderBoard();
    toast('불러왔어요');
  } catch {
    toast('Daybo 백업 파일이 아니에요');
  }
});

// ---------- 메뉴 ----------
function openMenu() {
  draft = null;
  const due = renderBackupNotice();
  showSheet(`
    <div class="m-nav">
      <button class="m-circle" data-act="close" aria-label="닫기">${ICON.x}</button>
      <div class="m-title">메뉴</div><span></span>
    </div>
    <div class="m-list m-menu">
      <button class="m-row" data-act="export"><span class="m-row-t"><b>백업 파일 만들기</b><small>${lastBackupText()}</small></span>${due ? '<i class="m-dot"></i>' : ''}</button>
      <button class="m-row" data-act="import"><span class="m-row-t"><b>백업 파일 불러오기</b><small>다른 폰으로 옮기거나 되살릴 때</small></span></button>
      <button class="m-row" data-act="howto"><span class="m-row-t"><b>홈 화면에 추가하는 법</b></span></button>
    </div>
    <div id="howto" class="m-card m-howto hidden">
      <b>아이폰(사파리)</b>: 아래 공유 버튼 → ‘홈 화면에 추가’<br>
      <b>안드로이드(크롬)</b>: 오른쪽 위 ⋮ → ‘홈 화면에 추가’ 또는 ‘앱 설치’<br>
      기록은 이 폰 안에만 저장돼요. 한 달에 한 번쯤 백업 파일을 만들어 두세요.
    </div>
  `);
  $('#sheet').classList.add('m');
  $('#sheet').onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') hideSheet();
    if (act === 'export') exportBackup();
    if (act === 'import') $('#importInput').click();
    if (act === 'howto') $('#howto').classList.toggle('hidden');
  };
}

// ---------- 시작 ----------
async function start() {
  try {
    const all = await getAllDays();
    all.forEach(d => state.days.set(d.date, d));
    // 예전 9색 → 새 6색
    const OLD9 = ['#d99a94', '#e2ad7e', '#d8c27a', '#9cc392', '#7fb8a8', '#86a9d4', '#a497cc', '#c995b5', '#a9a093'];
    const TO6 = [0, 0, 1, 2, 2, 3, 4, 4, 5];
    for (const d of all) {
      const i = OLD9.indexOf(d.color);
      if (i >= 0) { d.color = PALETTE[TO6[i]]; await putDay(d); }
    }
    for (const d of all.filter(d => d.photo && !d.thumb)) {
      d.thumb = cropThumb(await loadSrc(d.photo), d.photoPos || undefined, d.photoZoom || 1);
      await putDay(d);
    }
  } catch {
    toast('기록을 불러오지 못했어요');
  }
  renderBoard();
  const todayCell = document.querySelector('.cell.today');
  if (todayCell) {
    const r = todayCell.getBoundingClientRect();
    if (r.bottom > innerHeight - 40) todayCell.scrollIntoView({ block: 'center' });
  }
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}
start();
