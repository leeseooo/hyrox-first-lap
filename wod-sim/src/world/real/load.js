// 실제 동네 데이터 불러오기. 데이터 파일(wod-sim/local/town-data.json)은 개인 위치 정보라 git 에 올리지 않는다.
// 파일이 없거나 모양이 틀리면 조용히 null 을 돌려주고, 게임은 기존 로우폴리 동네로 돈다(CI 와 새 클론도 그렇다).
//
// 번들러 호환: import.meta.glob 은 없는 파일이면 빈 객체를 준다(빌드가 깨지지 않는다).
// 개발 서버(DEV)에서만 읽는다. 배포 빌드에는 이 파일이 들어가지 않게 DEV 가 아니면 glob 자체를 빈 객체로 둔다.

import { TOWN_DATA_VERSION } from './schema.js';

const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isPts = (a, min) => Array.isArray(a) && a.length >= min && a.every(isPt);

// 쓸 수 있는 모양인지(전부 따지지는 않고 코어가 읽는 칸만). 어긋나면 이유 글을, 괜찮으면 null.
export function townDataProblem(d) {
  if (!d || typeof d !== 'object') return '데이터가 객체가 아니다';
  if (d.version !== TOWN_DATA_VERSION) return `버전이 ${TOWN_DATA_VERSION} 이 아니다`;
  const b = d.bounds;
  if (!b || ![b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite)) return 'bounds 가 이상하다';
  if (!(b.maxX > b.minX && b.maxZ > b.minZ)) return 'bounds 가 비었다';
  for (const k of ['home', 'gym']) {
    const o = d[k];
    if (!o || ![o.x, o.z, o.yaw, o.doorX, o.doorZ].every(Number.isFinite))
      return `${k} 가 이상하다`;
  }
  if (!Array.isArray(d.buildings) || !d.buildings.every((x) => isPts(x?.pts, 3))) {
    return 'buildings 가 이상하다';
  }
  if (!Array.isArray(d.roads) || !d.roads.every((r) => isPts(r?.pts, 2)))
    return 'roads 가 이상하다';
  const rt = d.route;
  if (!rt || !isPts(rt.pts, 2) || !Array.isArray(rt.steps ?? [])) return 'route 가 이상하다';
  return null;
}

// glob 결과({ 경로: 모듈 또는 JSON })에서 데이터 하나를 꺼낸다. 없거나 틀리면 null.
// 시험은 glob 대신 이것에 직접 넣어 본다.
export function pickTownData(found, warn = () => {}) {
  const first = Object.values(found ?? {})[0];
  if (first === undefined) return null;
  const data = first?.default ?? first;
  const problem = townDataProblem(data);
  if (problem) {
    warn(`실제 동네 데이터를 못 쓴다(${problem}). 로우폴리 동네로 돈다.`);
    return null;
  }
  return data;
}

// 경로는 이 파일 기준이다: src/world/real/ -> wod-sim/local/town-data.json
const found = import.meta.env.DEV
  ? import.meta.glob('../../../local/town-data.json', { import: 'default' })
  : {};

export async function loadTownData() {
  const loaders = Object.values(found);
  if (loaders.length === 0) return null;
  try {
    const data = await loaders[0]();
    return pickTownData({ town: data }, (m) => console.warn(m));
  } catch {
    return null;
  }
}
