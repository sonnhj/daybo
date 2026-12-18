import { getAllDays, putDay, deleteDay, putDays } from './db.js';
import { PALETTE, loadImage, loadSrc, resize, extractColor, cropThumb } from './image.js';

// ---------- 기본 ----------
const KINDS = [
  { id: 'book', label: '책', color: '#c98a6b' },
  { id: 'movie', label: '영화', color: '#6f8fb8' },
  { id: 'drama', label: '드라마', color: '#8f7fb8' },
  { id: 'show', label: '공연', color: '#b8798f' },
  { id: 'exhibit', label: '전시', color: '#7aa896' },
  { id: 'etc', label: '기타', color: '#a39a8c' },
];
const kindOf = id => KINDS.find(k => k.id === id) || KINDS[KINDS.length - 1];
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
        const color = cellColor(day);
        const f = featuredItem(day);
        if (color) {
          cell.classList.add('filled');
          cell.style.backgroundColor = color;
        } else if (!f) {
          cell.classList.add('written-only');
        }
        if (day.thumb && !f) {
          cell.classList.add('filled', 'photo');
          cell.style.backgroundImage = `url(${day.thumb})`;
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
  if (day && key !== todayKey()) openView(key);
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
  $('#sheet').classList.add('hidden');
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
function openView(key) {
  const day = state.days.get(key);
  const color = cellColor(day);
  const preview = day.photo
    ? `<div class="preview has photo"><img src="${day.photo}" style="object-position:${posCSS(day)}" alt=""></div>`
    : color ? `<div class="preview has" style="background:${color}"></div>` : '';
  const items = day.items.length
    ? `<div class="section-title">본 것</div><div class="items">${day.items.map(itemRowHTML).join('')}</div>`
    : '';
  showSheet(`
    <div class="sheet-head">
      <h2>${dateLabel(key)}</h2><span class="spacer"></span>
      <button class="text-btn" data-act="close">닫기</button>
    </div>
    ${preview}
    <div class="view-text ${day.text ? '' : 'view-empty'}">${day.text ? esc(day.text) : '남긴 글이 없어요'}</div>
    ${items}
    <button class="big-btn ghost" data-act="edit">수정</button>
  `);
  $('#sheet').onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') hideSheet();
    if (act === 'edit') openEditor(key);
  };
}

function itemRowHTML(item, i, _arr, editable = false, featuredId = null, many = false) {
  const k = kindOf(item.kind);
  const stars = item.rating ? '★'.repeat(item.rating) + '☆'.repeat(5 - item.rating) : '';
  const sub = [stars, item.memo ? esc(item.memo) : ''].filter(Boolean).join(' · ');
  return `
    <div class="item">
      ${coverHTML(item, 'thumb')}
      <div class="meta">
        ${item.kind !== 'etc' ? `<div class="kind">${esc(k.label)}</div>` : ''}
        <div class="title">${esc(item.title)}</div>
        ${sub ? `<div class="sub">${sub}</div>` : ''}
      </div>
      ${editable && many ? `<button class="star ${item.id === featuredId ? 'on' : ''}" data-act="feature" data-id="${item.id}" aria-label="연력에 보일 표지로">★</button>` : ''}
      ${editable ? `<button class="del" data-act="remove-item" data-id="${item.id}" aria-label="삭제">×</button>` : ''}
    </div>`;
}

// ---------- 기록하기 ----------
let draft = null;
let original = '';
let pickerOpen = false;
let form = null;

function blankDay(key) {
  return { date: key, text: '', color: null, photo: null, photoPos: null, thumb: null, items: [], featured: null, updatedAt: null };
}
const posCSS = day => `${day.photoPos?.x ?? 50}% ${day.photoPos?.y ?? 50}%`;
const isDirty = () => draft && JSON.stringify(draft) !== original;

function loadDraft(key) {
  const existing = state.days.get(key);
  draft = existing ? { ...blankDay(key), ...structuredClone(existing) } : blankDay(key);
  original = JSON.stringify(draft);
  pickerOpen = false;
  form = null;
}

function openEditor(key) {
  $('#sheet').onclick = null;
  const existing = state.days.get(key);
  loadDraft(key);
  showSheet('', () => {
    if (isDirty() && !confirm('저장하지 않고 닫을까요?')) return false;
  });
  renderEditor();
  if (!existing) setTimeout(() => $('#text')?.focus(), 250);
}

