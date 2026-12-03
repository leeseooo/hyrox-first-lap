// 음악 컨트롤러: 재생 상태, 재생 목록, 장면에 따른 멈춤을 한곳에서 정한다. DOM 과 네트워크를 직접 모른다.
// 바깥에서 받는 것(그래서 시험은 가짜를 넣는다):
//   storage: localStorage 비슷한 것(null 이어도 된다)
//   makePlayer({ onState, onError }): 플레이어 어댑터를 만든다. 어댑터는 load(id) play() pause() setVolume(n) title() 을 가진다
//   search(query): Promise<{ ok: true, items } | { ok: false, kind }>   (키가 없으면 null)
//
// 장면 규칙: 운동 장면(gym)에 들어가면 멈추고 목록은 그대로 둔다. 나와도 저절로 켜지지 않는다(클릭으로 이어 듣기).
// 어댑터 상태 이름: playing | paused | buffering | ended | cued | unstarted

import {
  MUSIC_TEXT,
  PLACEHOLDER_TITLE,
  clampVolume,
  cleanTrack,
  isFavorite,
  loadMusicState,
  nextTrack,
  parseVideoId,
  pushRecent,
  retitle,
  saveMusicState,
  toggleFavorite,
} from './music-model.js';

const LOOKS_LIKE_LINK = /^(?:https?:\/\/|(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\/)/i;

export function createMusicController({ storage = null, makePlayer, search = null }) {
  let state = loadMusicState(storage);
  const listeners = new Set();
  const s = {
    status: 'idle', // idle | loading | playing | paused | error
    track: null,
    queue: [],
    scene: 'world',
    held: false, // 운동 장면에 들어가며 멈췄다
    found: [],
    foundSeq: 0,
    message: '',
    busy: false,
    errStreak: 0,
  };
  let player = null;

  const save = () => saveMusicState(storage, state);

  function snapshot() {
    return {
      status: s.status,
      held: s.held,
      track: s.track,
      queue: s.queue,
      found: s.found,
      foundSeq: s.foundSeq,
      recent: state.recent,
      favorites: state.favorites,
      volume: state.volume,
      message: s.message,
      busy: s.busy,
      searchEnabled: typeof search === 'function',
      canNext: !!s.track && !!nextTrack(s.queue, s.track.id, state.recent),
      favorite: !!s.track && isFavorite(state, s.track.id),
      scene: s.scene,
    };
  }
  function emit() {
    const snap = snapshot();
    for (const fn of listeners) fn(snap);
  }
  function fail(key) {
    s.status = s.track ? 'error' : 'idle';
    s.message = MUSIC_TEXT[key] ?? key;
    emit();
  }

  function play(track, queue) {
    const t = cleanTrack(track);
    if (!t || s.scene !== 'world') return false;
    s.track = t;
    s.queue = queue?.length ? queue.map(cleanTrack).filter(Boolean) : [t];
    s.status = 'loading';
    s.held = false;
    s.message = '';
    state = pushRecent(state, t);
    save();
    try {
      Promise.resolve(player.load(t.id)).catch(() => fail('playerLoad'));
      player.setVolume(state.volume);
    } catch {
      fail('playerLoad');
      return false;
    }
    emit();
    return true;
  }

  function next() {
    if (!s.track || s.scene !== 'world') return false;
    const t = nextTrack(s.queue, s.track.id, state.recent);
    if (!t) return false;
    return play(t, s.queue.some((x) => x.id === t.id) ? s.queue : state.recent);
  }

  function toggle() {
    if (!s.track || s.scene !== 'world') return;
    if (s.status === 'playing' || s.status === 'loading') {
      player.pause();
      s.status = 'paused';
      emit();
    } else if (s.status === 'error') {
      play(s.track, s.queue);
    } else {
      s.held = false;
      s.status = 'loading';
      s.message = '';
      player.play();
      emit();
    }
  }

  function setScene(scene) {
    const next = scene === 'gym' ? 'gym' : 'world';
    if (next === s.scene) return;
    s.scene = next;
    if (next === 'gym') {
      if (s.status === 'playing' || s.status === 'loading') {
        player.pause();
        s.status = 'paused';
        s.held = true;
      }
    } else {
      s.held = false;
    }
    emit();
  }

  function setVolume(v) {
    state = { ...state, volume: clampVolume(v) };
    save();
    player?.setVolume(state.volume);
    emit();
  }

  function toggleFav(track = s.track) {
    if (!track) return;
    state = toggleFavorite(state, track);
    save();
    emit();
  }

  function knownTrack(id) {
    return [...state.recent, ...state.favorites].find((x) => x.id === id) ?? null;
  }

  // 검색창에 낸 글: 유튜브 링크면 바로 재생, 아니면 검색(키가 있을 때만)
  async function submit(text) {
    const q = String(text ?? '').trim();
    if (!q) return { kind: 'empty' };
    const id = parseVideoId(q);
    if (id) {
      const track = knownTrack(id) ?? { id, title: PLACEHOLDER_TITLE, channel: '' };
      play(track, [track]);
      return { kind: 'link' };
    }
    if (LOOKS_LIKE_LINK.test(q)) {
      fail('badLink');
      return { kind: 'badLink' };
    }
    if (typeof search !== 'function') {
      s.message = MUSIC_TEXT.noKey;
      emit();
      return { kind: 'nokey' };
    }
    s.busy = true;
    s.message = MUSIC_TEXT.searching;
    emit();
    let r;
    try {
      r = await search(q);
    } catch {
      r = { ok: false, kind: 'network' };
    }
    s.busy = false;
    if (!r?.ok) {
      s.message = MUSIC_TEXT[r?.kind] ?? MUSIC_TEXT.apiOther;
      emit();
      return { kind: 'error' };
    }
    s.found = r.items;
    s.foundSeq += 1;
    s.message = r.items.length ? '' : MUSIC_TEXT.noResult;
    emit();
    return { kind: 'search', count: r.items.length };
  }

  function onState(name) {
    if (name === 'playing') {
      if (s.scene === 'gym') {
        player.pause(); // 불러오는 사이 운동 장면에 들어갔다면 다시 멈춘다
        return;
      }
      s.status = 'playing';
      s.errStreak = 0;
      s.message = '';
      const title = player.title?.();
      if (title && s.track) {
        const before = state;
        state = retitle(state, s.track.id, title);
        if (state !== before) {
          if (s.track.title === PLACEHOLDER_TITLE) s.track = { ...s.track, title: title.trim() };
          save();
        }
      }
      emit();
    } else if (name === 'paused') {
      if (s.status === 'playing' || s.status === 'loading') {
        s.status = 'paused';
        emit();
      }
    } else if (name === 'buffering') {
      if (s.status !== 'paused' && s.status !== 'error' && s.status !== 'idle') {
        s.status = 'loading';
        emit();
      }
    } else if (name === 'ended') {
      if (!next()) {
        s.status = 'paused';
        emit();
      }
    }
  }

  // 유튜브 오류 번호: 101 과 150 은 퍼가기 막힘, 그 밖(2, 5, 100)은 못 트는 영상
  function onError(code) {
    s.errStreak += 1;
    s.message = code === 101 || code === 150 ? MUSIC_TEXT.embedBlocked : MUSIC_TEXT.playerError;
    s.status = 'error';
    if (s.errStreak < s.queue.length && s.scene === 'world') {
      const msg = s.message;
      if (next()) s.message = msg; // 못 트는 곡은 건너뛰되 이유는 남긴다
    }
    emit();
  }

  player = makePlayer({ onState, onError });
  player?.setVolume?.(state.volume);

  return {
    snapshot,
    subscribe(fn) {
      listeners.add(fn);
      fn(snapshot());
      return () => listeners.delete(fn);
    },
    play,
    next,
    toggle,
    setScene,
    setVolume,
    toggleFav,
    submit,
  };
}
