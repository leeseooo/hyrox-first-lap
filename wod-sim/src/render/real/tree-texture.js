// 나무 질감 그림판을 캔버스로 그린다(밖에서 받은 그림 없음). 브라우저 또는 OffscreenCanvas 에서만 돈다.
// 색은 거의 회색 계열의 밝기 무늬만 그린다. 색깔은 모양의 정점 색과 나무마다의 색 흔들림이 입힌다.
// 잎 칸은 잎 사이가 투명하다(알파 테스트로 구멍을 낸다). 칸 배치는 tree-atlas.js.
import { mulberry32, tileNoise } from './rng.js';
import { TREE_ATLAS_H, TREE_ATLAS_W, TREE_CELL, TREE_CELLS } from './tree-atlas.js';

const gray = (b, warm = 0, a = 1) => {
  const v = Math.max(0, Math.min(1, b)) * 255;
  return `rgba(${Math.round(v * (1 + warm * 0.07))},${Math.round(v)},${Math.round(v * (1 - warm * 0.1))},${a})`;
};

// 칸 하나에 그리도록 좌표를 옮기고 칸 밖은 자른다
function inCell(ctx, name, fn) {
  const [c, r] = TREE_CELLS[name];
  ctx.save();
  ctx.translate(c * TREE_CELL, r * TREE_CELL);
  ctx.beginPath();
  ctx.rect(0, 0, TREE_CELL, TREE_CELL);
  ctx.clip();
  fn();
  ctx.restore();
}

// 나무껍질: 세로로 갈라진 줄무늬. 가로로 이어 붙게 노이즈 주기를 맞춘다.
function paintBark(ctx, seed) {
  const [c, r] = TREE_CELLS.bark;
  const S = TREE_CELL;
  const img = ctx.createImageData(S, S);
  const rnd = mulberry32(seed * 31 + 5);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const n1 = tileNoise(u * 9, v * 1.3, 9, seed);
      const n2 = tileNoise(u * 36 + 3, v * 3, 36, seed + 7);
      const n3 = tileNoise(u * 64, v * 30, 64, seed + 13);
      // 세로로 길게 갈라진 틈: 값이 한 줄 근처인 곳이 어둡다
      const ridge = Math.abs(n1 - 0.5);
      const crack = ridge < 0.09 ? Math.pow(1 - ridge / 0.09, 1.5) : 0;
      const plate = (n2 - 0.5) * 0.42 + (n3 - 0.5) * 0.14;
      let b = 0.72 + plate - crack * 0.42 + (rnd() - 0.5) * 0.06;
      b = Math.max(0.12, Math.min(1, b));
      const i = (y * S + x) * 4;
      img.data[i] = b * 255 * 1.04;
      img.data[i + 1] = b * 255;
      img.data[i + 2] = b * 255 * 0.93;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, c * S, r * S);
}

function paintSolid(ctx) {
  inCell(ctx, 'solid', () => {
    ctx.fillStyle = gray(0.92, 0.2);
    ctx.fillRect(0, 0, TREE_CELL, TREE_CELL);
  });
}

// 느티 잎 하나: 끝이 뾰족한 타원 + 가운데 잎맥
function zelkovaLeaf(ctx, x, y, a, len, wid, b, warm) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.22, -wid * 0.95, len * 0.7, -wid * 0.7, len, 0);
  ctx.bezierCurveTo(len * 0.7, wid * 0.7, len * 0.22, wid * 0.95, 0, 0);
  ctx.closePath();
  ctx.fillStyle = gray(b, warm);
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len * 0.92, 0);
  ctx.strokeStyle = gray(b - 0.2, warm, 0.55);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function paintZelkova(ctx, seed) {
  inCell(ctx, 'zelkova', () => {
    const rnd = mulberry32(seed * 17 + 1);
    const C = TREE_CELL / 2;
    // 안쪽(어둡고 촘촘) 한 겹, 바깥(밝고 성긴) 한 겹
    for (const [n, rmax, b0, b1, lenK] of [
      [150, 78, 0.38, 0.62, 1.0],
      [190, 100, 0.6, 1.0, 0.95],
    ]) {
      for (let i = 0; i < n; i++) {
        const th = rnd() * Math.PI * 2;
        const rr = rmax * Math.pow(rnd(), 0.62);
        const x = C + Math.cos(th) * rr;
        const y = C + Math.sin(th) * rr;
        const a = th + (rnd() - 0.5) * 2.2;
        const len = (30 + rnd() * 14) * lenK;
        const wid = len * (0.36 + rnd() * 0.1);
        const edge = rr / rmax;
        const b = b0 + (b1 - b0) * (0.35 * edge + 0.65 * rnd());
        zelkovaLeaf(ctx, x, y, a, len, wid, b, (rnd() - 0.5) * 0.4);
      }
    }
    // 한가운데 빈 곳을 채운다
    for (let i = 0; i < 26; i++) {
      const th = rnd() * Math.PI * 2;
      const rr = rnd() * 22;
      const len = 30 + rnd() * 10;
      zelkovaLeaf(
        ctx,
        C + Math.cos(th) * rr,
        C + Math.sin(th) * rr,
        rnd() * 6.3,
        len,
        len * 0.4,
        0.5 + rnd() * 0.4,
        0,
      );
    }
  });
}

