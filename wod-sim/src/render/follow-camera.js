// 월드 추적 카메라: 남쪽(+z)에서 북쪽(-z)을 비스듬히 내려다보는 고정 쿼터뷰가 선수를 부드럽게 따라간다.
// 순수 함수만 있다. three.js 도 DOM 도 모른다(바깥이 결과 좌표를 카메라에 옮긴다).
//
// 좌표 약속은 src/world/map.js 와 같다: 화면 위 = -z, 오른쪽 = +x. 카메라는 보는 점의 +z 쪽 위에 있다.
// 거리는 화면 비율에 따라 달라진다: 세로 폰(좁은 화면)은 멀어져서 가로로도 어느 정도 보이게 한다.
// 보는 점은 맵 안으로 clamp 해서 맵 가장자리 밖이 화면 가득 비치지 않게 한다(맵이 화면보다 작으면 가운데에 둔다).

export const FOV_DEG = 38; // 세로 시야각. scene.js 의 카메라와 같다
const RAD = Math.PI / 180;
const TAN_V = Math.tan((FOV_DEG * RAD) / 2);

// 장소별 카메라 값
//   base      가로로 넓은 화면(가로 폰, PC)에서 보는 점까지의 거리(m)
//   minHalfW  어떤 화면이든 보는 점 높이에서 좌우로 이만큼(m)은 보이게 하는 최소 반폭
//   max       거리 상한(m)
//   elev      내려다보는 각(도). 90 이면 바로 위
//   shiftZ    보는 점을 선수보다 이만큼 북쪽(-z)에 둔다(앞쪽을 더 보여 준다, 아래 HUD 에 안 가리게)
//   pad       (선택) 보는 점이 갈 수 있는 범위를 맵 사방으로 이만큼(m) 넓힌다. 작은 방에서 먼 벽 쪽까지 화면에 담는다
export const CAMERA_CFG = {
  town: { base: 12.5, minHalfW: 4.6, max: 22, elev: 52, shiftZ: -0.8 },
  // 실제 동네: 앞길과 이정표가 보이도록 더 멀리, 더 위에서 본다
  realTown: { base: 21, minHalfW: 7.5, max: 34, elev: 58, shiftZ: -3.2 },
  home: { base: 8.2, minHalfW: 3.7, max: 16, elev: 54, shiftZ: -0.3 },
  box: { base: 12.5, minHalfW: 4.8, max: 18, elev: 66, shiftZ: -1.2, pad: 2 },
};
export const FOLLOW_RATE = 6; // 1/초. 클수록 빨리 붙는다(지수 보간)

// 화면 비율과 장소 값에서 카메라 제원을 구한다
export function cameraSpec(aspect, cfg) {
  const a = Math.max(0.2, aspect);
  const need = cfg.minHalfW / (TAN_V * a); // 반폭을 지키려면 필요한 거리
  const dist = Math.min(cfg.max, Math.max(cfg.base, need));
  const el = cfg.elev * RAD;
  const height = dist * Math.sin(el);
  const back = dist * Math.cos(el);
  // 보는 점에서 화면 가장자리까지 바닥 위 범위(m)
  const half = TAN_V * a * dist; // 보는 점 깊이에서 화면 반폭(m)
  const top = Math.max(1, cfg.elev - FOV_DEG / 2); // 화면 위 가장자리 광선이 바닥을 내려다보는 각(도)
  const bottom = cfg.elev + FOV_DEG / 2;
  const reachTop = height / Math.tan(top * RAD); // 카메라 발치에서 위쪽 끝까지
  const reachBottom = bottom >= 89.5 ? 0 : height / Math.tan(bottom * RAD);
  return {
    dist,
    height,
    back,
    half,
    north: Math.max(0, reachTop - back), // 보는 점에서 화면 위 끝까지 북쪽 거리
    south: Math.max(0, back - reachBottom), // 보는 점에서 화면 아래 끝까지 남쪽 거리
  };
}

// 한 축 clamp: 범위가 보이는 폭보다 좁으면 가운데
function clampAxis(v, min, max, before, after) {
  const lo = min + before;
  const hi = max - after;
  if (lo > hi) return (min + max) / 2;
  return Math.min(hi, Math.max(lo, v));
}

// 보는 점을 맵 안으로 clamp(보이는 범위의 일부만 요구한다: 먼 가장자리는 맵 밖 바닥이 이어 그려져 있다)
export function clampTarget(x, z, spec, bounds, strict = 0.85) {
  return {
    x: clampAxis(x, bounds.minX, bounds.maxX, spec.half * strict, spec.half * strict),
    z: clampAxis(z, bounds.minZ, bounds.maxZ, spec.north * strict * 0.7, spec.south * strict),
  };
}

// 카메라 한 걸음. prev 가 null 이면 바로 붙는다(장소가 바뀌었을 때).
// 돌려주는 값: { tx, tz }(보는 점, 바닥), pos:{x,y,z}(카메라 자리), spec.
export function followCamera(prev, player, { aspect, place, bounds, dt }) {
  const cfg = CAMERA_CFG[place] ?? CAMERA_CFG.town;
  const spec = cameraSpec(aspect, cfg);
  const pad = cfg.pad ?? 0;
  const area = pad
    ? {
        minX: bounds.minX - pad,
        maxX: bounds.maxX + pad,
        minZ: bounds.minZ - pad,
        maxZ: bounds.maxZ + pad,
      }
    : bounds;
  const goal = clampTarget(player.x, player.z + cfg.shiftZ, spec, area);
  let tx = goal.x;
  let tz = goal.z;
  if (prev) {
    const k = 1 - Math.exp(-FOLLOW_RATE * Math.max(0, dt));
    tx = prev.tx + (goal.x - prev.tx) * k;
    tz = prev.tz + (goal.z - prev.tz) * k;
  }
  return { tx, tz, pos: { x: tx, y: spec.height, z: tz + spec.back }, spec };
}
