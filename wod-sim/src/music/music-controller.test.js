import { describe, expect, it, vi } from 'vitest';
import { createMusicController } from './music-controller.js';
import { PLACEHOLDER_TITLE, STORAGE_KEY } from './music-model.js';

const ID = 'dQw4w9WgXcQ';
const tr = (n) => ({ id: String(n).padStart(11, 'a'), title: `곡 ${n}`, channel: 'ch' });

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

// 유튜브 대신 쓰는 가짜 어댑터: 부른 일을 적어 두고, 상태 알림은 시험이 직접 보낸다
function setup({ search = null, storage = fakeStorage(), loadFails = false } = {}) {
  const log = [];
  let handlers = null;
  const player = {
    load: vi.fn(async (id) => {
      log.push(['load', id]);
      if (loadFails) throw new Error('no youtube');
    }),
    play: vi.fn(() => log.push(['play'])),
    pause: vi.fn(() => log.push(['pause'])),
    setVolume: vi.fn((v) => log.push(['vol', v])),
    title: vi.fn(() => 'API 제목'),
  };
  const c = createMusicController({
    storage,
    search,
    makePlayer: (h) => {
      handlers = h;
      return player;
    },
  });
  return { c, player, log, storage, h: () => handlers };
}

describe('재생', () => {
  it('곡을 고르면 불러오고 최근에 쌓고 저장한다', () => {
    const { c, player, storage } = setup();
    expect(c.play(tr(1), [tr(1), tr(2)])).toBe(true);
    expect(player.load).toHaveBeenCalledWith(tr(1).id);
    expect(c.snapshot().status).toBe('loading');
    expect(c.snapshot().recent[0].id).toBe(tr(1).id);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)).recent[0].id).toBe(tr(1).id);
  });
  it('플레이어가 playing 을 알리면 재생 중', () => {
    const { c, h } = setup();
    c.play(tr(1));
    h().onState('playing');
    expect(c.snapshot().status).toBe('playing');
  });
  it('토글: 재생 중이면 멈추고 멈춰 있으면 이어 튼다', () => {
    const { c, player, h } = setup();
    c.play(tr(1));
    h().onState('playing');
    c.toggle();
    expect(player.pause).toHaveBeenCalled();
    expect(c.snapshot().status).toBe('paused');
    c.toggle();
    expect(player.play).toHaveBeenCalled();
    expect(c.snapshot().status).toBe('loading');
  });
  it('곡이 없을 때 토글과 다음은 아무 일도 안 한다', () => {
    const { c, player } = setup();
    c.toggle();
    expect(c.next()).toBe(false);
    expect(player.play).not.toHaveBeenCalled();
  });
  it('다음 곡: 목록 순서대로 돌고 끝나면(ended) 저절로 다음', () => {
    const { c, player, h } = setup();
    c.play(tr(1), [tr(1), tr(2), tr(3)]);
    c.next();
    expect(player.load).toHaveBeenLastCalledWith(tr(2).id);
    h().onState('ended');
    expect(player.load).toHaveBeenLastCalledWith(tr(3).id);
    h().onState('ended');
    expect(player.load).toHaveBeenLastCalledWith(tr(1).id);
  });
  it('한 곡뿐이면 최근 목록에서 다음 곡을 고른다', () => {
    const { c, player } = setup();
    c.play(tr(1));
    c.play(tr(2));
    c.play(tr(1), [tr(1)]);
    c.next();
    expect(player.load).toHaveBeenLastCalledWith(tr(2).id);
  });
  it('링크로 튼 곡은 플레이어가 알려 준 제목으로 고친다', () => {
    const { c, h } = setup();
    return c.submit(`https://youtu.be/${ID}`).then(() => {
      expect(c.snapshot().track.title).toBe(PLACEHOLDER_TITLE);
      h().onState('playing');
      expect(c.snapshot().track.title).toBe('API 제목');
      expect(c.snapshot().recent[0].title).toBe('API 제목');
    });
  });
  it('불러오기가 실패하면 오류 글', async () => {
    const { c } = setup({ loadFails: true });
    c.play(tr(1));
    await Promise.resolve();
    await Promise.resolve();
    expect(c.snapshot().status).toBe('error');
    expect(c.snapshot().message).toContain('플레이어');
  });
  it('못 트는 곡(퍼가기 막힘)은 이유를 남기고 다음으로 넘어간다', () => {
    const { c, player, h } = setup();
    c.play(tr(1), [tr(1), tr(2)]);
    h().onError(150);
    expect(player.load).toHaveBeenLastCalledWith(tr(2).id);
    expect(c.snapshot().message).toContain('퍼가기');
  });
  it('모든 곡이 오류여도 무한히 넘기지 않는다', () => {
    const { c, player, h } = setup();
    c.play(tr(1), [tr(1), tr(2)]);
    h().onError(100);
    h().onError(100);
    h().onError(100);
    expect(player.load).toHaveBeenCalledTimes(2);
    expect(c.snapshot().status).toBe('error');
  });
});

