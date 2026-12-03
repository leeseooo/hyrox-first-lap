// 이동 중 음악 듣기의 순수 규칙. DOM, 네트워크, 유튜브 스크립트를 모른다(시험은 이 파일과 컨트롤러만 쓴다).
//
// 곡(track)은 { id, title, channel } 이다. id 는 유튜브 영상 ID 11자.
// 저장하는 것은 { recent, favorites, volume } 셋뿐이다(localStorage, 막혀 있으면 조용히 건너뛴다).
//
// 검색은 YouTube Data API v3 search.list(키가 있을 때만), 재생은 공식 IFrame Player 만 쓴다.
// 소리만 뽑거나 내려받지 않는다(약관). 그래서 작은 플레이어 화면이 패널에 같이 보인다.

export const STORAGE_KEY = 'wod-sim.music';
export const MAX_RECENT = 20;
export const MAX_FAVORITES = 50;
export const DEFAULT_VOLUME = 60;
export const SEARCH_MAX = 8;
export const PLACEHOLDER_TITLE = '유튜브 영상';

export const MUSIC_TEXT = Object.freeze({
  title: '음악',
  fold: '접기',
  unfold: '펴기',
  play: '재생',
  pause: '일시정지',
  resume: '이어 듣기',
  next: '다음',
  fav: '즐겨찾기',
  unfav: '즐겨찾기 빼기',
  inputKey: '검색어나 유튜브 링크',
  inputNoKey: '유튜브 링크 붙여넣기',
  go: '검색',
  goLink: '재생',
  noKeyNote: '검색은 키가 있어야 열려요. 링크는 키 없이 들을 수 있어요.',
  empty: '아직 없어요',
  idle: '곡을 골라 눌러 주세요',
  loading: '불러오는 중...',
  held: '운동 중에는 멈춰 있어요',
  searching: '찾는 중...',
  noResult: '검색 결과가 없어요',
  badLink: '유튜브 링크가 아니에요',
  noKey: '검색 키가 없어요. 유튜브 링크를 붙여넣어 주세요',
  apiQuota: '오늘 검색 한도를 다 썼어요. 링크로는 계속 들을 수 있어요',
  apiKey: '검색 키가 거절됐어요. 키와 허용 범위를 확인해 주세요',
  apiOther: '검색에 실패했어요',
  network: '검색 서버에 닿지 못했어요',
  playerLoad: '유튜브 플레이어를 못 불러왔어요',
  embedBlocked: '이 영상은 퍼가기가 막혀 있어요',
  playerError: '이 영상은 재생할 수 없어요',
  tabRecent: '최근',
  tabFav: '즐겨찾기',
  tabFound: '검색 결과',
  volume: '볼륨',
});

// ---- 링크에서 영상 ID ----

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const PATH_KINDS = new Set(['embed', 'shorts', 'live', 'v']);

export const isVideoId = (s) => typeof s === 'string' && ID_RE.test(s);

// 붙여넣은 글에서 영상 ID 를 뽑는다. 유튜브 링크가 아니면 null. 영상 ID 만 덜렁 온 것은 링크로 치지 않는다(검색어와 헷갈린다).
export function parseVideoId(text) {
  if (typeof text !== 'string') return null;
  let s = text.trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!/^(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(s)) {
      return null;
    }
    s = `https://${s}`;
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const id = u.pathname.split('/')[1] ?? '';
    return isVideoId(id) ? id : null;
  }
  if (!WATCH_HOSTS.has(host)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts[0] === 'watch') {
    const v = u.searchParams.get('v');
    return isVideoId(v) ? v : null;
  }
  if (PATH_KINDS.has(parts[0]) && isVideoId(parts[1])) return parts[1];
  return null;
}

// ---- 검색 ----

export function searchUrl(query, apiKey, max = SEARCH_MAX) {
  const p = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true', // 퍼가기가 막힌 영상은 IFrame 에서 못 튼다
    videoSyndicated: 'true',
    maxResults: String(max),
    q: String(query).trim(),
    key: apiKey,
  });
  return `https://www.googleapis.com/youtube/v3/search?${p.toString()}`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'" };
// search.list 의 제목은 HTML 엔티티가 섞여 온다(&amp; &#39; 등)
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, name) => {
    const key = name.toLowerCase();
    if (ENTITIES[key] !== undefined) return ENTITIES[key];
    const num = key.startsWith('#x')
      ? parseInt(key.slice(2), 16)
      : key.startsWith('#')
        ? parseInt(key.slice(1), 10)
        : NaN;
    return Number.isFinite(num) && num > 0 && num < 0x110000 ? String.fromCodePoint(num) : m;
  });
}

// search.list 응답 -> 곡 목록(영상 ID 가 없는 칸은 버린다)
export function parseSearchResponse(json) {
  const items = Array.isArray(json?.items) ? json.items : [];
  const out = [];
  const seen = new Set();
  for (const it of items) {
    const id = it?.id?.videoId;
    if (!isVideoId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: decodeEntities(it?.snippet?.title).trim() || PLACEHOLDER_TITLE,
      channel: decodeEntities(it?.snippet?.channelTitle).trim(),
    });
  }
  return out;
}

// 실패 응답({ error: { errors: [{ reason }] } })이나 HTTP 상태를 사용자 글 키로
export function searchErrorKind(json, status = 0) {
  const reason = json?.error?.errors?.[0]?.reason ?? json?.error?.status ?? '';
  if (/quota|rateLimit|dailyLimit/i.test(String(reason))) return 'apiQuota';
  if (
    /keyInvalid|accessNotConfigured|forbidden|ipRefererBlocked|API_KEY|PERMISSION/i.test(
      String(reason),
    )
  )
    return 'apiKey';
  if (status === 403 && json?.error) return 'apiKey';
  return 'apiOther';
}

