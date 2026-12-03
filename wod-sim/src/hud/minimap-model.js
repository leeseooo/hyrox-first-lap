// 미니맵 모델: 어느 구역을 얼마나 크게 보여 줄지, 도로 모양, 월드 좌표를 화면 좌표로 옮기는 계산. 순수 함수만 있다(DOM 을 모른다).
// 북쪽이 위다: 화면 위 = -z, 오른쪽 = +x (월드 약속과 같다).
//
// 지도는 데이터를 한 번 비트맵으로 미리 그려 두고(bake) 매 프레임 필요한 부분만 잘라 쓴다.
//   bake 는 월드 사각형 { x0, z0, x1, z1 } 을 ppm(m 당 픽셀) 로 그린 그림이다.

export const MINI_SPAN_M = 120; // 작은 지도가 보여 주는 한 변(m). 내 주변 120 m
export const BAKE_MARGIN_M = 30; // 맵 가장자리 밖으로 더 그리는 폭(m)
export const BAKE_MAX_PX = 2400; // 미리 그린 그림의 긴 변 상한(픽셀)
export const BAKE_MIN_PPM = 1.2;
export const BAKE_MAX_PPM = 4;

// 도로 모양: 색, 최소 폭(m, 가는 길도 보이게), 그리는 순서(작은 것이 먼저 = 아래)
const ROAD_STYLE = {
  footway: { color: '#e9e3d2', minW: 2.2, order: 0 },
  steps: { color: '#e9e3d2', minW: 2.2, order: 0 },
  pedestrian: { color: '#e4ddc9', minW: 3, order: 1 },
  service: { color: '#bfc3c8', minW: 4.2, order: 2 },
  residential: { color: '#b4b9bf', minW: 5.5, order: 3 },
  tertiary: { color: '#a4aab1', minW: 8, order: 4 },
  secondary: { color: '#979ea6', minW: 12, order: 5 },
  primary: { color: '#8a929b', minW: 15, order: 6 },
  trunk: { color: '#7d868f', minW: 18, order: 7 },
};
export function roadStyle(cls) {
  return ROAD_STYLE[cls] ?? ROAD_STYLE.service;
}
// 도로를 그릴 폭(m): 실제 폭과 최소 폭 중 큰 쪽. 큰 길일수록 굵게 보인다.
export function roadDrawWidth(road) {
  return Math.max(road.width, roadStyle(road.cls).minW);
}

const AREA_COLOR = {
  park: '#9bc97c',
  wood: '#88b86a',
  water: '#9cc9e3',
  school: '#e3d9a8',
  parking: '#cdcdcd',
  railway: '#c7c0b6',
};
export function areaColor(kind) {
  return AREA_COLOR[kind] ?? null; // 그 밖의 구역(주거, 상업...)은 바탕색 그대로
}

export const MAP_COLORS = {
  ground: '#e6e1d1',
  building: '#6a4a36',
  buildingEdge: '#4a3224',
  route: '#ffd23f',
  routeCasing: 'rgba(60, 40, 0, 0.75)',
  routeDone: 'rgba(255, 210, 63, 0.35)',
  me: '#ffffff',
  meEdge: '#1f2937',
  home: '#2b6cb0',
  gym: '#e53e3e',
};

// 월드 범위(bounds)에 여백을 더한 미리 그림 사각형과 ppm
export function bakeSpec(bounds, margin = BAKE_MARGIN_M) {
  const x0 = bounds.minX - margin;
  const z0 = bounds.minZ - margin;
  const x1 = bounds.maxX + margin;
  const z1 = bounds.maxZ + margin;
  const long = Math.max(x1 - x0, z1 - z0);
  const ppm = Math.min(BAKE_MAX_PPM, Math.max(BAKE_MIN_PPM, BAKE_MAX_PX / long));
  return {
    x0,
    z0,
    x1,
    z1,
    ppm,
    w: Math.ceil((x1 - x0) * ppm),
    h: Math.ceil((z1 - z0) * ppm),
  };
}

