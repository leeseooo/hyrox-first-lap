import { describe, expect, it, vi } from 'vitest';
import { createSearch, pickMusicConfig } from './music-search.js';

const ID = 'dQw4w9WgXcQ';
const ok = (json) => ({ ok: true, status: 200, json: async () => json });

describe('createSearch', () => {
  it('키가 없으면 null(검색 막힘)', () => {
    expect(createSearch({ apiKey: undefined, fetchFn: vi.fn() })).toBeNull();
    expect(createSearch({ apiKey: 'k'.repeat(12), fetchFn: null })).toBeNull();
  });
  it('가짜 fetch 응답을 곡 목록으로 바꾼다', async () => {
    const fetchFn = vi.fn(async () =>
      ok({ items: [{ id: { videoId: ID }, snippet: { title: '제목' } }] }),
    );
    const search = createSearch({ apiKey: 'k'.repeat(12), fetchFn });
    const r = await search('운동');
    expect(r).toEqual({ ok: true, items: [{ id: ID, title: '제목', channel: '' }] });
    expect(String(fetchFn.mock.calls[0][0])).toContain('q=%EC%9A%B4%EB%8F%99');
  });
  it('한도 초과와 키 오류, 네트워크 실패를 가른다', async () => {
    const quota = createSearch({
      apiKey: 'k'.repeat(12),
      fetchFn: async () => ({
        ok: false,
        status: 403,
        json: async () => ({ error: { errors: [{ reason: 'quotaExceeded' }] } }),
      }),
    });
    expect(await quota('x')).toEqual({ ok: false, kind: 'apiQuota' });
    const badKey = createSearch({
      apiKey: 'k'.repeat(12),
      fetchFn: async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: { errors: [{ reason: 'keyInvalid' }] } }),
      }),
    });
    expect(await badKey('x')).toEqual({ ok: false, kind: 'apiKey' });
    const down = createSearch({
      apiKey: 'k'.repeat(12),
      fetchFn: async () => {
        throw new TypeError('offline');
      },
    });
    expect(await down('x')).toEqual({ ok: false, kind: 'network' });
    const html = createSearch({
      apiKey: 'k'.repeat(12),
      fetchFn: async () => ({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('not json');
        },
      }),
    });
    expect(await html('x')).toEqual({ ok: false, kind: 'apiOther' });
  });
});

describe('pickMusicConfig', () => {
  it('glob 결과에서 키를 꺼낸다. 없으면 null', () => {
    expect(pickMusicConfig({})).toBeNull();
    expect(pickMusicConfig(undefined)).toBeNull();
    expect(pickMusicConfig({ a: { apiKey: 'AIzaSyExample12345' } })).toEqual({
      apiKey: 'AIzaSyExample12345',
    });
    expect(pickMusicConfig({ a: { apiKey: '' } })).toBeNull();
  });
});
