// 캔버스로 그리는 텍스처들. 밖에서 받은 그림은 하나도 없다. 브라우저(또는 OffscreenCanvas)에서만 돈다.
// 반복해서 깔리는 것(아스팔트 등)은 이음매 없이 이어 붙도록 가장자리를 감싸서 그린다.
import { hashStr, mulberry32, tileFbm } from './rng.js';

export function createCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

const FONT = '"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic","Nanum Gothic",sans-serif';
export const rgba = (r, g, b, a = 1) =>
  `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

// 가장자리를 넘는 그림을 반대편에도 그려서 이어 붙게 한다
function wrapDraw(size, x, y, r, fn) {
  const xs = [0];
  const ys = [0];
  if (x - r < 0) xs.push(size);
  if (x + r > size) xs.push(-size);
  if (y - r < 0) ys.push(size);
  if (y + r > size) ys.push(-size);
  for (const ox of xs) for (const oy of ys) fn(x + ox, y + oy);
}

// 값 노이즈로 픽셀을 칠한다. base: [r,g,b], amp: 밝기 흔들림, grain: 픽셀 알갱이
function fillNoise(
  ctx,
  size,
  base,
  { amp = 22, cells = 6, octaves = 4, grain = 8, seed = 1, warm = 0 },
) {
  const img = ctx.createImageData(size, size);
  const rnd = mulberry32(seed * 7919 + 13);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = tileFbm(x / size, y / size, cells, octaves, seed) - 0.5;
      const g = (rnd() - 0.5) * grain;
      const v = n * amp * 2 + g;
      const i = (y * size + x) * 4;
      img.data[i] = base[0] + v + warm * n * 6;
      img.data[i + 1] = base[1] + v;
      img.data[i + 2] = base[2] + v - warm * n * 6;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function dots(ctx, size, rnd, n, rmin, rmax, colorFn) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = rmin + rnd() * (rmax - rmin);
    ctx.fillStyle = colorFn(rnd);
    wrapDraw(size, x, y, r, (px, py) => {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function softBlob(ctx, size, x, y, r, color, alpha) {
  wrapDraw(size, x, y, r, (px, py) => {
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, color(alpha));
    g.addColorStop(1, color(0));
    ctx.fillStyle = g;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  });
}

function crack(ctx, size, rnd, x, y, len, color, w) {
  const a = rnd() * Math.PI * 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  for (const [ox, oy] of [
    [0, 0],
    [size, 0],
    [-size, 0],
    [0, size],
    [0, -size],
  ]) {
    const r2 = mulberry32(Math.floor(x * 100 + y * 7 + len));
    let cx = x + ox;
    let cy = y + oy;
    let aa = a;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < len; s += 3) {
      aa += (r2() - 0.5) * 0.9;
      cx += Math.cos(aa) * 3;
      cy += Math.sin(aa) * 3;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
}

export function paintAsphalt(canvas, seed = 3) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [84, 85, 88], { amp: 9, cells: 4, octaves: 5, grain: 22, seed });
  // 굵은 골재 알갱이
  dots(ctx, size, rnd, size * 9, 0.4, 1.3, (r) => {
    const v = r() < 0.5 ? 40 + r() * 30 : 120 + r() * 70;
    return rgba(v, v, v + 3, 0.12 + r() * 0.2);
  });
  // 기름 얼룩과 번진 때
  for (let i = 0; i < 9; i++) {
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      18 + rnd() * 40,
      (a) => rgba(20, 20, 24, a),
      0.22 + rnd() * 0.18,
    );
  }
  // 덧씌운 보수 자국(조금 더 진하고 가장자리가 보인다)
  for (let i = 0; i < 3; i++) {
    const w = 50 + rnd() * 110;
    const h = 24 + rnd() * 70;
    const x = rnd() * (size - w);
    const y = rnd() * (size - h);
    ctx.fillStyle = rgba(58, 59, 63, 0.5);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = rgba(25, 25, 28, 0.5);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.strokeStyle = rgba(150, 150, 150, 0.12);
    ctx.strokeRect(x + 2, y + 2, w - 3, h - 3);
  }
  // 갈라진 금
  for (let i = 0; i < 9; i++) {
    crack(
      ctx,
      size,
      rnd,
      rnd() * size,
      rnd() * size,
      40 + rnd() * 110,
      rgba(18, 18, 20, 0.55 + rnd() * 0.3),
      0.6 + rnd() * 0.9,
    );
  }
  // 거미줄 균열 한두 곳
  for (let k = 0; k < 2; k++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    for (let j = 0; j < 5; j++)
      crack(ctx, size, rnd, cx, cy, 14 + rnd() * 24, rgba(20, 20, 22, 0.5), 0.6);
  }
  // 맨홀과 배수구 자국은 지오메트리가 아니라 은은한 원으로
  return canvas;
}

export function paintPaving(canvas, seed = 5) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [150, 148, 142], { amp: 7, cells: 3, octaves: 4, grain: 10, seed });
  const n = 8;
  const cell = size / n;
  for (let r = 0; r < n; r++) {
    const off = r % 2 ? cell / 2 : 0;
    for (let c = -1; c < n; c++) {
      const x = c * cell + off;
      const y = r * cell;
      const t = (rnd() - 0.5) * 26;
      const warm = (rnd() - 0.5) * 10;
      wrapDraw(size, x + cell / 2, y + cell / 2, cell, (px, py) => {
        ctx.fillStyle = rgba(150 + t + warm, 147 + t, 140 + t - warm, 0.42);
        ctx.fillRect(px - cell / 2 + 1, py - cell / 2 + 1, cell - 2, cell - 2);
        ctx.fillStyle = rgba(255, 255, 255, 0.1);
        ctx.fillRect(px - cell / 2 + 1, py - cell / 2 + 1, cell - 2, 1.5);
        ctx.fillStyle = rgba(0, 0, 0, 0.14);
        ctx.fillRect(px - cell / 2 + 1, py + cell / 2 - 2, cell - 2, 1.5);
      });
    }
    ctx.fillStyle = rgba(70, 68, 64, 0.55);
    ctx.fillRect(0, r * cell, size, 1.2);
  }
  ctx.fillStyle = rgba(70, 68, 64, 0.35);
  for (let r = 0; r < n; r++) {
    const off = r % 2 ? cell / 2 : 0;
    for (let c = 0; c <= n; c++) ctx.fillRect(c * cell + off - 0.6, r * cell, 1.2, cell);
  }
  dots(ctx, size, rnd, 700, 0.4, 1.1, (r) =>
    r() < 0.5 ? rgba(30, 30, 30, 0.25) : rgba(230, 230, 225, 0.2),
  );
  for (let i = 0; i < 4; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      14 + rnd() * 22,
      (a) => rgba(40, 36, 30, a),
      0.22,
    );
  // 이끼
  for (let i = 0; i < 3; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      6 + rnd() * 10,
      (a) => rgba(76, 100, 52, a),
      0.28,
    );
  return canvas;
}

export function paintFloor(canvas, seed = 9) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [140, 138, 130], {
    amp: 10,
    cells: 3,
    octaves: 5,
    grain: 16,
    seed,
    warm: 1,
  });
  // 타설 칸마다 색을 조금씩 달리하고, 이음선은 군데군데 끊고 삐뚤게 긋는다
  const g = size / 3;
  for (let cy = 0; cy < 3; cy++) {
    for (let cx = 0; cx < 3; cx++) {
      const v = rnd();
      ctx.fillStyle =
        v < 0.5
          ? rgba(20, 20, 18, 0.01 + rnd() * 0.035)
          : rgba(235, 230, 220, 0.01 + rnd() * 0.035);
      ctx.fillRect(cx * g, cy * g, g, g);
    }
  }
  ctx.strokeStyle = rgba(60, 58, 54, 0.26);
  ctx.lineWidth = 1.2;
  const seg = 8;
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < seg; k++) {
      if (rnd() < 0.18) continue;
      const a0 = (k / seg) * size;
      const a1 = ((k + 1) / seg) * size;
      const wob = (rnd() - 0.5) * 3;
      ctx.beginPath();
      ctx.moveTo(i * g + 0.5 + wob, a0);
      ctx.lineTo(i * g + 0.5 - wob, a1);
      ctx.moveTo(a0, i * g + 0.5 + wob);
      ctx.lineTo(a1, i * g + 0.5 - wob);
      ctx.stroke();
    }
  }
  // 흙 자국과 물 얼룩
  for (let i = 0; i < 10; i++) {
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      30 + rnd() * 70,
      (a) => (i % 3 === 0 ? rgba(70, 70, 72, a) : rgba(112, 96, 74, a)),
      0.1 + rnd() * 0.16,
    );
  }
  // 잡초와 풀 조각
  for (let i = 0; i < 18; i++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const n = 10 + Math.floor(rnd() * 22);
    for (let k = 0; k < n; k++) {
      const x = cx + (rnd() - 0.5) * 14;
      const y = cy + (rnd() - 0.5) * 8;
      const h = 3 + rnd() * 5;
      ctx.strokeStyle = rgba(70 + rnd() * 40, 110 + rnd() * 50, 40 + rnd() * 30, 0.75);
      ctx.lineWidth = 0.9;
      wrapDraw(size, x, y, 8, (px, py) => {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (rnd() - 0.5) * 3, py - h);
        ctx.stroke();
      });
    }
  }
  for (let i = 0; i < 6; i++)
    crack(ctx, size, rnd, rnd() * size, rnd() * size, 30 + rnd() * 70, rgba(40, 38, 34, 0.6), 0.8);
  dots(ctx, size, rnd, 900, 0.5, 1.4, (r) =>
    r() < 0.5 ? rgba(40, 38, 34, 0.18) : rgba(210, 205, 195, 0.16),
  );
  return canvas;
}

export function paintGrass(canvas, seed = 11) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [92, 134, 62], { amp: 18, cells: 5, octaves: 5, grain: 22, seed, warm: 1 });
  for (let i = 0; i < 7; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      40 + rnd() * 60,
      (a) => rgba(150, 140, 70, a),
      0.22,
    );
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const h = 3 + rnd() * 5;
    const l = 70 + rnd() * 80;
    ctx.strokeStyle = rgba(l * 0.62, l * 0.98, l * 0.38, 0.55);
    ctx.lineWidth = 0.8;
    wrapDraw(size, x, y, 6, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (rnd() - 0.5) * 3, py - h);
      ctx.stroke();
    });
  }
  dots(ctx, size, rnd, 90, 0.8, 1.6, (r) =>
    r() < 0.6 ? rgba(240, 240, 230, 0.7) : rgba(235, 210, 80, 0.7),
  );
  return canvas;
}

export function paintGravel(canvas, seed = 13) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [116, 112, 104], {
    amp: 10,
    cells: 4,
    octaves: 5,
    grain: 26,
    seed,
    warm: 1,
  });
  dots(ctx, size, rnd, 5200, 0.7, 2.6, (r) => {
    const v = 70 + r() * 120;
    return rgba(v, v * 0.97, v * 0.92, 0.5);
  });
  for (let i = 0; i < 6; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      30 + rnd() * 40,
      (a) => rgba(60, 46, 30, a),
      0.25,
    );
  return canvas;
}

// 페인트 마스크: 흰색에 닳은 구멍(알파)
export function paintPaintMask(canvas, seed = 17) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'destination-out';
  dots(ctx, size, rnd, 260, 0.4, 1.8, () => rgba(0, 0, 0, 0.35 + rnd() * 0.45));
  for (let i = 0; i < 6; i++)
    softBlob(ctx, size, rnd() * size, rnd() * size, 14 + rnd() * 24, (a) => rgba(0, 0, 0, a), 0.5);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

export function paintRoof(canvas, seed = 19) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [212, 210, 204], { amp: 8, cells: 3, octaves: 4, grain: 12, seed });
  // 방수 시트 이음선
  ctx.fillStyle = rgba(120, 118, 112, 0.55);
  for (let i = 0; i < 4; i++) ctx.fillRect(i * (size / 4), 0, 1.6, size);
  ctx.fillStyle = rgba(255, 255, 255, 0.22);
  for (let i = 0; i < 4; i++) ctx.fillRect(i * (size / 4) + 1.6, 0, 1, size);
  for (let i = 0; i < 8; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      18 + rnd() * 34,
      (a) => rgba(70, 64, 54, a),
      0.28,
    );
  for (let i = 0; i < 4; i++)
    crack(ctx, size, rnd, rnd() * size, rnd() * size, 30 + rnd() * 50, rgba(60, 56, 50, 0.5), 0.8);
  dots(ctx, size, rnd, 400, 0.5, 1.2, (r) =>
    r() < 0.5 ? rgba(60, 60, 55, 0.18) : rgba(255, 255, 255, 0.2),
  );
  return canvas;
}

export function paintTile(canvas, seed = 23) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const rnd = mulberry32(seed);
  fillNoise(ctx, size, [200, 196, 190], { amp: 8, cells: 3, octaves: 4, grain: 14, seed });
  const rows = 12;
  const cols = 16;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + (r % 2 ? cw / 2 : 0);
      const t = (rnd() - 0.5) * 20;
      wrapDraw(size, x + cw / 2, r * rh + rh / 2, cw, (px, py) => {
        const g = ctx.createLinearGradient(0, py - rh / 2, 0, py + rh / 2);
        g.addColorStop(0, rgba(238 + t, 234 + t, 228 + t, 0.5));
        g.addColorStop(0.85, rgba(190 + t, 184 + t, 176 + t, 0.5));
        g.addColorStop(1, rgba(70, 64, 58, 0.6));
        ctx.fillStyle = g;
        ctx.fillRect(px - cw / 2 + 0.5, py - rh / 2, cw - 1, rh);
        ctx.fillStyle = rgba(0, 0, 0, 0.18);
        ctx.fillRect(px - cw / 2, py - rh / 2, 1, rh);
      });
    }
  }
  for (let i = 0; i < 6; i++)
    softBlob(
      ctx,
      size,
      rnd() * size,
      rnd() * size,
      14 + rnd() * 22,
      (a) => rgba(60, 70, 40, a),
      0.22,
    );
  return canvas;
}

// ---- 건물 외벽 아틀라스 ----
export const ATLAS = 1024;
export const CELL = 128;
export const CELLS = {
  aptWin: 0,
  aptWin2: 1,
  aptBalcony: 2,
  aptBalcony2: 3,
  aptStair: 4,
  aptLobby: 5,
  aptGround: 6,
  aptTop: 7,
  villaWin: 8,
  villaWinAC: 9,
  villaBalc: 10,
  villaPiloti: 11,
  villaDoor: 12,
  villaBrick: 13,
  villaStucco: 14,
  villaSmall: 15,
  shopUp1: 16,
  shopUp2: 17,
  shopFront: 18,
  shopShutter: 19,
  shopFront2: 20,
  shopVent: 21,
  shopSide: 22,
  shopTop: 23,
  officeGlass: 24,
  officeGlass2: 25,
  officeStone: 26,
  officeLobby: 27,
  churchWall: 28,
  stationPanel: 29,
  publicWin: 30,
  otherWall: 31,
  blank1: 32,
  blank2: 33,
  blank3: 34,
  groundBand: 35,
  dong0: 36,
  dong1: 37,
  dong2: 38,
  dong3: 39,
  darkGlass: 40,
  garage: 41,
  houseWin: 42,
  houseWin2: 43,
  houseDoor: 44,
  blankBrick: 45,
};

function glass(ctx, x, y, w, h, rnd, opts = {}) {
  // 프레임
  ctx.fillStyle = opts.frame ?? rgba(232, 232, 228);
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  // 유리(하늘빛 그라데이션)
  const g = ctx.createLinearGradient(x, y, x, y + h);
  const dark = opts.dark ?? false;
  if (dark) {
    g.addColorStop(0, rgba(46, 60, 74));
    g.addColorStop(1, rgba(24, 32, 42));
  } else {
    g.addColorStop(0, rgba(150, 178, 204));
    g.addColorStop(0.55, rgba(104, 134, 164));
    g.addColorStop(1, rgba(70, 92, 116));
  }
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // 실내: 커튼, 블라인드, 어둠
  const k = opts.interior ?? Math.floor(rnd() * 4);
  if (k === 0) {
    ctx.fillStyle = rgba(232, 222, 196, 0.85);
    ctx.fillRect(x, y, w * (0.3 + rnd() * 0.3), h);
    ctx.fillStyle = rgba(0, 0, 0, 0.07);
    for (let i = 0; i < w * 0.5; i += 4) ctx.fillRect(x + i, y, 1.2, h);
  } else if (k === 1) {
    ctx.fillStyle = rgba(214, 208, 196, 0.9);
    const bh = h * (0.25 + rnd() * 0.55);
    ctx.fillRect(x, y, w, bh);
    ctx.fillStyle = rgba(0, 0, 0, 0.08);
    for (let i = 3; i < bh; i += 4) ctx.fillRect(x, y + i, w, 1);
  } else if (k === 2) {
    ctx.fillStyle = rgba(40, 36, 34, 0.55);
    ctx.fillRect(x, y + h * 0.15, w, h * 0.85);
  }
  // 하늘 비침 대각선
  ctx.fillStyle = rgba(255, 255, 255, 0.16);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.1, y + h);
  ctx.lineTo(x + w * 0.45, y);
  ctx.lineTo(x + w * 0.62, y);
  ctx.lineTo(x + w * 0.27, y + h);
  ctx.closePath();
  ctx.fill();
  // 샤시 가운데 문틀(미닫이)
  if (opts.sash !== false) {
    ctx.fillStyle = opts.frame ?? rgba(226, 226, 222);
    ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
    if (opts.cross) ctx.fillRect(x, y + h * 0.4 - 1.5, w, 3);
  }
  // 문틀 그림자와 창턱
  ctx.fillStyle = rgba(0, 0, 0, 0.35);
  ctx.fillRect(x - 3, y - 3, w + 6, 2);
  ctx.fillRect(x - 3, y - 3, 2, h + 6);
  ctx.fillStyle = rgba(190, 188, 182);
  ctx.fillRect(x - 5, y + h + 3, w + 10, 4);
  ctx.fillStyle = rgba(0, 0, 0, 0.22);
  ctx.fillRect(x - 5, y + h + 7, w + 10, 3);
}

function wallBase(ctx, ox, oy, rnd, tone = 238) {
  const g = ctx.createLinearGradient(ox, oy, ox, oy + CELL);
  g.addColorStop(0, rgba(tone, tone, tone - 4));
  g.addColorStop(1, rgba(tone - 8, tone - 8, tone - 12));
  ctx.fillStyle = g;
  ctx.fillRect(ox, oy, CELL, CELL);
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = rnd() < 0.5 ? rgba(0, 0, 0, 0.05) : rgba(255, 255, 255, 0.07);
    ctx.fillRect(ox + rnd() * CELL, oy + rnd() * CELL, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

function stains(ctx, ox, oy, rnd, n = 3) {
  // 창턱 아래로 흐른 빗물 자국과 아래쪽 때
  for (let i = 0; i < n; i++) {
    const x = ox + 8 + rnd() * (CELL - 16);
    const g = ctx.createLinearGradient(0, oy + 10, 0, oy + CELL);
    g.addColorStop(0, rgba(50, 46, 40, 0.09 + rnd() * 0.06));
    g.addColorStop(1, rgba(50, 46, 40, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x, oy + 10, 2 + rnd() * 3, CELL - 10);
  }
  const g2 = ctx.createLinearGradient(0, oy + CELL - 26, 0, oy + CELL);
  g2.addColorStop(0, rgba(40, 36, 30, 0));
  g2.addColorStop(1, rgba(40, 36, 30, 0.2));
  ctx.fillStyle = g2;
  ctx.fillRect(ox, oy + CELL - 26, CELL, 26);
}

function acUnit(ctx, x, y, w = 38, h = 28) {
  ctx.fillStyle = rgba(214, 216, 214);
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = rgba(120, 124, 126);
  ctx.beginPath();
  ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(70, 74, 76);
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.5, (h * 0.36 * i) / 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = rgba(0, 0, 0, 0.28);
  ctx.fillRect(x, y + h, w, 3);
  ctx.fillStyle = rgba(168, 170, 168);
  ctx.fillRect(x, y, w, 2);
}

function paintCell(ctx, name, ox, oy, seed) {
  const rnd = mulberry32(seed * 131 + 7);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, CELL, CELL);
  ctx.clip();
  switch (name) {
    case 'aptWin':
    case 'aptWin2': {
      wallBase(ctx, ox, oy, rnd, 240);
      // 층 사이 띠(슬래브 선)
      ctx.fillStyle = rgba(0, 0, 0, 0.1);
      ctx.fillRect(ox, oy + CELL - 8, CELL, 2);
      ctx.fillStyle = rgba(255, 255, 255, 0.35);
      ctx.fillRect(ox, oy + CELL - 6, CELL, 2);
      glass(ctx, ox + 18, oy + 26, CELL - 36, 66, rnd, { interior: name === 'aptWin' ? 0 : 1 });
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'aptBalcony':
    case 'aptBalcony2': {
      wallBase(ctx, ox, oy, rnd, 232);
      // 발코니 안쪽은 어둡고 바닥판이 튀어나옴
      ctx.fillStyle = rgba(120, 118, 112);
      ctx.fillRect(ox + 6, oy + 12, CELL - 12, 90);
      glass(ctx, ox + 14, oy + 20, CELL - 28, 54, rnd, { interior: name === 'aptBalcony' ? 1 : 0 });
      // 난간(유리 + 상단 바)
      ctx.fillStyle = rgba(190, 210, 224, 0.55);
      ctx.fillRect(ox + 6, oy + 70, CELL - 12, 32);
      ctx.fillStyle = rgba(70, 76, 80);
      ctx.fillRect(ox + 6, oy + 68, CELL - 12, 3);
      if (name === 'aptBalcony') {
        acUnit(ctx, ox + 14, oy + 82, 30, 20);
        // 빨래 건조대
        ctx.strokeStyle = rgba(200, 200, 200);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox + 66, oy + 78, 38, 22);
        ctx.fillStyle = rgba(rnd() * 255, rnd() * 200, rnd() * 255, 0.85);
        ctx.fillRect(ox + 70, oy + 80, 12, 16);
      } else {
        ctx.fillStyle = rgba(160, 120, 80, 0.8);
        ctx.fillRect(ox + 80, oy + 84, 16, 16); // 화분 상자
      }
      ctx.fillStyle = rgba(70, 70, 66);
      ctx.fillRect(ox, oy + 102, CELL, 6);
      ctx.fillStyle = rgba(0, 0, 0, 0.25);
      ctx.fillRect(ox, oy + 108, CELL, 8);
      stains(ctx, ox, oy, rnd, 2);
      break;
    }
    case 'aptStair': {
      wallBase(ctx, ox, oy, rnd, 226);
      glass(ctx, ox + 44, oy + 12, 40, 100, rnd, { interior: 3, sash: false });
      ctx.fillStyle = rgba(0, 0, 0, 0.1);
      for (let y = 20; y < 110; y += 14) ctx.fillRect(ox + 44, oy + y, 40, 2);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'aptLobby': {
      wallBase(ctx, ox, oy, rnd, 222);
      ctx.fillStyle = rgba(86, 92, 96);
      ctx.fillRect(ox + 16, oy + 28, CELL - 32, CELL - 28);
      glass(ctx, ox + 22, oy + 34, CELL - 44, CELL - 40, rnd, {
        dark: true,
        interior: 3,
        frame: rgba(120, 124, 128),
      });
      ctx.fillStyle = rgba(255, 238, 190, 0.55);
      ctx.fillRect(ox + 30, oy + 44, CELL - 60, 60);
      // 차양
      ctx.fillStyle = rgba(72, 76, 82);
      ctx.fillRect(ox + 6, oy + 18, CELL - 12, 10);
      ctx.fillStyle = rgba(0, 0, 0, 0.3);
      ctx.fillRect(ox + 6, oy + 28, CELL - 12, 6);
      break;
    }
    case 'aptGround': {
      wallBase(ctx, ox, oy, rnd, 214);
      ctx.fillStyle = rgba(150, 146, 136);
      ctx.fillRect(ox, oy + 84, CELL, 44);
      ctx.fillStyle = rgba(0, 0, 0, 0.14);
      for (let x = 0; x < CELL; x += 32) ctx.fillRect(ox + x, oy + 84, 1.5, 44);
      // 화단
      ctx.fillStyle = rgba(80, 110, 56);
      for (let i = 0; i < 26; i++)
        ctx.fillRect(ox + rnd() * CELL, oy + 100 + rnd() * 26, 6 + rnd() * 8, 4 + rnd() * 8);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'aptTop': {
      wallBase(ctx, ox, oy, rnd, 232);
      ctx.fillStyle = rgba(40, 70, 130);
      ctx.fillRect(ox, oy + 8, CELL, 28);
      ctx.fillStyle = rgba(255, 255, 255, 0.35);
      ctx.fillRect(ox, oy + 8, CELL, 3);
      glass(ctx, ox + 18, oy + 58, CELL - 36, 54, rnd, {});
      break;
    }
    case 'villaWin':
    case 'villaWinAC': {
      wallBase(ctx, ox, oy, rnd, 236);
      // 벽돌 줄눈(은은하게)
      ctx.strokeStyle = rgba(0, 0, 0, 0.08);
      ctx.lineWidth = 1;
      for (let y = 6; y < CELL; y += 8) {
        ctx.beginPath();
        ctx.moveTo(ox, oy + y);
        ctx.lineTo(ox + CELL, oy + y);
        ctx.stroke();
      }
      glass(ctx, ox + 26, oy + 24, CELL - 52, 56, rnd, { cross: false });
      if (name === 'villaWinAC') {
        acUnit(ctx, ox + 72, oy + 92, 34, 24);
        ctx.strokeStyle = rgba(240, 240, 240);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ox + 72, oy + 100);
        ctx.lineTo(ox + 40, oy + 90);
        ctx.stroke();
      }
      stains(ctx, ox, oy, rnd, 4);
      break;
    }
    case 'villaBalc': {
      wallBase(ctx, ox, oy, rnd, 232);
      glass(ctx, ox + 18, oy + 14, CELL - 36, 70, rnd, { interior: 0 });
      // 철제 난간
      ctx.fillStyle = rgba(60, 62, 64);
      ctx.fillRect(ox + 4, oy + 82, CELL - 8, 3);
      ctx.fillRect(ox + 4, oy + 108, CELL - 8, 3);
      for (let x = 6; x < CELL - 4; x += 7) ctx.fillRect(ox + x, oy + 82, 1.6, 28);
      ctx.fillStyle = rgba(0, 0, 0, 0.22);
      ctx.fillRect(ox, oy + 111, CELL, 8);
      stains(ctx, ox, oy, rnd, 2);
      break;
    }
    case 'villaPiloti': {
      ctx.fillStyle = rgba(28, 28, 30);
      ctx.fillRect(ox, oy, CELL, CELL);
      const g = ctx.createLinearGradient(ox, oy, ox, oy + CELL);
      g.addColorStop(0, rgba(60, 58, 54));
      g.addColorStop(1, rgba(20, 20, 22));
      ctx.fillStyle = g;
      ctx.fillRect(ox + 6, oy + 6, CELL - 12, CELL - 6);
      // 기둥
      ctx.fillStyle = rgba(190, 188, 180);
      ctx.fillRect(ox, oy, 12, CELL);
      ctx.fillRect(ox + CELL - 12, oy, 12, CELL);
      ctx.fillStyle = rgba(0, 0, 0, 0.35);
      ctx.fillRect(ox + 12, oy, 4, CELL);
      // 주차된 차 실루엣과 천장
      ctx.fillStyle = rgba(70, 76, 90, 0.9);
      ctx.fillRect(ox + 26, oy + 66, CELL - 52, 38);
      ctx.fillStyle = rgba(30, 34, 44);
      ctx.fillRect(ox + 36, oy + 56, CELL - 72, 14);
      ctx.fillStyle = rgba(10, 10, 12);
      ctx.beginPath();
      ctx.arc(ox + 38, oy + 106, 8, 0, 7);
      ctx.arc(ox + CELL - 38, oy + 106, 8, 0, 7);
      ctx.fill();
      ctx.fillStyle = rgba(250, 230, 150, 0.7);
      ctx.fillRect(ox + 50, oy + 4, 28, 3);
      break;
    }
    case 'villaDoor': {
      wallBase(ctx, ox, oy, rnd, 226);
      ctx.fillStyle = rgba(86, 92, 92);
      ctx.fillRect(ox + 34, oy + 28, 60, 100);
      ctx.fillStyle = rgba(130, 136, 134);
      ctx.fillRect(ox + 38, oy + 32, 52, 96);
      ctx.fillStyle = rgba(60, 64, 64);
      ctx.fillRect(ox + 80, oy + 78, 4, 14);
      glass(ctx, ox + 46, oy + 40, 28, 26, rnd, { sash: false, interior: 3 });
      ctx.fillStyle = rgba(80, 84, 88);
      ctx.fillRect(ox + 24, oy + 14, 80, 8); // 캐노피
      ctx.fillStyle = rgba(0, 0, 0, 0.3);
      ctx.fillRect(ox + 24, oy + 22, 80, 5);
      // 우편함과 호수판
      ctx.fillStyle = rgba(210, 70, 60);
      ctx.fillRect(ox + 100, oy + 70, 14, 18);
      ctx.fillStyle = rgba(250, 250, 250);
      ctx.fillRect(ox + 8, oy + 46, 18, 12);
      ctx.fillStyle = rgba(30, 30, 30);
      ctx.font = `bold 9px ${FONT}`;
      ctx.fillText('1' + (1 + Math.floor(rnd() * 9)) + '0', ox + 9, oy + 56);
      stains(ctx, ox, oy, rnd, 2);
      break;
    }
    case 'villaBrick':
    case 'blankBrick': {
      ctx.fillStyle = rgba(236, 228, 222);
      ctx.fillRect(ox, oy, CELL, CELL);
      const bh = 7;
      const bw = 18;
      for (let r = 0; r * bh < CELL; r++) {
        for (let c = -1; c * bw < CELL; c++) {
          const t = (rnd() - 0.5) * 34;
          ctx.fillStyle = rgba(222 + t, 214 + t, 208 + t);
          ctx.fillRect(ox + c * bw + (r % 2 ? bw / 2 : 0) + 1, oy + r * bh + 1, bw - 1.5, bh - 1.5);
        }
      }
      stains(ctx, ox, oy, rnd, 4);
      break;
    }
    case 'villaStucco': {
      wallBase(ctx, ox, oy, rnd, 238);
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = rgba(rnd() * 90 + 140, rnd() * 80 + 140, rnd() * 80 + 130, 0.07);
        ctx.fillRect(ox + rnd() * CELL, oy + rnd() * CELL, 3 + rnd() * 10, 2 + rnd() * 8);
      }
      // 빗물받이 배관
      ctx.fillStyle = rgba(176, 176, 172);
      ctx.fillRect(ox + 14, oy, 5, CELL);
      ctx.fillStyle = rgba(0, 0, 0, 0.2);
      ctx.fillRect(ox + 19, oy, 2, CELL);
      stains(ctx, ox, oy, rnd, 5);
      break;
    }
    case 'villaSmall': {
      wallBase(ctx, ox, oy, rnd, 234);
      glass(ctx, ox + 30, oy + 30, 26, 32, rnd, { sash: false });
      glass(ctx, ox + 74, oy + 40, 22, 40, rnd, { sash: false, interior: 2 });
      ctx.fillStyle = rgba(0, 0, 0, 0.2);
      for (let x = 74; x < 98; x += 5) ctx.fillRect(ox + x, oy + 40, 1, 40);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'houseWin':
    case 'houseWin2': {
      wallBase(ctx, ox, oy, rnd, 240);
      glass(ctx, ox + 22, oy + 26, CELL - 44, 64, rnd, {
        interior: name === 'houseWin' ? 0 : 1,
        cross: true,
      });
      // 덧창과 화분
      ctx.fillStyle = rgba(120, 100, 80);
      ctx.fillRect(ox + 14, oy + 26, 6, 64);
      ctx.fillRect(ox + CELL - 20, oy + 26, 6, 64);
      ctx.fillStyle = rgba(80, 110, 50);
      for (let i = 0; i < 8; i++) ctx.fillRect(ox + 24 + i * 10, oy + 98, 7, 6);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'houseDoor': {
      wallBase(ctx, ox, oy, rnd, 236);
      ctx.fillStyle = rgba(96, 74, 56);
      ctx.fillRect(ox + 40, oy + 26, 48, 102);
      ctx.fillStyle = rgba(0, 0, 0, 0.2);
      ctx.fillRect(ox + 44, oy + 32, 18, 40);
      ctx.fillRect(ox + 66, oy + 32, 18, 40);
      ctx.fillStyle = rgba(220, 190, 80);
      ctx.fillRect(ox + 80, oy + 78, 4, 4);
      ctx.fillStyle = rgba(120, 110, 100);
      ctx.fillRect(ox + 30, oy + 118, 68, 10);
      stains(ctx, ox, oy, rnd, 2);
      break;
    }
    case 'shopUp1':
    case 'shopUp2': {
      wallBase(ctx, ox, oy, rnd, 228);
      glass(ctx, ox + 12, oy + 22, CELL - 24, 72, rnd, { interior: 1, cross: false });
      // 유리창에 붙은 시트지 글자(학원, 미용, 카페 같은 느낌)
      const cols = [
        [220, 60, 50],
        [50, 120, 200],
        [250, 200, 40],
        [60, 160, 90],
        [250, 250, 250],
      ];
      const c = cols[Math.floor(rnd() * cols.length)];
      ctx.fillStyle = rgba(c[0], c[1], c[2], name === 'shopUp1' ? 0.9 : 0.55);
      ctx.font = `bold 20px ${FONT}`;
      const words = ['학원', '미용실', '치과', '카페', '네일', '부동산', '헬스', '당구'];
      ctx.fillText(words[Math.floor(rnd() * words.length)], ox + 20, oy + 66);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'shopFront':
    case 'shopFront2': {
      wallBase(ctx, ox, oy, rnd, 206);
      ctx.fillStyle = rgba(84, 86, 88);
      ctx.fillRect(ox + 6, oy + 18, CELL - 12, 106);
      const g = ctx.createLinearGradient(ox, oy + 24, ox, oy + 120);
      g.addColorStop(0, rgba(255, 238, 200));
      g.addColorStop(1, rgba(228, 190, 130));
      ctx.fillStyle = g;
      ctx.fillRect(ox + 10, oy + 24, CELL - 20, 96);
      // 선반과 진열 상품
      ctx.fillStyle = rgba(150, 150, 150);
      for (const y of [58, 84, 110]) ctx.fillRect(ox + 10, oy + y, CELL - 20, 3);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = rgba(rnd() * 220 + 30, rnd() * 200 + 30, rnd() * 200 + 30, 0.9);
        ctx.fillRect(
          ox + 12 + rnd() * (CELL - 28),
          oy + 36 + Math.floor(rnd() * 3) * 26,
          5 + rnd() * 7,
          14 + rnd() * 8,
        );
      }
      // 반사
      ctx.fillStyle = rgba(190, 215, 240, 0.28);
      ctx.beginPath();
      ctx.moveTo(ox + 10, oy + 120);
      ctx.lineTo(ox + 60, oy + 24);
      ctx.lineTo(ox + 82, oy + 24);
      ctx.lineTo(ox + 32, oy + 120);
      ctx.fill();
      if (name === 'shopFront') {
        // 문
        ctx.fillStyle = rgba(60, 62, 64);
        ctx.fillRect(ox + 78, oy + 24, 3, 96);
        ctx.fillRect(ox + 106, oy + 24, 3, 96);
        ctx.fillRect(ox + 78, oy + 24, 31, 3);
        ctx.fillStyle = rgba(230, 230, 230);
        ctx.fillRect(ox + 82, oy + 66, 2, 16);
      }
      ctx.fillStyle = rgba(30, 30, 30, 0.35);
      ctx.fillRect(ox, oy + 120, CELL, 8);
      break;
    }
    case 'shopShutter': {
      wallBase(ctx, ox, oy, rnd, 206);
      ctx.fillStyle = rgba(150, 154, 156);
      ctx.fillRect(ox + 6, oy + 18, CELL - 12, 108);
      for (let y = 20; y < 124; y += 4) {
        ctx.fillStyle = rgba(0, 0, 0, 0.12);
        ctx.fillRect(ox + 6, oy + y, CELL - 12, 1.5);
        ctx.fillStyle = rgba(255, 255, 255, 0.12);
        ctx.fillRect(ox + 6, oy + y + 1.5, CELL - 12, 1);
      }
      ctx.fillStyle = rgba(60, 62, 64);
      ctx.fillRect(ox + 56, oy + 100, 16, 6);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'shopVent': {
      wallBase(ctx, ox, oy, rnd, 222);
      ctx.fillStyle = rgba(120, 124, 128);
      ctx.fillRect(ox + 30, oy + 40, 68, 44);
      ctx.fillStyle = rgba(60, 64, 68);
      for (let y = 44; y < 82; y += 5) ctx.fillRect(ox + 34, oy + y, 60, 2.4);
      acUnit(ctx, ox + 12, oy + 92, 32, 22);
      stains(ctx, ox, oy, rnd, 4);
      break;
    }
    case 'shopSide': {
      wallBase(ctx, ox, oy, rnd, 214);
      ctx.strokeStyle = rgba(60, 64, 66);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ox + 20, oy);
      ctx.lineTo(ox + 20, oy + CELL);
      ctx.moveTo(ox + 28, oy);
      ctx.lineTo(ox + 28, oy + 70);
      ctx.lineTo(ox + 100, oy + 70);
      ctx.stroke();
      stains(ctx, ox, oy, rnd, 5);
      break;
    }
    case 'shopTop': {
      wallBase(ctx, ox, oy, rnd, 226);
      ctx.fillStyle = rgba(96, 100, 104);
      ctx.fillRect(ox, oy + 6, CELL, 10);
      glass(ctx, ox + 14, oy + 40, CELL - 28, 62, rnd, { interior: 2 });
      break;
    }
    case 'officeGlass':
    case 'officeGlass2': {
      const g = ctx.createLinearGradient(ox, oy, ox + CELL, oy + CELL);
      if (name === 'officeGlass') {
        g.addColorStop(0, rgba(150, 190, 214));
        g.addColorStop(1, rgba(70, 106, 134));
      } else {
        g.addColorStop(0, rgba(178, 204, 220));
        g.addColorStop(0.5, rgba(96, 130, 156));
        g.addColorStop(1, rgba(54, 80, 102));
      }
      ctx.fillStyle = g;
      ctx.fillRect(ox, oy, CELL, CELL);
      ctx.fillStyle = rgba(255, 255, 255, 0.18);
      ctx.beginPath();
      ctx.moveTo(ox, oy + CELL);
      ctx.lineTo(ox + 70, oy);
      ctx.lineTo(ox + 94, oy);
      ctx.lineTo(ox + 24, oy + CELL);
      ctx.fill();
      // 층 사이 스팬드럴과 멀리언
      ctx.fillStyle = rgba(86, 98, 108);
      ctx.fillRect(ox, oy + CELL - 22, CELL, 22);
      ctx.fillStyle = rgba(210, 216, 220);
      ctx.fillRect(ox, oy + CELL - 22, CELL, 2);
      ctx.fillRect(ox, oy, 3, CELL);
      ctx.fillRect(ox + CELL / 2 - 1, oy, 2.5, CELL - 22);
      // 실내 등과 블라인드
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = rgba(240, 240, 232, 0.18 + rnd() * 0.2);
        ctx.fillRect(ox + 6 + i * 40, oy + 4, 32, 10 + rnd() * 50);
      }
      break;
    }
    case 'officeStone': {
      wallBase(ctx, ox, oy, rnd, 208);
      ctx.fillStyle = rgba(0, 0, 0, 0.1);
      ctx.fillRect(ox, oy + 40, CELL, 1.5);
      ctx.fillRect(ox + CELL / 2, oy, 1.5, 40);
      glass(ctx, ox + 8, oy + 52, CELL - 16, 44, rnd, { cross: false });
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'officeLobby': {
      ctx.fillStyle = rgba(70, 82, 92);
      ctx.fillRect(ox, oy, CELL, CELL);
      const g = ctx.createLinearGradient(ox, oy, ox, oy + CELL);
      g.addColorStop(0, rgba(150, 180, 200));
      g.addColorStop(1, rgba(80, 100, 116));
      ctx.fillStyle = g;
      ctx.fillRect(ox + 4, oy + 8, CELL - 8, CELL - 8);
      ctx.fillStyle = rgba(255, 244, 210, 0.45);
      ctx.fillRect(ox + 14, oy + 30, CELL - 28, CELL - 36);
      ctx.fillStyle = rgba(190, 194, 198);
      for (const x of [4, 36, 68, 100, 122]) ctx.fillRect(ox + x, oy + 8, 3, CELL - 8);
      ctx.fillRect(ox + 4, oy + 8, CELL - 8, 3);
      break;
    }
    case 'churchWall': {
      wallBase(ctx, ox, oy, rnd, 220);
      ctx.fillStyle = rgba(0, 0, 0, 0.06);
      for (let y = 0; y < CELL; y += 16) ctx.fillRect(ox, oy + y, CELL, 1.5);
      // 뾰족 아치 색유리창
      ctx.fillStyle = rgba(190, 188, 180);
      ctx.beginPath();
      ctx.moveTo(ox + 36, oy + 118);
      ctx.lineTo(ox + 36, oy + 56);
      ctx.lineTo(ox + 64, oy + 12);
      ctx.lineTo(ox + 92, oy + 56);
      ctx.lineTo(ox + 92, oy + 118);
      ctx.fill();
      const cols = [
        [196, 60, 56],
        [60, 100, 190],
        [230, 190, 60],
        [70, 150, 100],
      ];
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 2; c++) {
          const k = cols[(r + c * 2 + Math.floor(rnd() * 2)) % 4];
          ctx.fillStyle = rgba(k[0], k[1], k[2], 0.9);
          ctx.fillRect(ox + 42 + c * 22, oy + 36 + r * 20, 20, 18);
        }
      }
      ctx.fillStyle = rgba(190, 188, 180);
      ctx.fillRect(ox + 42, oy + 54, 42, 2);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'stationPanel': {
      wallBase(ctx, ox, oy, rnd, 214);
      ctx.fillStyle = rgba(120, 128, 136);
      ctx.fillRect(ox, oy + 30, CELL, 6);
      glass(ctx, ox + 8, oy + 44, CELL - 16, 50, rnd, { interior: 3, cross: false });
      ctx.fillStyle = rgba(0, 0, 0, 0.1);
      for (let x = 0; x < CELL; x += 32) ctx.fillRect(ox + x, oy, 1.5, CELL);
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'publicWin': {
      wallBase(ctx, ox, oy, rnd, 226);
      for (const x of [14, 70]) glass(ctx, ox + x, oy + 24, 44, 76, rnd, { cross: true });
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'otherWall': {
      wallBase(ctx, ox, oy, rnd, 226);
      glass(ctx, ox + 14, oy + 32, 40, 50, rnd, {});
      glass(ctx, ox + 74, oy + 32, 40, 50, rnd, {});
      stains(ctx, ox, oy, rnd, 3);
      break;
    }
    case 'blank1':
    case 'blank2':
    case 'blank3': {
      wallBase(ctx, ox, oy, rnd, name === 'blank1' ? 222 : 232);
      if (name === 'blank1') {
        // 거푸집 자국
        ctx.fillStyle = rgba(0, 0, 0, 0.1);
        for (let y = 0; y < CELL; y += 32) ctx.fillRect(ox, oy + y, CELL, 1.5);
        for (let x = 0; x < CELL; x += 64) ctx.fillRect(ox + x, oy, 1.5, CELL);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = rgba(0, 0, 0, 0.18);
          ctx.beginPath();
          ctx.arc(ox + 16 + (i % 2) * 96, oy + 16 + Math.floor(i / 2) * 32, 1.6, 0, 7);
          ctx.fill();
        }
      } else if (name === 'blank2') {
        // 가스관과 소화전 표시
        ctx.strokeStyle = rgba(200, 160, 50);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ox + 90, oy);
        ctx.lineTo(ox + 90, oy + CELL);
        ctx.stroke();
        ctx.fillStyle = rgba(190, 40, 40);
        ctx.fillRect(ox + 20, oy + 70, 22, 30);
        ctx.fillStyle = rgba(255, 255, 255, 0.85);
        ctx.fillRect(ox + 23, oy + 74, 16, 8);
      } else {
        ctx.fillStyle = rgba(0, 0, 0, 0.05);
        for (let i = 0; i < 6; i++)
          ctx.fillRect(ox + rnd() * CELL, oy + rnd() * CELL, 18 + rnd() * 30, 12 + rnd() * 20);
      }
      stains(ctx, ox, oy, rnd, 5);
      break;
    }
    case 'groundBand': {
      wallBase(ctx, ox, oy, rnd, 190);
      ctx.fillStyle = rgba(0, 0, 0, 0.18);
      ctx.fillRect(ox, oy + 100, CELL, 28);
      stains(ctx, ox, oy, rnd, 4);
      break;
    }
    case 'dong0':
    case 'dong1':
    case 'dong2':
    case 'dong3': {
      wallBase(ctx, ox, oy, rnd, 234);
      const n = { dong0: '101', dong1: '102', dong2: '103', dong3: '104' }[name];
      ctx.fillStyle = rgba(34, 74, 138);
      ctx.fillRect(ox, oy + 20, CELL, 88);
      ctx.fillStyle = rgba(255, 255, 255, 0.95);
      ctx.font = `bold 46px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(n, ox + CELL / 2, oy + 74);
      ctx.font = `bold 24px ${FONT}`;
      ctx.fillText('동', ox + CELL / 2 + 46, oy + 96);
      ctx.textAlign = 'left';
      break;
    }
    case 'darkGlass': {
      ctx.fillStyle = rgba(26, 30, 36);
      ctx.fillRect(ox, oy, CELL, CELL);
      break;
    }
    case 'garage': {
      wallBase(ctx, ox, oy, rnd, 200);
      ctx.fillStyle = rgba(168, 170, 168);
      ctx.fillRect(ox + 10, oy + 30, CELL - 20, 98);
      for (let y = 32; y < 126; y += 12) {
        ctx.fillStyle = rgba(0, 0, 0, 0.16);
        ctx.fillRect(ox + 10, oy + y, CELL - 20, 1.6);
      }
      break;
    }
    default:
      wallBase(ctx, ox, oy, rnd, 226);
  }
  ctx.restore();
}

