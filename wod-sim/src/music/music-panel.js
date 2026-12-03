// 음악 패널의 DOM 쪽: 컨트롤러가 주는 값을 요소에 옮기고, 마우스 터치 키보드 입력을 컨트롤러에 넘긴다.
// 인라인 스크립트 없이 이 파일 하나로 돈다. 규칙은 music-model.js 와 music-controller.js 에 있다.
//
// 키보드: 검색창과 볼륨 막대에 포커스가 있는 동안은 keydown 을 패널에서 끊어 걷기, E, Esc 같은 게임 키로 새지 않게 한다.
// Esc 는 포커스만 빼 준다. 단추는 눌린 뒤 포커스를 빼서 스페이스가 단추에 먹히지 않게 한다.
// 플레이어 화면(iframe)은 접어도 재생 중에는 줄어든 채로 남는다(유튜브 약관: 재생 중 플레이어를 가리지 않는다).

import { MUSIC_TEXT, musicView } from './music-model.js';

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(className, text, label) {
  const b = el('button', className, text);
  b.type = 'button';
  b.tabIndex = -1;
  if (label) b.setAttribute('aria-label', label);
  return b;
}

const TABS = [
  { id: 'found', text: MUSIC_TEXT.tabFound },
  { id: 'recent', text: MUSIC_TEXT.tabRecent },
  { id: 'fav', text: MUSIC_TEXT.tabFav },
];

