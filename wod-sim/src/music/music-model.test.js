import { describe, expect, it } from 'vitest';
import {
  MAX_FAVORITES,
  MAX_RECENT,
  PLACEHOLDER_TITLE,
  STORAGE_KEY,
  clampVolume,
  decodeEntities,
  defaultMusicState,
  isFavorite,
  loadMusicState,
  musicView,
  nextTrack,
  parseMusicConfig,
  parseSearchResponse,
  parseVideoId,
  pushRecent,
  retitle,
  sanitizeMusicState,
  saveMusicState,
  searchErrorKind,
  searchUrl,
  toggleFavorite,
} from './music-model.js';

const ID = 'dQw4w9WgXcQ';
const tr = (n, extra = {}) => ({
  id: String(n).padStart(11, 'a'),
  title: `곡 ${n}`,
  channel: 'ch',
  ...extra,
});

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    map: m,
  };
}

describe('parseVideoId', () => {
  it('여러 모양의 유튜브 링크에서 ID 를 뽑는다', () => {
    const urls = [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/watch?v=${ID}&list=PLx&t=30s`,
      `https://youtu.be/${ID}?si=abc`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}&feature=share`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `youtube.com/watch?v=${ID}`,
      `youtu.be/${ID}`,
      `  https://youtu.be/${ID}  `,
    ];
    for (const u of urls) expect(parseVideoId(u), u).toBe(ID);
  });
  it('유튜브 링크가 아니면 null', () => {
    const bad = [
      '',
      '   ',
      '운동할 때 듣는 노래',
      ID, // 덜렁 ID 는 검색어와 헷갈리므로 링크로 치지 않는다
      'https://example.com/watch?v=' + ID,
      'https://evil.com/youtu.be/' + ID,
      'https://www.youtube.com/watch',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/@channel',
      'https://youtu.be/',
      'javascript:alert(1)',
      null,
      undefined,
      42,
    ];
    for (const u of bad) expect(parseVideoId(u), String(u)).toBeNull();
  });
});