export function paintFacadeAtlas(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8e6e0';
  ctx.fillRect(0, 0, ATLAS, ATLAS);
  for (const [name, i] of Object.entries(CELLS)) {
    const ox = (i % 8) * CELL;
    const oy = Math.floor(i / 8) * CELL;
    paintCell(ctx, name, ox, oy, hashStr(name) % 9973);
  }
  return canvas;
}

// 셀의 UV 사각형(가장자리 번짐을 막으려고 안쪽으로 조금 들인다)
export function cellUv(idx, pad = 1.5) {
  const ox = (idx % 8) * CELL + pad;
  const oy = Math.floor(idx / 8) * CELL + pad;
  const s = CELL - pad * 2;
  // canvas 는 위가 v=1 인 텍스처(flipY 기본값): v = 1 - y/ATLAS
  return {
    u0: ox / ATLAS,
    u1: (ox + s) / ATLAS,
    v0: 1 - (oy + s) / ATLAS,
    v1: 1 - oy / ATLAS,
  };
}

// ---- 간판 아틀라스 ----
export const SIGN_W = 256;
export const SIGN_H = 64;

const SIGN_STYLES = [
  { bg: [190, 30, 40], fg: [255, 255, 255] },
  { bg: [20, 60, 130], fg: [255, 255, 255] },
  { bg: [24, 24, 28], fg: [255, 214, 70] },
  { bg: [245, 245, 240], fg: [200, 30, 40] },
  { bg: [30, 120, 70], fg: [255, 255, 255] },
  { bg: [250, 200, 40], fg: [30, 30, 34] },
  { bg: [240, 240, 236], fg: [30, 40, 60] },
  { bg: [110, 40, 120], fg: [255, 255, 255] },
];

