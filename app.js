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
  return !day.text.trim() && !day.color && !day.photo && day.items.length === 0;
}

// ---------- 연력 그리기 ----------
function renderBoard() {
  $('#yearTitle').textContent = state.year;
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

    let filledCount = 0;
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
        filledCount++;
        const look = lookOf(day);
        // 표지를 고른 날만 칸이 길어지고, 사진·색을 고르면 보통 칸
        const f = look === 'cover' ? featuredItem(day) : null;
        if (!look) cell.classList.add('written-only');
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
      col.appendChild(cell);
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
  const day = state.days.get(key);
  if (day) openView(key);
  else openEditor(key);
});

$('#prevYear').addEventListener('click', () => { state.year--; renderBoard(); });
$('#nextYear').addEventListener('click', () => { state.year++; renderBoard(); });
$('#menuBtn').addEventListener('click', openMenu);

// ---------- 시트 공통 ----------
let onSheetClose = null;
function showSheet(html, onClose) {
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
  $('#sheet').classList.remove('tall-sheet');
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

// ---------- 보기 (지난 날 칸을 누르면) ----------
function openView(key, askDelete = false) {
  const day = state.days.get(key);
  const vlook = lookOf(day);
  const preview = vlook === 'cover' || !vlook ? ''
    : vlook === 'photo'
    ? `<div class="preview has photo"><img src="${day.photo}" style="${dayPhotoStyle(day)}" alt=""></div>`
    : `<div class="preview has" style="background:${day.color}"></div>`;
  const items = day.items.length
    ? `<div class="section-title">감상 기록</div><div class="shelf">${day.items.map(viewCardHTML).join('')}</div>`
    : '';
  showSheet(`
    <div class="sheet-head">
      <button class="text-btn" data-act="close">닫기</button>
      <span class="spacer"></span><h2>${dateLabel(key)}</h2><span class="spacer"></span>
      <button class="text-btn quiet" data-act="ask-delete">지우기</button>
    </div>
    ${askDelete ? `
      <div class="confirm-bar">
        <span>이 날 기록을 모두 지울까요?</span>
        <button class="chip-btn small" data-act="cancel-delete">취소</button>
        <button class="chip-btn small danger" data-act="do-delete">지우기</button>
      </div>` : ''}
    ${preview}
    <div class="view-text ${day.text ? '' : 'view-empty'}">${day.text ? esc(day.text) : '남긴 글 없음'}</div>
    ${items}
    <button class="big-btn ghost" data-act="edit">수정</button>
  `);
  $('#sheet').onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') hideSheet();
    if (act === 'edit') openEditor(key);
    if (act === 'ask-delete') openView(key, true);
    if (act === 'cancel-delete') openView(key);
    if (act === 'do-delete') {
      await deleteDay(key);
      state.days.delete(key);
      hideSheet();
      renderBoard();
      toast('지웠어요');
    }
  };
}

function viewCardHTML(item) {
  const k = kindOf(item.kind);
  const stars = item.rating ? '★'.repeat(item.rating) : '';
  return `
    <div class="card">
      ${coverHTML(item, 'art')}
      <span class="t">${esc(item.title)}</span>
      ${stars ? `<span class="s">${stars}</span>` : ''}
      ${item.memo ? `<span class="m">${esc(item.memo)}</span>` : ''}
    </div>`;
}

// ---------- 기록하기 ----------
let draft = null;
let original = '';
let sub = null;   // null: 기본 화면, 'crop': 사진 위치 맞추기, 'item': 본 것 추가·수정
let form = null;  // 본 것 입력 중인 내용
let crop = null;  // 위치 맞추는 중인 값
let delArmed = false;
let moreOpen = false;

function blankDay(key) {
  return { date: key, text: '', color: null, photo: null, photoPos: null, thumb: null, items: [], featured: null, cellLook: null, updatedAt: null };
}
const posCSS = day => `${day.photoPos?.x ?? 50}% ${day.photoPos?.y ?? 50}%`;
// 사진 보일 부분: 위치(object-position) + 확대(scale, 위치를 기준으로)
const photoStyle = (pos, zoom) => {
  const p = `${pos?.x ?? 50}% ${pos?.y ?? 50}%`;
  return `object-position:${p};transform-origin:${p};transform:scale(${zoom || 1})`;
};
const dayPhotoStyle = day => photoStyle(day.photoPos, day.photoZoom);
const isDirty = () => draft && JSON.stringify(draft) !== original;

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
  sub = null; form = null; crop = null; delArmed = false; moreOpen = false;
}

