// 집 옷장 가구(로우폴리 상자 조합). 크기와 자리는 map.js 의 'wardrobe' 충돌 상자에서 읽어 늘 맞춘다.
// 북쪽 창 밑에 놓인 낮은 옷장이다: 서랍 세 단, 위에 개어 둔 옷. 앞면(서랍)이 남쪽, 카메라 쪽을 본다.

import { PLACES } from '../world/map.js';
import { addBox, newGroup } from './world-kit.js';

const WOOD = '#9a6b3f';
const WOOD_DARK = '#7d5430';
const TOP = '#b98a5e';
const KNOB = '#e8c14a';
const FOLDED = ['#e08a6a', '#3f9aa6', '#f1ece0', '#5b7fa8'];

export const wardrobeBox = () => PLACES.home.colliders.find((c) => c.id === 'wardrobe');

export function addWardrobe(parent) {
  const c = wardrobeBox();
  const g = newGroup('wardrobe');
  g.position.set(c.x, 0, c.z);
  const front = c.d / 2; // 앞면(남쪽) z
  // 몸통과 윗판
  addBox(g, { w: c.w, h: c.h - 0.05, d: c.d, y: 0.05, color: WOOD });
  addBox(g, { w: c.w + 0.04, h: 0.05, d: c.d + 0.04, y: c.h - 0.05, color: TOP });
  // 받침 다리
  for (const sx of [-1, 1])
    addBox(g, {
      w: 0.08,
      h: 0.05,
      d: 0.08,
      x: sx * (c.w / 2 - 0.08),
      z: front - 0.08,
      color: WOOD_DARK,
    });
  // 서랍 세 단(앞으로 살짝 튀어나온 판)과 손잡이
  const rows = 3;
  const innerH = c.h - 0.16;
  const rowH = innerH / rows;
  for (let i = 0; i < rows; i += 1) {
    const y = 0.09 + i * rowH;
    addBox(g, { w: c.w - 0.14, h: rowH - 0.04, d: 0.03, y, z: front + 0.005, color: WOOD_DARK });
    addBox(g, {
      w: 0.16,
      h: 0.03,
      d: 0.04,
      y: y + rowH / 2 - 0.03,
      z: front + 0.03,
      color: KNOB,
      cast: false,
    });
  }
  // 윗판 위에 개어 둔 옷
  const top = c.h;
  FOLDED.slice(0, 3).forEach((color, i) =>
    addBox(g, {
      w: 0.34,
      h: 0.05,
      d: 0.26,
      x: -0.4,
      y: top + i * 0.05,
      z: 0.02,
      color,
      ry: i * 0.06,
    }),
  );
  addBox(g, { w: 0.3, h: 0.05, d: 0.24, x: 0.28, y: top, z: -0.02, color: FOLDED[3], ry: -0.08 });
  addBox(g, {
    w: 0.3,
    h: 0.05,
    d: 0.24,
    x: 0.28,
    y: top + 0.05,
    z: -0.02,
    color: FOLDED[0],
    ry: 0.1,
  });
  parent.add(g);
  return g;
}