describe('장면', () => {
  it('운동 장면에 들어가면 멈추고, 나와도 저절로 켜지지 않으며, 클릭하면 이어 듣는다', () => {
    const { c, player, h } = setup();
    c.play(tr(1));
    h().onState('playing');
    c.setScene('gym');
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(c.snapshot().status).toBe('paused');
    expect(c.snapshot().held).toBe(true);
    c.setScene('world');
    expect(c.snapshot().held).toBe(false);
    expect(c.snapshot().status).toBe('paused');
    expect(player.play).not.toHaveBeenCalled();
    c.toggle();
    expect(player.play).toHaveBeenCalledTimes(1);
  });
  it('운동 장면에서는 재생, 다음, 곡 고르기가 막힌다', () => {
    const { c, player } = setup();
    c.setScene('gym');
    expect(c.play(tr(1))).toBe(false);
    c.toggle();
    expect(player.load).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });
  it('불러오는 사이 운동 장면에 들어가면, 늦게 온 playing 을 다시 멈춘다', () => {
    const { c, player, h } = setup();
    c.play(tr(1));
    c.setScene('gym');
    player.pause.mockClear();
    h().onState('playing');
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(c.snapshot().status).toBe('paused');
  });
  it('이미 멈춰 있으면 장면이 바뀌어도 멈춤 호출이 없다', () => {
    const { c, player } = setup();
    c.setScene('gym');
    c.setScene('world');
    expect(player.pause).not.toHaveBeenCalled();
  });
});

describe('입력 제출', () => {
  it('빈 글은 아무 일도 없다', async () => {
    const { c, player } = setup();
    expect(await c.submit('  ')).toEqual({ kind: 'empty' });
    expect(player.load).not.toHaveBeenCalled();
  });
  it('링크는 키가 없어도 재생된다', async () => {
    const { c, player } = setup();
    expect(await c.submit(`https://www.youtube.com/watch?v=${ID}`)).toEqual({ kind: 'link' });
    expect(player.load).toHaveBeenCalledWith(ID);
  });
  it('이미 알던 곡의 링크는 아는 제목을 쓴다', async () => {
    const { c } = setup();
    c.play({ id: ID, title: '아는 곡', channel: 'x' });
    await c.submit(`https://youtu.be/${ID}`);
    expect(c.snapshot().track.title).toBe('아는 곡');
  });
  it('유튜브 주소인데 영상이 아니면 안내', async () => {
    const { c, player } = setup();
    expect((await c.submit('https://www.youtube.com/@someone')).kind).toBe('badLink');
    expect(c.snapshot().message).toContain('링크');
    expect(player.load).not.toHaveBeenCalled();
  });
  it('키가 없으면 검색어는 막고 안내', async () => {
    const { c } = setup();
    expect((await c.submit('운동 노래')).kind).toBe('nokey');
    expect(c.snapshot().searchEnabled).toBe(false);
    expect(c.snapshot().message).toContain('키');
  });
  it('키가 있으면 검색하고 결과를 쥔다', async () => {
    const search = vi.fn(async () => ({ ok: true, items: [tr(1), tr(2)] }));
    const { c } = setup({ search });
    const r = await c.submit('운동 노래');
    expect(search).toHaveBeenCalledWith('운동 노래');
    expect(r).toEqual({ kind: 'search', count: 2 });
    expect(c.snapshot().found).toHaveLength(2);
    expect(c.snapshot().foundSeq).toBe(1);
    expect(c.snapshot().busy).toBe(false);
  });
  it('검색 결과가 비면 안내, 실패하면 이유 글', async () => {
    const empty = setup({ search: async () => ({ ok: true, items: [] }) });
    await empty.c.submit('없는');
    expect(empty.c.snapshot().message).toContain('없어요');
    const quota = setup({ search: async () => ({ ok: false, kind: 'apiQuota' }) });
    await quota.c.submit('x');
    expect(quota.c.snapshot().message).toContain('한도');
    const boom = setup({
      search: async () => {
        throw new Error('offline');
      },
    });
    await boom.c.submit('x');
    expect(boom.c.snapshot().message).toContain('닿지');
    expect(boom.c.snapshot().busy).toBe(false);
  });
});

describe('볼륨과 즐겨찾기', () => {
  it('볼륨은 0~100 으로 맞춰 저장하고 플레이어에 넘긴다', () => {
    const { c, player, storage } = setup();
    c.setVolume(150);
    expect(player.setVolume).toHaveBeenLastCalledWith(100);
    c.setVolume(-1);
    expect(c.snapshot().volume).toBe(0);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)).volume).toBe(0);
  });
  it('저장된 볼륨과 목록으로 시작한다', () => {
    const storage = fakeStorage();
    const a = setup({ storage });
    a.c.play(tr(1));
    a.c.toggleFav();
    a.c.setVolume(25);
    const b = setup({ storage });
    expect(b.c.snapshot().volume).toBe(25);
    expect(b.c.snapshot().favorites[0].id).toBe(tr(1).id);
    expect(b.c.snapshot().recent[0].id).toBe(tr(1).id);
    expect(b.player.setVolume).toHaveBeenCalledWith(25);
  });
  it('즐겨찾기를 켜고 끈다', () => {
    const { c } = setup();
    c.play(tr(1));
    c.toggleFav();
    expect(c.snapshot().favorite).toBe(true);
    c.toggleFav();
    expect(c.snapshot().favorite).toBe(false);
  });
  it('저장소가 막혀 있어도 돈다', () => {
    const boom = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    const { c } = setup({ storage: boom });
    expect(c.play(tr(1))).toBe(true);
    c.setVolume(10);
  });
  it('구독자는 바뀔 때마다 새 값을 받는다', () => {
    const { c } = setup();
    const seen = [];
    const off = c.subscribe((s) => seen.push(s.status));
    c.play(tr(1));
    off();
    c.setVolume(5);
    expect(seen).toEqual(['idle', 'loading']);
  });
});