function openEditor(key) {
  $('#sheet').onclick = null;
  const existing = state.days.get(key);
  loadDraft(key);
  showSheet('', () => {
    if (sub) { sub = null; form = null; crop = null; renderEditor(); return false; }
    if (isDirty()) {
      ask('저장하지 않고 닫을까요?', [{ label: '취소', value: false }, { label: '닫기', value: true, cls: 'strong' }])
        .then(ok => { if (ok) hideSheet(); });
      return false;
    }
  });
  $('#sheet').classList.add('tall-sheet');
  renderEditor();
  if (!existing) setTimeout(() => $('#text')?.focus(), 250);
}

function renderEditor() {
  if (sub === 'crop') return renderCrop();
  if (sub === 'item') return renderItemForm();
  const f = featuredItem(draft);
  const look = lookOf(draft);
  const many = draft.items.length > 1;

  const tiles = [];
  if (f) tiles.push(`<button class="look ${look === 'cover' ? 'on' : ''}" data-act="pick-cover" aria-label="표지">
      <span class="tile cover-tile">${coverHTML(f, 'mini')}</span><span class="cap">표지</span></button>`);
  tiles.push(draft.photo
    ? `<button class="look ${look === 'photo' ? 'on' : ''}" data-act="pick-photo" aria-label="사진">
        <span class="tile "><img src="${draft.photo}" style="${dayPhotoStyle(draft)}" alt=""></span><span class="cap">사진</span></button>`
    : `<button class="look" data-act="photo" aria-label="사진 올리기">
        <span class="tile empty ">＋</span><span class="cap">사진</span></button>`);
  PALETTE.forEach(c => tiles.push(`<button class="look ${look === 'color' && draft.color === c ? 'on' : ''}" data-act="color" data-color="${c}" aria-label="색">
      <span class="tile " style="background:${c}"></span></button>`));

  const lookNote = look === 'photo'
    ? `<div class="look-note">한 번 더 누르면 위치 조정</div>`
    : '';

  const cards = draft.items.map(it => `
    <button class="card" data-act="edit-item" data-id="${it.id}">
      ${coverHTML(it, 'art')}
      <span class="t">${esc(it.title)}</span>
    </button>`).join('');

  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="sheet-head">
      <button class="text-btn" data-act="cancel">닫기</button>
      <span class="spacer"></span>
      <div class="date-nav">
        <button class="icon-btn" data-act="prev-day" aria-label="전날">‹</button>
        <label class="date-pick"><h2>${dateLabel(draft.date)}</h2><input type="date" id="datePick" value="${draft.date}" max="${todayKey()}" aria-label="날짜 고르기"></label>
        <button class="icon-btn" data-act="next-day" aria-label="다음 날" ${draft.date >= todayKey() ? 'disabled' : ''}>›</button>
      </div>
      <span class="spacer"></span>
      <button class="text-btn primary" data-act="save">저장</button>
    </div>
    <section class="blk">
      <div class="blk-title">달력 칸</div>
      <div class="looks">${tiles.join('')}</div>
      ${lookNote}
    </section>
    <section class="blk seen">
      <div class="blk-title">감상 기록</div>
      <div class="shelf">
        ${cards}
        <button class="card add" data-act="open-form" aria-label="감상 기록 추가"><span class="art">＋</span><span class="t">추가</span></button>
      </div>
    </section>
    <div class="write">
      <div class="write-head">
        <span>${draft.date === todayKey() ? '오늘 하루' : '이 날 하루'}</span>
        <span class="counter" id="counter">${draft.text.length}/${MAX_TEXT}</span>
      </div>
      <textarea id="text" maxlength="${MAX_TEXT}" placeholder="${draft.date === todayKey() ? '오늘 하루는 어땠어요?' : '이 날은 어땠어요?'}">${esc(draft.text)}</textarea>
    </div>
  `;
  $('#text').addEventListener('input', e => {
    draft.text = e.target.value;
    $('#counter').textContent = `${draft.text.length}/${MAX_TEXT}`;
  });
  $('#datePick').addEventListener('change', e => { if (e.target.value) goToDate(e.target.value); });
}

// 사진 위치 맞추기: 연력 칸과 같은 비율의 틀에서 끌어서 맞춘다
function renderCrop() {
  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="sheet-head">
      <button class="text-btn" data-act="crop-cancel">취소</button>
      <span class="spacer"></span><div class="head-title"><h2>사진 위치 맞추기</h2><span class="head-date">${dateLabel(draft.date)}</span></div><span class="spacer"></span>
      <button class="text-btn primary" data-act="crop-done">완료</button>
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

// 본 것 추가·수정 화면
function renderItemForm() {
  const editing = !!form.id;
  const many = draft.items.length > 1;
  $('#sheet').innerHTML = `
    <div class="grabber"></div>
    <div class="sheet-head">
      <button class="text-btn" data-act="close-form">취소</button>
      <span class="spacer"></span><div class="head-title"><h2>${editing ? '감상 기록' : '감상 기록 추가'}</h2><span class="head-date">${dateLabel(draft.date)}</span></div><span class="spacer"></span>
      <button class="text-btn primary ${form.title.trim() ? '' : 'dim'}" id="itemDone" data-act="item-done">${editing ? '완료' : '추가'}</button>
    </div>
    <div class="item-edit">
      <button class="cover-big" data-act="cover">${form.cover ? `<img src="${form.cover}" alt="">` : '<span>표지<br>사진</span>'}</button>
      <div class="fields">
        <input type="text" id="itemTitle" placeholder="제목" value="${esc(form.title)}" maxlength="80">
        <div class="kinds">
          ${KINDS.map(k => `<button class="chip-btn small ${form.kind === k.id ? 'on' : ''}" data-act="kind" data-kind="${k.id}">${k.label}</button>`).join('')}
        </div>
        <div class="row rating">
          ${[1, 2, 3, 4, 5].map(n => `<button class="${form.rating >= n ? 'on' : ''}" data-act="rate" data-n="${n}" aria-label="별 ${n}개">★</button>`).join('')}
        </div>
      </div>
    </div>
    <input type="text" id="itemMemo" class="memo" placeholder="한 줄 감상" value="${esc(form.memo)}" maxlength="100">
    ${editing && many ? `<button class="chip-btn ${draft.featured === form.id ? 'on' : ''}" data-act="feature" style="margin-top:14px">${draft.featured === form.id ? '✓ 달력에 보이는 중' : '달력에 이 표지 보이기'}</button>` : ''}
    ${editing ? `<button class="link-danger" data-act="remove-item">${form.delArmed ? '한 번 더 눌러서 지우기' : '지우기'}</button>` : ''}
  `;
  $('#itemTitle').addEventListener('input', e => {
    form.title = e.target.value;
    $('#itemDone').classList.toggle('dim', !form.title.trim());
  });
  $('#itemMemo').addEventListener('input', e => { form.memo = e.target.value; });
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
    case 'prev-day': goToDate(shiftDate(draft.date, -1)); break;
    case 'next-day': goToDate(shiftDate(draft.date, 1)); break;
    case 'save': await saveDraft(); break;

    // 연력 칸
    case 'pick-cover': draft.cellLook = 'cover'; renderEditor(); break;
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
    case 'open-form': form = { id: null, kind: null, title: '', cover: null, color: null, rating: 0, memo: '' }; sub = 'item'; renderEditor(); break;
    case 'edit-item': {
      const it = draft.items.find(i => i.id === btn.dataset.id);
      if (!it) return;
      form = { ...it, kind: it.kind ? normKind(it.kind) : null };
      sub = 'item'; renderEditor(); break;
    }
    case 'close-form': form = null; sub = null; renderEditor(); break;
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

function renderBackupNotice() {
  const el = $('#backupNotice');
  const v = localStorage.getItem(LAST_BACKUP);
  const stale = !v || Date.now() - new Date(v).getTime() > 7 * 24 * 3600 * 1000;
  if (state.days.size >= 3 && stale) {
    el.innerHTML = `<span>${v ? '백업한 지 일주일 지남' : '기록을 잃지 않게 백업해 두기'}</span><button id="noticeBackup">백업</button>`;
    el.classList.remove('hidden');
    $('#noticeBackup').onclick = exportBackup;
  } else {
    el.classList.add('hidden');
  }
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
  showSheet(`
    <div class="sheet-head"><h2>메뉴</h2><span class="spacer"></span><button class="text-btn" data-act="close">닫기</button></div>
    <div class="menu-list">
      <button data-act="export">백업 파일 만들기<span class="desc">${lastBackupText()}</span></button>
      <button data-act="import">백업 파일 불러오기<span class="desc">다른 폰으로 옮기거나 되살릴 때</span></button>
      <button data-act="howto">홈 화면에 추가하는 법</button>
    </div>
    <div id="howto" class="small-note hidden" style="line-height:1.7;margin-top:12px">
      <b>아이폰(사파리)</b>: 아래 공유 버튼 → ‘홈 화면에 추가’<br>
      <b>안드로이드(크롬)</b>: 오른쪽 위 ⋮ → ‘홈 화면에 추가’ 또는 ‘앱 설치’<br>
      기록은 이 폰 안에만 저장돼요. 가끔 백업 파일을 만들어 두세요.
    </div>
  `);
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
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
start();
