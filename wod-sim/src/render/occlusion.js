// 가림 판정: 카메라에서 선수 쪽으로 쏜 선분이 건물이나 나무 덩어리(축정렬 박스)를 지나는가.
// 지나면 그 물체를 반투명하게 만들어 선수가 가려지지 않게 한다. 순수 함수만 있다.

// 선분 a->b 가 박스(min, max)와 만나는가(슬랩 방법). 점은 {x,y,z}.
export function segmentHitsBox(a, b, box) {
  let t0 = 0;
  let t1 = 1;
  for (const axis of ['x', 'y', 'z']) {
    const d = b[axis] - a[axis];
    const lo = box.min[axis];
    const hi = box.max[axis];
    if (Math.abs(d) < 1e-9) {
      if (a[axis] < lo || a[axis] > hi) return false;
      continue;
    }
    let ta = (lo - a[axis]) / d;
    let tb = (hi - a[axis]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

// 충돌 상자(중심 x z, 크기 w d h)에서 가림 상자를 만든다. 위쪽은 빼고 싶으면 yMin 을 올린다.
export function boxOf({ x, z, w, d, h, yMin = 0 }) {
  return {
    min: { x: x - w / 2, y: yMin, z: z - d / 2 },
    max: { x: x + w / 2, y: h, z: z + d / 2 },
  };
}

// 목표 투명도로 지수 보간한다(dt 기반)
export function fadeToward(current, target, dt, rate = 10) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (target - current) * k;
}
