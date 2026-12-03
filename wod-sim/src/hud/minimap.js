// 미니맵의 DOM 쪽(캔버스). 계산은 minimap-model.js 에 있다.
// 지도 그림(도로, 공원, 건물)은 데이터를 받을 때 한 번 큰 비트맵에 미리 굽고(bake),
// 매 프레임에는 보이는 부분을 잘라 붙이고 경로, 집, 박스 깃발, 내 화살표만 얹는다. 북쪽이 위다.
// 그리는 값이 그대로면(안 움직임) 다시 그리지 않는다.

import {
  MAP_COLORS,
  areaColor,
  bakeSpec,
  bigMapSize,
  clampToCanvas,
  cropFor,
  roadDrawWidth,
  roadStyle,
  smallMapSize,
  toCanvas,
  viewRect,
} from './minimap-model.js';

const MAX_DPR = 2;

function pathPoly(ctx, pts, s, ox, oz) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) {
    const x = (pts[i][0] - ox) * s;
    const y = (pts[i][1] - oz) * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function pathLine(ctx, pts, s, ox, oz) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 1) {
    const x = (pts[i][0] - ox) * s;
    const y = (pts[i][1] - oz) * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

// 동네 데이터를 비트맵 한 장으로 굽는다
export function bakeTown(data) {
  const spec = bakeSpec(data.bounds);
  const cv = document.createElement('canvas');
  cv.width = spec.w;
  cv.height = spec.h;
  const ctx = cv.getContext('2d');
  const s = spec.ppm;
  ctx.fillStyle = MAP_COLORS.ground;
  ctx.fillRect(0, 0, spec.w, spec.h);
  for (const a of data.areas ?? []) {
    const c = areaColor(a.kind);
    if (!c || !a.pts?.length) continue;
    ctx.fillStyle = c;
    pathPoly(ctx, a.pts, s, spec.x0, spec.z0);
    ctx.fill();
  }
  const roads = (data.roads ?? [])
    .filter((r) => !r.tunnel)
    .sort((a, b) => roadStyle(a.cls).order - roadStyle(b.cls).order);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(70, 76, 84, 0.35)';
  for (const r of roads) {
    ctx.lineWidth = (roadDrawWidth(r) + 1.4) * s;
    pathLine(ctx, r.pts, s, spec.x0, spec.z0);
    ctx.stroke();
  }
  for (const r of roads) {
    ctx.strokeStyle = roadStyle(r.cls).color;
    ctx.lineWidth = roadDrawWidth(r) * s;
    pathLine(ctx, r.pts, s, spec.x0, spec.z0);
    ctx.stroke();
  }
  ctx.fillStyle = MAP_COLORS.building;
  ctx.strokeStyle = MAP_COLORS.buildingEdge;
  ctx.lineWidth = Math.max(0.5, 0.4 * s);
  ctx.lineJoin = 'miter';
  for (const b of data.buildings ?? []) {
    pathPoly(ctx, b.pts, s, spec.x0, spec.z0);
    ctx.fill();
    ctx.stroke();
  }
  return { canvas: cv, spec };
}

// 걸어온 만큼(along)까지의 점 개수와 그 끝 점(경로 위)
function walkedSplit(route, along) {
  const { cum } = route;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= along) lo = mid;
    else hi = mid - 1;
  }
  return lo; // pts[0..lo] 는 지났다
}