export class SignAtlas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cols = Math.floor(canvas.width / SIGN_W);
    this.rows = Math.floor(canvas.height / SIGN_H);
    this.slots = new Map();
    this.n = 0;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.dirty = true;
  }

  // text 와 종류(shop, plate, bus, banner)로 한 칸을 그린다. 같은 것은 다시 쓴다.
  slot(text, kind = 'shop') {
    const key = kind + '|' + text;
    if (this.slots.has(key)) return this.slots.get(key);
    const i = this.n % (this.cols * this.rows);
    this.n++;
    this.paint(i, text, kind);
    this.slots.set(key, i);
    this.dirty = true;
    return i;
  }

  uv(i, pad = 1) {
    const cx = i % this.cols;
    const cy = Math.floor(i / this.cols);
    const W = this.canvas.width;
    const H = this.canvas.height;
    return {
      u0: (cx * SIGN_W + pad) / W,
      u1: ((cx + 1) * SIGN_W - pad) / W,
      v0: 1 - ((cy + 1) * SIGN_H - pad) / H,
      v1: 1 - (cy * SIGN_H + pad) / H,
    };
  }

  paint(i, text, kind) {
    const ctx = this.ctx;
    const x = (i % this.cols) * SIGN_W;
    const y = Math.floor(i / this.cols) * SIGN_H;
    const rnd = mulberry32(hashStr(text) + 5);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, SIGN_W, SIGN_H);
    ctx.clip();
    let st = SIGN_STYLES[Math.floor(rnd() * SIGN_STYLES.length)];
    if (kind === 'plate') st = { bg: [26, 88, 168], fg: [255, 255, 255] };
    if (kind === 'bus') st = { bg: [38, 44, 52], fg: [255, 255, 255] };
    if (kind === 'banner') st = SIGN_STYLES[Math.floor(rnd() * 5)];
    if (kind === 'gym') st = { bg: [20, 20, 22], fg: [255, 208, 36] };
    const g = ctx.createLinearGradient(x, y, x, y + SIGN_H);
    g.addColorStop(0, rgba(st.bg[0] + 18, st.bg[1] + 18, st.bg[2] + 18));
    g.addColorStop(1, rgba(st.bg[0] - 14, st.bg[1] - 14, st.bg[2] - 14));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, SIGN_W, SIGN_H);
    // 테두리
    ctx.strokeStyle =
      kind === 'plate' ? rgba(255, 255, 255) : rgba(st.fg[0], st.fg[1], st.fg[2], 0.8);
    ctx.lineWidth = kind === 'plate' ? 3 : 2;
    ctx.strokeRect(x + 4, y + 4, SIGN_W - 8, SIGN_H - 8);
    ctx.fillStyle = rgba(st.fg[0], st.fg[1], st.fg[2]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = kind === 'plate' ? 30 : kind === 'gym' ? 40 : 34;
    ctx.font = `bold ${size}px ${FONT}`;
    const maxW = SIGN_W - 28;
    const w = ctx.measureText(text).width;
    if (w > maxW) {
      size = Math.max(14, Math.floor((size * maxW) / w));
      ctx.font = `bold ${size}px ${FONT}`;
    }
    const cy = kind === 'plate' ? y + SIGN_H * 0.42 : y + SIGN_H / 2 + 1;
    ctx.fillText(text, x + SIGN_W / 2, cy);
    if (kind === 'plate') {
      ctx.font = `bold 11px ${FONT}`;
      ctx.fillText('→', x + SIGN_W / 2, y + SIGN_H - 12);
    }
    ctx.restore();
  }
}