export function createMusicPanel({
  controller,
  stage = el('div', 'mu-stage'), // 유튜브 플레이어 iframe 이 들어갈 자리(컨트롤러보다 먼저 만들어 어댑터에 준다)
  mount = $('world-hud'),
  root = el('section', 'mu'),
}) {
  root.id = 'music';
  root.setAttribute('aria-label', MUSIC_TEXT.title);
  root.dataset.folded = 'true';
  root.dataset.playing = 'false';
  root.dataset.track = 'false';
  let folded = true;
  let tab = 'recent';
  let lastSeq = 0;
  let lastListKey = '';

  // ---- 뼈대(한 번만 만든다) ----
  const head = el('div', 'mu-head');
  const title = el('span', 'mu-title', `♪ ${MUSIC_TEXT.title}`);
  const line = el('span', 'mu-line');
  const fold = button('mu-fold', MUSIC_TEXT.unfold);
  fold.setAttribute('aria-expanded', 'false');
  head.append(title, line, fold);

  stage.classList.add('mu-stage');

  const ctrl = el('div', 'mu-ctrl');
  const playBtn = button('mu-play', MUSIC_TEXT.play);
  const nextBtn = button('mu-next', MUSIC_TEXT.next, MUSIC_TEXT.next);
  nextBtn.textContent = '다음 ▶';
  const favBtn = button('mu-favbtn', '☆', MUSIC_TEXT.fav);
  const vol = el('input', 'mu-vol');
  vol.type = 'range';
  vol.min = '0';
  vol.max = '100';
  vol.step = '5';
  vol.tabIndex = -1;
  vol.setAttribute('aria-label', MUSIC_TEXT.volume);
  ctrl.append(playBtn, nextBtn, favBtn, vol);

  const form = el('form', 'mu-search');
  form.noValidate = true;
  const input = el('input', 'mu-input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = 200;
  const go = el('button', 'mu-go', MUSIC_TEXT.go);
  go.type = 'submit';
  go.tabIndex = -1;
  form.append(input, go);

  const note = el('div', 'mu-note');
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');

  const tabs = el('div', 'mu-tabs');
  const tabBtns = new Map();
  for (const t of TABS) {
    const b = button('mu-tab', t.text);
    b.dataset.tab = t.id;
    tabBtns.set(t.id, b);
    tabs.append(b);
  }
  const list = el('ul', 'mu-list');

  root.append(head, stage, ctrl, form, note, tabs, list);
  mount.append(root);

  // ---- 그리기 ----
  function listOf(snap) {
    if (tab === 'found') return snap.found;
    return tab === 'fav' ? snap.favorites : snap.recent;
  }

  function renderList(snap) {
    const items = listOf(snap);
    const key = `${tab}|${snap.track?.id ?? ''}|${snap.favorites.map((t) => t.id).join(',')}|${items
      .map((t) => `${t.id}:${t.title}`)
      .join(',')}`;
    if (key === lastListKey) return;
    lastListKey = key;
    list.replaceChildren();
    if (!items.length) {
      list.append(el('li', 'mu-empty', MUSIC_TEXT.empty));
      return;
    }
    const favIds = new Set(snap.favorites.map((t) => t.id));
    for (const t of items) {
      const li = el('li', 'mu-row');
      if (t.id === snap.track?.id) li.dataset.now = 'true';
      const pick = button('mu-item');
      pick.dataset.id = t.id;
      pick.append(el('span', 'mu-item-title', t.title));
      if (t.channel) pick.append(el('span', 'mu-item-channel', t.channel));
      const star = button(
        'mu-star',
        favIds.has(t.id) ? '★' : '☆',
        favIds.has(t.id) ? MUSIC_TEXT.unfav : MUSIC_TEXT.fav,
      );
      star.dataset.id = t.id;
      if (favIds.has(t.id)) star.dataset.on = 'true';
      li.append(pick, star);
      list.append(li);
    }
  }

  function render(snap) {
    if (snap.foundSeq !== lastSeq) {
      lastSeq = snap.foundSeq;
      tab = 'found';
    }
    const v = musicView(snap);
    root.dataset.folded = String(folded);
    root.dataset.playing = String(v.playing);
    root.dataset.track = String(!!snap.track);
    root.dataset.status = snap.status;
    line.textContent = v.line;
    fold.textContent = folded ? MUSIC_TEXT.unfold : MUSIC_TEXT.fold;
    fold.setAttribute('aria-expanded', String(!folded));
    playBtn.textContent = v.playLabel;
    playBtn.disabled = !v.canPlay;
    nextBtn.disabled = !v.canNext;
    favBtn.disabled = !snap.track;
    favBtn.textContent = v.favOn ? '★' : '☆';
    favBtn.dataset.on = String(v.favOn);
    favBtn.setAttribute('aria-label', v.favLabel);
    if (String(snap.volume) !== vol.value) vol.value = String(snap.volume);
    input.placeholder = v.placeholder;
    go.textContent = v.goLabel;
    go.disabled = snap.busy;
    note.textContent = snap.message || v.note;
    note.dataset.warn = String(!!snap.message && snap.status === 'error');
    for (const [id, b] of tabBtns) b.dataset.on = String(id === tab);
    tabBtns.get('found').hidden = !snap.found.length;
    renderList(snap);
  }

  // ---- 입력 ----
  root.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement) {
      e.stopPropagation(); // 걷기, E, Esc 등 게임 키로 새지 않게
      if (e.code === 'Escape') t.blur();
    }
  });
  // 단추를 누른 뒤 포커스가 남으면 스페이스가 단추에 먹힌다
  root.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (!b) return;
    b.blur();
    if (b === fold) {
      folded = !folded;
      render(controller.snapshot());
    } else if (b === playBtn) controller.toggle();
    else if (b === nextBtn) controller.next();
    else if (b === favBtn) controller.toggleFav();
    else if (b.classList.contains('mu-tab')) {
      tab = b.dataset.tab;
      render(controller.snapshot());
    } else if (b.classList.contains('mu-item')) {
      const snap = controller.snapshot();
      const items = listOf(snap);
      const t = items.find((x) => x.id === b.dataset.id);
      if (t) controller.play(t, items);
    } else if (b.classList.contains('mu-star')) {
      const snap = controller.snapshot();
      const t = [...listOf(snap), ...snap.favorites].find((x) => x.id === b.dataset.id);
      if (t) controller.toggleFav(t);
    }
  });
  vol.addEventListener('input', () => controller.setVolume(Number(vol.value)));
  vol.addEventListener('change', () => vol.blur());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await controller.submit(input.value);
    if (r.kind === 'link') {
      input.value = '';
      input.blur();
    }
  });

  controller.subscribe(render);

  return {
    root,
    stage, // 유튜브 어댑터가 iframe 을 넣는 자리
    isFolded: () => folded,
    setFolded(next) {
      folded = !!next;
      render(controller.snapshot());
    },
    setTab(next) {
      tab = next;
      render(controller.snapshot());
    },
  };
}