// 은행 부채잎 하나: 가운데가 살짝 갈라진 부채꼴 + 부챗살 잎맥
function ginkgoLeaf(ctx, x, y, a, R, b, warm) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const spread = 2.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(R * 0.1, 0, R, -spread / 2, -0.07);
  ctx.lineTo(R * 0.72, 0);
  ctx.lineTo(R * 0.1 + Math.cos(0.07) * R, Math.sin(0.07) * R);
  ctx.arc(R * 0.1, 0, R, 0.07, spread / 2);
  ctx.closePath();
  ctx.fillStyle = gray(b, warm);
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.stroke();
  ctx.strokeStyle = gray(b - 0.18, warm, 0.5);
  ctx.lineWidth = 0.9;
  for (let k = -3; k <= 3; k++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const t = (k / 3) * (spread / 2) * 0.86;
    ctx.lineTo(R * 0.1 + Math.cos(t) * R * 0.92, Math.sin(t) * R * 0.92);
    ctx.stroke();
  }
  ctx.restore();
}

function paintGinkgo(ctx, seed) {
  inCell(ctx, 'ginkgo', () => {
    const rnd = mulberry32(seed * 19 + 3);
    const C = TREE_CELL / 2;
    for (const [n, rmax, b0, b1] of [
      [110, 74, 0.45, 0.7],
      [130, 94, 0.68, 1.0],
    ]) {
      for (let i = 0; i < n; i++) {
        const th = rnd() * Math.PI * 2;
        const rr = rmax * Math.pow(rnd(), 0.6);
        const R = 24 + rnd() * 12;
        const edge = rr / rmax;
        ginkgoLeaf(
          ctx,
          C + Math.cos(th) * rr,
          C + Math.sin(th) * rr,
          th + (rnd() - 0.5) * 2.4,
          R,
          b0 + (b1 - b0) * (0.35 * edge + 0.65 * rnd()),
          (rnd() - 0.5) * 0.4,
        );
      }
    }
    for (let i = 0; i < 22; i++) {
      const th = rnd() * Math.PI * 2;
      const rr = rnd() * 22;
      ginkgoLeaf(
        ctx,
        C + Math.cos(th) * rr,
        C + Math.sin(th) * rr,
        rnd() * 6.3,
        28,
        0.5 + rnd() * 0.4,
        0,
      );
    }
  });
}

function needle(ctx, x0, y0, a, len, w, b, warm) {
  const bend = Math.sin(x0 * 0.7 + y0 * 1.3) * 0.5 * 0.18;
  const x1 = x0 + Math.cos(a) * len;
  const y1 = y0 + Math.sin(a) * len;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(
    (x0 + x1) / 2 - Math.sin(a) * len * bend,
    (y0 + y1) / 2 + Math.cos(a) * len * bend,
    x1,
    y1,
  );
  ctx.lineWidth = w;
  ctx.strokeStyle = gray(b, warm);
  ctx.stroke();
}

// 솔잎 뭉치: 한가운데에서 사방으로 뻗는 솔잎 다발
function paintTuft(ctx, seed) {
  inCell(ctx, 'tuft', () => {
    const rnd = mulberry32(seed * 23 + 9);
    const C = TREE_CELL / 2;
    ctx.lineCap = 'round';
    ctx.fillStyle = gray(0.45, 0.3);
    ctx.beginPath();
    ctx.arc(C, C, 26, 0, Math.PI * 2);
    ctx.fill();
    for (const [n, lmin, lmax, b0, b1, w] of [
      [220, 50, 98, 0.5, 0.7, 3.4],
      [300, 40, 106, 0.66, 0.92, 2.8],
    ]) {
      for (let i = 0; i < n; i++) {
        const th = rnd() * Math.PI * 2;
        const r0 = rnd() * 16;
        const len = lmin + rnd() * (lmax - lmin);
        needle(
          ctx,
          C + Math.cos(th) * r0,
          C + Math.sin(th) * r0,
          th + (rnd() - 0.5) * 0.35,
          len,
          w,
          b0 + (b1 - b0) * rnd(),
          (rnd() - 0.5) * 0.4,
        );
      }
    }
  });
}

// 소나무 가지 한 줄: 가로로 뻗는 잔가지와 양쪽으로 나는 솔잎 다발
function paintSpray(ctx, seed) {
  inCell(ctx, 'spray', () => {
    const rnd = mulberry32(seed * 29 + 11);
    const S = TREE_CELL;
    const Y = S / 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = gray(0.3, 0.6);
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(6, Y);
    ctx.lineTo(S - 14, Y);
    ctx.stroke();
    for (let pass = 0; pass < 2; pass++) {
      for (let s = 0; s < 44; s++) {
        const t = (s + rnd() * 0.8) / 44;
        const x = 10 + t * (S - 34);
        // 가운데가 길고 끝으로 갈수록 짧다
        const reach =
          (28 + 78 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.04)), 0.7)) *
          (0.8 + rnd() * 0.3);
        for (const side of [-1, 1]) {
          const nn = pass === 0 ? 4 : 5;
          for (let k = 0; k < nn; k++) {
            const a = side * (0.5 + rnd() * 0.75);
            const len = reach * (0.55 + rnd() * 0.45) * (pass === 0 ? 0.85 : 1);
            const b = pass === 0 ? 0.46 + rnd() * 0.18 : 0.58 + rnd() * 0.2;
            needle(
              ctx,
              x,
              Y + side * rnd() * 3,
              a,
              len,
              pass === 0 ? 3.4 : 2.8,
              b,
              (rnd() - 0.5) * 0.4,
            );
          }
        }
      }
    }
  });
}

// 그림판 전체를 그린다. canvas 는 1024 x 512.
export function paintTreeAtlas(canvas, seed = 29) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, TREE_ATLAS_W, TREE_ATLAS_H);
  paintBark(ctx, seed);
  paintSolid(ctx);
  paintZelkova(ctx, seed);
  paintGinkgo(ctx, seed);
  paintTuft(ctx, seed);
  paintSpray(ctx, seed);
}