// 로컬 설정(local/music.config.json) 모양 검사. 키가 문자열이면 { apiKey }, 아니면 null.
// 파일 모양: { "apiKey": "<YouTube Data API v3 키>" }
export function parseMusicConfig(raw) {
  const data = raw?.default ?? raw;
  const key = typeof data?.apiKey === 'string' ? data.apiKey.trim() : '';
  return key.length >= 10 && !/\s/.test(key) ? { apiKey: key } : null;
}

// ---- 저장(최근, 즐겨찾기, 볼륨) ----

export const clampVolume = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : DEFAULT_VOLUME;
};

export function cleanTrack(t) {
  if (!t || !isVideoId(t.id)) return null;
  const title =
    typeof t.title === 'string' && t.title.trim()
      ? t.title.trim().slice(0, 200)
      : PLACEHOLDER_TITLE;
  const channel = typeof t.channel === 'string' ? t.channel.trim().slice(0, 100) : '';
  return { id: t.id, title, channel };
}

function cleanList(list, max) {
  const out = [];
  const seen = new Set();
  for (const t of Array.isArray(list) ? list : []) {
    const c = cleanTrack(t);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

export const defaultMusicState = () => ({ recent: [], favorites: [], volume: DEFAULT_VOLUME });

// 저장된 값(아무거나)을 쓸 수 있는 모양으로 정리한다
export function sanitizeMusicState(raw) {
  const base = defaultMusicState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    recent: cleanList(raw.recent, MAX_RECENT),
    favorites: cleanList(raw.favorites, MAX_FAVORITES),
    volume: raw.volume === undefined ? base.volume : clampVolume(raw.volume),
  };
}

export function loadMusicState(storage) {
  try {
    const text = storage?.getItem(STORAGE_KEY);
    return text ? sanitizeMusicState(JSON.parse(text)) : defaultMusicState();
  } catch {
    return defaultMusicState();
  }
}

export function saveMusicState(storage, state) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(sanitizeMusicState(state)));
    return true;
  } catch {
    return false;
  }
}

// 새 상태를 돌려준다(원본은 안 바꾼다)
export function pushRecent(state, track) {
  const t = cleanTrack(track);
  if (!t) return state;
  return {
    ...state,
    recent: [t, ...state.recent.filter((x) => x.id !== t.id)].slice(0, MAX_RECENT),
  };
}

// 최근 목록에 있는 곡의 제목을 고친다(링크로 튼 곡은 처음에 제목을 모른다)
export function retitle(state, id, title) {
  const clean = typeof title === 'string' ? title.trim().slice(0, 200) : '';
  if (!clean) return state;
  const fix = (x) => (x.id === id && x.title === PLACEHOLDER_TITLE ? { ...x, title: clean } : x);
  return { ...state, recent: state.recent.map(fix), favorites: state.favorites.map(fix) };
}

export const isFavorite = (state, id) => state.favorites.some((x) => x.id === id);

export function toggleFavorite(state, track) {
  const t = cleanTrack(track);
  if (!t) return state;
  if (isFavorite(state, t.id)) {
    return { ...state, favorites: state.favorites.filter((x) => x.id !== t.id) };
  }
  return { ...state, favorites: [t, ...state.favorites].slice(0, MAX_FAVORITES) };
}

// ---- 다음 곡 ----

// 다음 곡을 고른다: 지금 듣는 목록(queue) 안에서 다음, 끝이면 처음으로. 목록에 다른 곡이 없으면 최근 목록에서.
// 고를 곡이 없으면 null.
export function nextTrack(queue, currentId, recent = []) {
  const q = Array.isArray(queue) ? queue : [];
  const i = q.findIndex((t) => t.id === currentId);
  if (q.length > 1 || (q.length === 1 && i < 0)) {
    return q[i < 0 ? 0 : (i + 1) % q.length];
  }
  return recent.find((t) => t.id !== currentId) ?? null;
}

// ---- 화면 값 ----

// 컨트롤러 스냅샷 -> 패널이 그릴 값. status: idle | loading | playing | paused | error
export function musicView(snap) {
  const { status, held, track, searchEnabled } = snap;
  const playing = status === 'playing' || status === 'loading';
  let playLabel = MUSIC_TEXT.play;
  if (playing) playLabel = MUSIC_TEXT.pause;
  else if (track && (held || status === 'paused')) playLabel = MUSIC_TEXT.resume;
  let line = MUSIC_TEXT.idle;
  if (track) line = track.title;
  if (status === 'loading') line = MUSIC_TEXT.loading;
  if (held && track) line = `${MUSIC_TEXT.held}: ${track.title}`;
  return {
    line,
    playLabel,
    playing,
    canPlay: !!track,
    canNext: !!snap.canNext,
    placeholder: searchEnabled ? MUSIC_TEXT.inputKey : MUSIC_TEXT.inputNoKey,
    goLabel: searchEnabled ? MUSIC_TEXT.go : MUSIC_TEXT.goLink,
    note: searchEnabled ? '' : MUSIC_TEXT.noKeyNote,
    favOn: !!track && snap.favorite,
    favLabel: track && snap.favorite ? MUSIC_TEXT.unfav : MUSIC_TEXT.fav,
  };
}