function renderEditor() {
  const color = cellColor(draft);
  const f = featuredItem(draft);
  let preview;
  if (draft.photo) {
    preview = `<div class="preview has photo" id="pv"><img id="pvImg" src="${draft.photo}" style="object-position:${posCSS(draft)}" alt="" draggable="false"></div>`;
  } else if (color) {
    preview = `<button class="preview has" data-act="toggle-picker" style="background:${color}"></button>`;
  } else {
    preview = `<button class="preview" data-act="toggle-picker"><span class="hint">눌러서 사진이나 색 고르기</span></button>`;
  }
  const colorNote = f && f.color && draft.items.length
    ? '본 것이 있는 날은 표지 색이 칸 색이 돼요'
    : draft.photo ? '끌어서 보일 부분을 옮겨요 · 누르면 사진·색 바꾸기' : '';

  const picker = pickerOpen ? `
    <div class="picker">
      <div class="picker-row">
        ${PALETTE.map(c => `<button class="swatch ${draft.color === c ? 'on' : ''}" style="background:${c}" data-act="color" data-color="${c}" aria-label="색 ${c}"></button>`).join('')}
      </div>
      <div class="actions">
        <button class="chip-btn" data-act="photo">${draft.photo ? '사진 바꾸기' : '사진 올리기'}</button>
        ${draft.photo || draft.color ? '<button class="chip-btn" data-act="clear-look">지우기</button>' : ''}
      </div>
    </div>` : '';

  const many = draft.items.length > 1;
  const items = draft.items.length ? `
    <div class="section-title">본 것${many ? ' · ★ 누른 표지가 연력에 보여요' : ''}</div>
    <div class="items">${draft.items.map((it, i, a) => itemRowHTML(it, i, a, true, f?.id, many)).join('')}</div>` : '';

  const textValue = draft.text;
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
    ${preview}
    ${colorNote ? `<div class="small-note">${colorNote}</div>` : ''}
    ${picker}
    <div class="textarea-wrap">
      <textarea id="text" maxlength="${MAX_TEXT}" placeholder="오늘 하루는 어땠어요?">${esc(textValue)}</textarea>
      <span class="counter" id="counter">${textValue.length}/${MAX_TEXT}</span>
    </div>
    ${items}
    ${form ? formHTML() : '<button class="add-btn" data-act="open-form">+ 본 것 추가</button>'}
    ${state.days.has(draft.date) ? '<button class="big-btn ghost" data-act="delete-day" style="color:var(--danger)">이 날 기록 지우기</button>' : ''}
  `;
  $('#text').addEventListener('input', e => {
    draft.text = e.target.value;
    $('#counter').textContent = `${draft.text.length}/${MAX_TEXT}`;
  });
  const title = $('#itemTitle');
  if (title) title.addEventListener('input', e => { form.title = e.target.value; });
  const memo = $('#itemMemo');
  if (memo) memo.addEventListener('input', e => { form.memo = e.target.value; });
  $('#datePick').addEventListener('change', e => { if (e.target.value) goToDate(e.target.value); });
  setupPan();
}

// 사진 미리보기를 끌면 보일 부분이 움직이고, 살짝 누르면 사진·색 고르기가 열린다
function setupPan() {
  const box = $('#pv'), img = $('#pvImg');
  if (!box || !img) return;
  let start = null;
  box.addEventListener('pointerdown', e => {
    box.setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect();
    const scale = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
    start = {
      x: e.clientX, y: e.clientY, moved: false,
      pos: { ...(draft.photoPos || { x: 50, y: 50 }) },
      overX: img.naturalWidth * scale - r.width,
      overY: img.naturalHeight * scale - r.height,
    };
  });
  box.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 6) return;
    start.moved = true;
    const clamp = v => Math.min(100, Math.max(0, v));
    draft.photoPos = {
      x: start.overX > 1 ? clamp(start.pos.x - (dx / start.overX) * 100) : 50,
      y: start.overY > 1 ? clamp(start.pos.y - (dy / start.overY) * 100) : 50,
    };
    img.style.objectPosition = posCSS(draft);
  });
  const end = () => {
    if (!start) return;
    const tapped = !start.moved;
    start = null;
    if (tapped) { pickerOpen = !pickerOpen; renderEditor(); }
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', () => { start = null; });
}

async function goToDate(key) {
  if (!draft || key === draft.date) return;
  if (key > todayKey()) { toast('아직 오지 않은 날이에요'); renderEditor(); return; }
  if (isDirty()) {
    if (confirm('바꾼 내용을 저장하고 이동할까요?\n(취소를 누르면 저장하지 않고 이동해요)')) {
      if (!(await persist())) return;
    }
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

function formHTML() {
  return `
    <div class="item-form">
      <div class="row" style="flex-wrap:nowrap">
        <button class="cover-pick" data-act="cover">${form.cover ? `<img src="${form.cover}" alt="">` : '표지<br>사진'}</button>
        <input type="text" id="itemTitle" placeholder="제목" value="${esc(form.title)}" maxlength="80">
      </div>
      <div class="row">
        ${KINDS.filter(k => k.id !== 'etc').map(k => `<button class="chip-btn ${form.kind === k.id ? 'on' : ''}" data-act="kind" data-kind="${k.id}">${k.label}</button>`).join('')}
        <span class="hint">종류는 안 골라도 돼요</span>
      </div>
      <div class="row rating">
        ${[1, 2, 3, 4, 5].map(n => `<button class="${form.rating >= n ? 'on' : ''}" data-act="rate" data-n="${n}" aria-label="별 ${n}개">★</button>`).join('')}
        <span class="small-note" style="margin:0 0 0 6px">별점·감상은 안 써도 돼요</span>
      </div>
      <input type="text" id="itemMemo" placeholder="한 줄 감상 (선택)" value="${esc(form.memo)}" maxlength="60">
      <div class="row">
        <button class="chip-btn on" data-act="add-item">추가</button>
        <button class="chip-btn" data-act="close-form">취소</button>
      </div>
    </div>`;
}

$('#sheet').addEventListener('click', async e => {
  if (!draft || !$('#text')) return; // 기록하기 시트가 아닐 때
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  switch (act) {
    case 'cancel': requestClose(); break;
    case 'prev-day': goToDate(shiftDate(draft.date, -1)); break;
    case 'next-day': goToDate(shiftDate(draft.date, 1)); break;
    case 'save': await saveDraft(); break;
    case 'toggle-picker': pickerOpen = !pickerOpen; renderEditor(); break;
    case 'color': draft.color = btn.dataset.color; renderEditor(); break;
    case 'photo': $('#photoInput').click(); break;
    case 'clear-look': draft.photo = null; draft.photoPos = null; draft.thumb = null; draft.color = null; renderEditor(); break;
    case 'open-form': form = { kind: null, title: '', cover: null, color: null, rating: 0, memo: '' }; renderEditor(); setTimeout(() => $('#itemTitle')?.focus(), 50); break;
    case 'close-form': form = null; renderEditor(); break;
    case 'kind': form.kind = form.kind === btn.dataset.kind ? null : btn.dataset.kind; renderEditor(); break;
    case 'rate': { const n = Number(btn.dataset.n); form.rating = form.rating === n ? 0 : n; renderEditor(); break; }
    case 'cover': $('#coverInput').click(); break;
    case 'add-item': {
      if (!form.title.trim()) { toast('제목을 적어 주세요'); $('#itemTitle')?.focus(); return; }
      const item = { id: uid(), kind: form.kind || 'etc', title: form.title.trim(), cover: form.cover, color: form.color || kindOf(form.kind || 'etc').color, rating: form.rating, memo: form.memo.trim() };
      draft.items.push(item);
      draft.featured = item.id; // 마지막에 추가한 것이 위에 보인다
      form = null;
      renderEditor();
      break;
    }
    case 'feature': draft.featured = btn.dataset.id; renderEditor(); break;
    case 'remove-item': {
      draft.items = draft.items.filter(i => i.id !== btn.dataset.id);
      if (draft.featured === btn.dataset.id) draft.featured = draft.items.at(-1)?.id || null;
      renderEditor();
      break;
    }
    case 'delete-day':
      if (confirm('이 날 기록을 지울까요?')) {
        await deleteDay(draft.date);
        state.days.delete(draft.date);
        draft = null;
        hideSheet();
        renderBoard();
        toast('지웠어요');
      }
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
    draft.color = extractColor(img);
    pickerOpen = false;
    renderEditor();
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
  if (form && form.title.trim()) {
    toast('본 것 추가를 먼저 눌러 주세요');
    return false;
  }
  if (isEmpty(draft)) {
    if (state.days.has(draft.date)) { await deleteDay(draft.date); state.days.delete(draft.date); }
  } else {
    draft.thumb = draft.photo ? cropThumb(await loadSrc(draft.photo), draft.photoPos || undefined) : null;
    draft.updatedAt = new Date().toISOString();
    await putDay(draft);
    state.days.set(draft.date, structuredClone(draft));
  }
  original = JSON.stringify(draft);
  return true;
}

async function saveDraft() {
  if (!(await persist())) return;
  draft = null;
  hideSheet();
  renderBoard();
  toast('저장했어요');
}

// ---------- 백업 ----------
const LAST_BACKUP = 'daybo.lastBackup';

function lastBackupText() {
  const v = localStorage.getItem(LAST_BACKUP);
  if (!v) return '아직 백업한 적이 없어요';
  const d = new Date(v);
  return `마지막 백업: ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function renderBackupNotice() {
  const el = $('#backupNotice');
  const v = localStorage.getItem(LAST_BACKUP);
  const stale = !v || Date.now() - new Date(v).getTime() > 7 * 24 * 3600 * 1000;
  if (state.days.size >= 3 && stale) {
    el.innerHTML = `<span>${v ? '백업한 지 일주일이 지났어요' : '기록을 잃지 않게 백업해 두세요'}</span><button id="noticeBackup">백업</button>`;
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
    if (!confirm(`${days.length}일치 기록을 불러올까요? 같은 날짜는 백업 내용으로 바뀌어요.`)) return;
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
      <button data-act="export">백업 내보내기<span class="desc">${lastBackupText()}</span></button>
      <button data-act="import">백업 불러오기<span class="desc">다른 폰으로 옮기거나 되살릴 때</span></button>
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
    for (const d of all.filter(d => d.photo && !d.thumb)) {
      d.thumb = cropThumb(await loadSrc(d.photo), d.photoPos || undefined);
      await putDay(d);
    }
  } catch {
    toast('저장소를 열지 못했어요');
  }
  renderBoard();
  const todayCell = document.querySelector('.cell.today');
  if (todayCell) {
    const r = todayCell.getBoundingClientRect();
    if (r.bottom > innerHeight - 40) window.scrollTo({ top: scrollY + r.top - innerHeight / 2 });
  }
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
start();