// 기본 간판 이름 풀(가게 종류별). 실제 업소 이름이 아니다.
export const SHOP_NAMES = {
  convenience: ['24 편의점', '미니스톱 24', '편의점 24시'],
  pharmacy: ['온누리 약국', '건강약국', '24시 약국'],
  cafe: ['카페 모카', '커피나무', '로스터리 온', '카페 하루', '브런치 카페'],
  restaurant: [
    '맛나 식당',
    '고향 국밥',
    '할매 칼국수',
    '24시 해장국',
    '돼지 김치찜',
    '일품 중식',
    '스시 오마카세',
  ],
  fast_food: ['치킨 앤 맥주', '분식 천국', '떡볶이 나라', '버거 팩토리'],
  hair: ['헤어 살롱', '뷰티 미용실', '이발관'],
  academy: ['수학 학원', '영어 학원', '코딩 학원', '태권도장', '피아노 학원'],
  clinic: ['연세 내과', '튼튼 정형외과', '미소 치과', '다나 피부과', '동물병원'],
  bank: ['신협', '새마을금고', '우리 은행'],
  other: [
    '부동산',
    '세탁소',
    '꽃집',
    '노래방',
    '당구장',
    '네일아트',
    '인테리어',
    '철물점',
    '고시원',
    '스터디 카페',
    'PC방',
    '세차장',
    '마트',
    '문구점',
    '안경점',
  ],
};
export const SHOP_ALL = Object.values(SHOP_NAMES).flat();