export function createMinimap({ button, canvas }) {
  const ctx = canvas.getContext('2d');
  let baked = null; // { canvas, spec, source }
  let big = false;
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let lastKey = '';

  const ensureBaked = (real) => {
    if (baked && baked.source === real) return;
    const b = bakeTown(real);
    baked = { ...b, source: real };
    lastKey = '';
  };

  const resize = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const real = baked?.source;
    const size = big && real ? bigMapSize(vw, vh, real.bounds) : smallMapSize(vw, vh);
    const d = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    if (size.w === cssW && size.h === cssH && d === dpr) return;
    cssW = size.w;
    cssH = size.h;
    dpr = d;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    lastKey = '';
  };

  const flag = (p, size) => {
    ctx.fillStyle = MAP_COLORS.gym;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - size * 1.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - size * 1.7);
    ctx.lineTo(p.x + size * 1.3, p.y - size * 1.25);
    ctx.lineTo(p.x, p.y - size * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  const dot = (p, r, fill) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };

  const arrow = (p, yaw, size) => {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI - yaw); // 월드 앞 방향(sin yaw, cos yaw)을 북쪽이 위인 화면으로
    ctx.fillStyle = MAP_COLORS.me;
    ctx.strokeStyle = MAP_COLORS.meEdge;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.75, size * 0.8);
    ctx.lineTo(0, size * 0.35);
    ctx.lineTo(-size * 0.75, size * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const strokeRoute = (pts, from, to, extraStart) => {
    // pts[from..to] 에 시작 점(extraStart)을 앞에 붙여 선으로
    ctx.beginPath();
    let first = true;
    const put = (x, y) => {
      if (first) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      first = false;
    };
    if (extraStart) put(extraStart.x, extraStart.y);
    for (let i = from; i <= to; i += 1) put(pts[i].x, pts[i].y);
  };

  return {
    // real: TownData, route: guideIndex.route, w: 월드 상태(guide 가 있어야 한다)
    draw(real, route, w) {
      ensureBaked(real);
      resize();
      const g = w.guide;
      const key = `${big ? 1 : 0}|${w.x.toFixed(2)}|${w.z.toFixed(2)}|${w.yaw.toFixed(2)}|${cssW}|${dpr}`;
      if (lastKey === key) return; // 안 움직이고 안 돌았으면 다시 안 그린다

      const cw = canvas.width;
      const ch = canvas.height;
      const sc = dpr;
      const view = viewRect({
        big,
        px: w.x,
        pz: w.z,
        bounds: real.bounds,
        aspect: cw / ch,
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = MAP_COLORS.ground;
      ctx.fillRect(0, 0, cw, ch);
      const c = cropFor(view, baked.spec, cw, ch);
      if (c) ctx.drawImage(baked.canvas, c.sx, c.sy, c.sw, c.sh, c.dx, c.dy, c.dw, c.dh);

      // 경로: 걸어온 부분은 흐리게, 남은 부분은 밝게
      const proj = (p) => toCanvas(view, cw, ch, p[0], p[1]);
      const pts = route.pts.map(proj);
      const k = walkedSplit(route, g.along);
      const me = toCanvas(view, cw, ch, w.x, w.z);
      const back = toCanvas(view, cw, ch, g.back.x, g.back.z);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const lw = (big ? 4 : 5) * sc;
      ctx.strokeStyle = MAP_COLORS.routeCasing;
      ctx.lineWidth = lw + 2.5 * sc;
      strokeRoute(pts, 0, pts.length - 1, null);
      ctx.stroke();
      ctx.strokeStyle = MAP_COLORS.route;
      ctx.lineWidth = lw;
      strokeRoute(pts, k + 1, pts.length - 1, back);
      ctx.stroke();
      ctx.strokeStyle = MAP_COLORS.routeDone;
      strokeRoute(pts, 0, k, null);
      ctx.lineTo(back.x, back.y);
      ctx.stroke();

      // 집 점, 박스 깃발(작은 지도에서 밖이면 가장자리에 붙인다)
      const pad = 9 * sc;
      const home = clampToCanvas(
        toCanvas(view, cw, ch, real.home.doorX, real.home.doorZ),
        cw,
        ch,
        pad,
      );
      dot(home, 5 * sc, MAP_COLORS.home);
      const gymAt = clampToCanvas(
        toCanvas(view, cw, ch, real.gym.doorX, real.gym.doorZ),
        cw,
        ch,
        pad,
      );
      flag({ x: gymAt.x, y: gymAt.y + 2 * sc }, 7 * sc);

      arrow(me, w.yaw, (big ? 9 : 10) * sc);
      lastKey = key;
    },
    toggle() {
      big = !big;
      button.classList.toggle('big', big);
      button.setAttribute('aria-pressed', big ? 'true' : 'false');
      lastKey = '';
      return big;
    },
    get big() {
      return big;
    },
    // 다시 그려야 하게 만든다(화면 크기가 바뀌었을 때)
    invalidate() {
      lastKey = '';
    },
  };
}