describe('검색 주소와 응답 변환', () => {
  it('searchUrl 은 키와 검색어를 안전하게 붙인다', () => {
    const u = new URL(searchUrl('  힙합 & 믹스 ', 'KEY123', 5));
    expect(u.origin + u.pathname).toBe('https://www.googleapis.com/youtube/v3/search');
    expect(u.searchParams.get('q')).toBe('힙합 & 믹스');
    expect(u.searchParams.get('key')).toBe('KEY123');
    expect(u.searchParams.get('type')).toBe('video');
    expect(u.searchParams.get('videoEmbeddable')).toBe('true');
    expect(u.searchParams.get('maxResults')).toBe('5');
  });
  it('decodeEntities', () => {
    expect(decodeEntities('Tom &amp; Jerry &#39;s &quot;mix&quot; &#x41;')).toBe(
      'Tom & Jerry \'s "mix" A',
    );
    expect(decodeEntities('&unknown; 그대로')).toBe('&unknown; 그대로');
    expect(decodeEntities(undefined)).toBe('');
  });
  it('parseSearchResponse 는 모양을 곡 목록으로 바꾸고 이상한 칸은 버린다', () => {
    const json = {
      items: [
        { id: { videoId: ID }, snippet: { title: 'A &amp; B', channelTitle: 'Chan &#39;s' } },
        { id: { videoId: ID }, snippet: { title: '중복' } },
        { id: { channelId: 'x' }, snippet: { title: '채널' } },
        { id: { videoId: 'bad' }, snippet: { title: '짧은 ID' } },
        { id: { videoId: 'abcdefghijk' }, snippet: {} },
        null,
      ],
    };
    expect(parseSearchResponse(json)).toEqual([
      { id: ID, title: 'A & B', channel: "Chan 's" },
      { id: 'abcdefghijk', title: PLACEHOLDER_TITLE, channel: '' },
    ]);
    expect(parseSearchResponse({})).toEqual([]);
    expect(parseSearchResponse(null)).toEqual([]);
  });
  it('searchErrorKind', () => {
    expect(searchErrorKind({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)).toBe(
      'apiQuota',
    );
    expect(searchErrorKind({ error: { errors: [{ reason: 'keyInvalid' }] } }, 400)).toBe('apiKey');
    expect(searchErrorKind({ error: { errors: [{ reason: 'ipRefererBlocked' }] } }, 403)).toBe(
      'apiKey',
    );
    expect(searchErrorKind({ error: { message: 'x' } }, 403)).toBe('apiKey');
    expect(searchErrorKind(null, 500)).toBe('apiOther');
  });
  it('parseMusicConfig 는 키가 있을 때만 쓴다', () => {
    expect(parseMusicConfig({ apiKey: ' AIzaSyExample12345 ' })).toEqual({
      apiKey: 'AIzaSyExample12345',
    });
    expect(parseMusicConfig({ default: { apiKey: 'AIzaSyExample12345' } })).toEqual({
      apiKey: 'AIzaSyExample12345',
    });
    for (const bad of [
      null,
      {},
      { apiKey: '' },
      { apiKey: 'short' },
      { apiKey: 5 },
      { apiKey: 'a b c d e f g h i j k' },
    ]) {
      expect(parseMusicConfig(bad)).toBeNull();
    }
  });
});

describe('저장과 목록 정리', () => {
  it('clampVolume', () => {
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(250)).toBe(100);
    expect(clampVolume('40')).toBe(40);
    expect(clampVolume('abc')).toBe(60);
  });
  it('sanitize 는 틀린 칸과 중복을 버리고 상한을 지킨다', () => {
    const many = Array.from({ length: 40 }, (_, i) => tr(i));
    const s = sanitizeMusicState({
      recent: [tr(1), tr(1), { id: 'bad' }, null, ...many],
      favorites: many.concat(Array.from({ length: 30 }, (_, i) => tr(100 + i))),
      volume: 300,
    });
    expect(s.recent).toHaveLength(MAX_RECENT);
    expect(new Set(s.recent.map((t) => t.id)).size).toBe(MAX_RECENT);
    expect(s.favorites).toHaveLength(MAX_FAVORITES);
    expect(s.volume).toBe(100);
    expect(sanitizeMusicState('x')).toEqual(defaultMusicState());
    expect(sanitizeMusicState({ recent: 'no' }).recent).toEqual([]);
  });
  it('저장했다 읽는다', () => {
    const st = fakeStorage();
    const state = { recent: [tr(1)], favorites: [tr(2)], volume: 30 };
    expect(saveMusicState(st, state)).toBe(true);
    expect(loadMusicState(st)).toEqual(state);
  });
  it('저장소가 없거나 던지거나 값이 깨져도 기본값으로 돈다', () => {
    const boom = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota');
      },
    };
    expect(loadMusicState(boom)).toEqual(defaultMusicState());
    expect(saveMusicState(boom, defaultMusicState())).toBe(false);
    expect(loadMusicState(null)).toEqual(defaultMusicState());
    expect(saveMusicState(null, defaultMusicState())).toBe(true);
    expect(loadMusicState(fakeStorage({ [STORAGE_KEY]: '{깨짐' }))).toEqual(defaultMusicState());
  });
  it('pushRecent 는 맨 앞으로 옮기고 중복 없이 상한을 지킨다', () => {
    let s = defaultMusicState();
    for (let i = 0; i < 25; i++) s = pushRecent(s, tr(i));
    expect(s.recent).toHaveLength(MAX_RECENT);
    expect(s.recent[0].id).toBe(tr(24).id);
    const again = pushRecent(s, tr(20));
    expect(again.recent[0].id).toBe(tr(20).id);
    expect(again.recent.filter((t) => t.id === tr(20).id)).toHaveLength(1);
    expect(s.recent[0].id).toBe(tr(24).id); // 원본은 그대로
    expect(pushRecent(s, { id: 'bad' })).toBe(s);
  });
  it('toggleFavorite 는 넣고 뺀다', () => {
    let s = toggleFavorite(defaultMusicState(), tr(1));
    expect(isFavorite(s, tr(1).id)).toBe(true);
    s = toggleFavorite(s, tr(2));
    expect(s.favorites.map((t) => t.id)).toEqual([tr(2).id, tr(1).id]);
    s = toggleFavorite(s, tr(1));
    expect(isFavorite(s, tr(1).id)).toBe(false);
  });
  it('retitle 은 제목을 모르던 곡만 고친다', () => {
    let s = pushRecent(defaultMusicState(), { id: ID, title: PLACEHOLDER_TITLE, channel: '' });
    s = retitle(s, ID, '진짜 제목');
    expect(s.recent[0].title).toBe('진짜 제목');
    expect(retitle(s, ID, '다른 제목').recent[0].title).toBe('진짜 제목');
    expect(retitle(s, ID, '  ')).toBe(s);
  });
});

describe('nextTrack', () => {
  const q = [tr(1), tr(2), tr(3)];
  it('목록에서 다음, 끝이면 처음', () => {
    expect(nextTrack(q, tr(1).id).id).toBe(tr(2).id);
    expect(nextTrack(q, tr(3).id).id).toBe(tr(1).id);
  });
  it('목록에 없는 곡이면 첫 곡', () => {
    expect(nextTrack(q, 'zzzzzzzzzzz').id).toBe(tr(1).id);
  });
  it('곡이 하나뿐이면 최근 목록에서 다른 곡', () => {
    expect(nextTrack([tr(1)], tr(1).id, [tr(1), tr(5)]).id).toBe(tr(5).id);
    expect(nextTrack([tr(1)], tr(1).id, [tr(1)])).toBeNull();
    expect(nextTrack([], null, [])).toBeNull();
  });
});

describe('musicView', () => {
  const base = {
    status: 'idle',
    held: false,
    track: null,
    searchEnabled: false,
    favorite: false,
    canNext: false,
  };
  it('키가 없으면 링크 입력 안내와 막는 문구', () => {
    const v = musicView(base);
    expect(v.placeholder).toContain('링크');
    expect(v.note).not.toBe('');
    expect(v.canPlay).toBe(false);
  });
  it('키가 있으면 검색 입력', () => {
    const v = musicView({ ...base, searchEnabled: true });
    expect(v.note).toBe('');
    expect(v.goLabel).toBe('검색');
  });
  it('재생 단추 글: 재생 중 일시정지, 멈춤 이어 듣기', () => {
    const t = tr(1);
    expect(musicView({ ...base, track: t, status: 'playing' }).playLabel).toBe('일시정지');
    expect(musicView({ ...base, track: t, status: 'paused' }).playLabel).toBe('이어 듣기');
    expect(musicView({ ...base, track: t, status: 'paused', held: true }).line).toContain(
      '운동 중',
    );
  });
});