// 지도가 보여 줄 월드 사각형. 작게: 내 주변 span m 정사각형(가로세로비 aspect 로 세로를 맞춤). 크게: 맵 전체(바깥 여백 포함)
export function viewRect({ big, px, pz, bounds, aspect = 1, span = MINI_SPAN_M }) {
  if (big) {
    const w = bounds.maxX - bounds.minX + 2 * 12;
    const h = bounds.maxZ - bounds.minZ + 2 * 12;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minZ + bounds.maxZ) / 2;
    // 캔버스 가로세로비에 맞춰 더 긴 쪽에 맞춘다
    let vw = w;
    let vh = w / aspect;
    if (vh < h) {
      vh = h;
      vw = h * aspect;
    }
    return { x0: cx - vw / 2, z0: cz - vh / 2, x1: cx + vw / 2, z1: cz + vh / 2 };
  }
  const hw = span / 2;
  const hh = span / aspect / 2;
  return { x0: px - hw, z0: pz - hh, x1: px + hw, z1: pz + hh };
}

// view 를 미리 그린 그림(bake)에서 잘라 캔버스(cw x ch)에 그릴 때의 원본 사각형(sx, sy, sw, sh)과 대상 사각형(dx, dy, dw, dh).
// 그림 밖 부분은 잘라 내고 그만큼 대상도 줄여, drawImage 가 범위 밖 원본을 받지 않게 한다. 겹치는 곳이 없으면 null.
export function cropFor(view, bake, cw, ch) {
  const vw = view.x1 - view.x0;
  const vh = view.z1 - view.z0;
  const ix0 = Math.max(view.x0, bake.x0);
  const iz0 = Math.max(view.z0, bake.z0);
  const ix1 = Math.min(view.x1, bake.x1);
  const iz1 = Math.min(view.z1, bake.z1);
  if (ix1 <= ix0 || iz1 <= iz0) return null;
  return {
    sx: (ix0 - bake.x0) * bake.ppm,
    sy: (iz0 - bake.z0) * bake.ppm,
    sw: (ix1 - ix0) * bake.ppm,
    sh: (iz1 - iz0) * bake.ppm,
    dx: ((ix0 - view.x0) / vw) * cw,
    dy: ((iz0 - view.z0) / vh) * ch,
    dw: ((ix1 - ix0) / vw) * cw,
    dh: ((iz1 - iz0) / vh) * ch,
  };
}

// 월드 좌표 -> 캔버스 좌표
export function toCanvas(view, cw, ch, x, z) {
  return {
    x: ((x - view.x0) / (view.x1 - view.x0)) * cw,
    y: ((z - view.z0) / (view.z1 - view.z0)) * ch,
  };
}

// 점이 캔버스 밖이면 가장자리 안쪽(pad)으로 끌어다 놓는다. 밖이었으면 clamped 가 true.
export function clampToCanvas(p, cw, ch, pad) {
  const x = Math.min(cw - pad, Math.max(pad, p.x));
  const y = Math.min(ch - pad, Math.max(pad, p.y));
  return { x, y, clamped: x !== p.x || y !== p.y };
}

// 큰 지도의 CSS 크기(px): 화면에서 차지할 수 있는 만큼, 맵 가로세로비를 지킨다.
export function bigMapSize(vw, vh, bounds) {
  const aspect = (bounds.maxX - bounds.minX + 24) / (bounds.maxZ - bounds.minZ + 24);
  const maxW = Math.min(vw - 32, 560);
  const maxH = Math.max(120, vh * (vh <= 520 ? 0.7 : 0.55));
  let w = maxW;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  return { w: Math.round(w), h: Math.round(h), aspect };
}

// 작은 지도의 CSS 크기(px). 폰은 작게
export function smallMapSize(vw, vh) {
  const s = vw <= 600 || vh <= 520 ? 104 : 148;
  return { w: s, h: s, aspect: 1 };
}
