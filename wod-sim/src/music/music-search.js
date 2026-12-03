// 유튜브 검색(YouTube Data API v3 search.list)과 로컬 키 설정 읽기. 네트워크는 fetch 를 받아서 쓴다(시험은 가짜를 넣는다).
//
// 키 파일은 저장소가 공개라 git 에 올리지 않는다: wod-sim/local/music.config.json (.gitignore 의 wod-sim/local/ 에 걸려 있다).
// 파일 모양(예시):
//   { "apiKey": "<YouTube Data API v3 키>" }
// 키는 Google Cloud 콘솔에서 YouTube Data API v3 를 켜고 만든다. 개발 서버(DEV)에서만 읽고 배포 빌드에는 들어가지 않는다.
// 쿼터: search.list 한 번이 100 단위, 하루 기본 10,000 단위(검색 약 100번). 영상 재생은 쿼터를 쓰지 않는다.

import {
  SEARCH_MAX,
  parseMusicConfig,
  parseSearchResponse,
  searchErrorKind,
  searchUrl,
} from './music-model.js';

// 검색 함수를 만든다. apiKey 가 없으면 null(컨트롤러가 검색을 막는다).
export function createSearch({
  apiKey,
  fetchFn = globalThis.fetch?.bind(globalThis),
  max = SEARCH_MAX,
}) {
  if (!apiKey || typeof fetchFn !== 'function') return null;
  return async function search(query) {
    let res;
    try {
      res = await fetchFn(searchUrl(query, apiKey, max));
    } catch {
      return { ok: false, kind: 'network' };
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* 본문이 JSON 이 아니다 */
    }
    if (!res.ok || json?.error) return { ok: false, kind: searchErrorKind(json, res.status) };
    return { ok: true, items: parseSearchResponse(json) };
  };
}

// glob 결과({ 경로: 모듈 }) 에서 설정 하나를 꺼낸다. 없거나 틀리면 null. 시험은 glob 대신 이것에 직접 넣는다.
export function pickMusicConfig(found) {
  const first = Object.values(found ?? {})[0];
  return first === undefined ? null : parseMusicConfig(first);
}

// 경로는 이 파일 기준이다: src/music/ -> wod-sim/local/music.config.json (없으면 빈 객체)
const found = import.meta.env.DEV
  ? import.meta.glob('../../local/music.config.json', { import: 'default' })
  : {};

export async function loadMusicConfig() {
  const loaders = Object.values(found);
  if (loaders.length === 0) return null;
  try {
    return pickMusicConfig({ music: await loaders[0]() });
  } catch {
    return null;
  }
}
