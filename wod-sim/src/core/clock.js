// 시계 규칙: 코어는 dt 만 받는다. 실제 경과 시간을 잘게 나눠도 합은 그대로여야 한다.
// 탭이 가려져도, 프레임이 밀려도 기록에 이득이나 손해가 없게 하는 바탕이다.

export const MAX_STEP = 1 / 60;

// dt 를 maxStep 이하 조각으로 나눈다. 조각의 합은 dt 와 같다.
export function splitDt(dt, maxStep = MAX_STEP) {
  if (!(dt > 0)) return [];
  const n = Math.ceil(dt / maxStep - 1e-9);
  const out = new Array(n).fill(dt / n);
  return out;
}

// 한 판의 시계. 시간 제한을 넘으면 done 이 된다. 일시정지는 따로 두지 않는다(실시간 판).
export function createClock(timeCapSec) {
  return { t: 0, timeCapSec, done: false };
}

export function tickClock(clock, dt) {
  if (clock.done) return clock;
  clock.t = Math.min(clock.t + dt, clock.timeCapSec);
  if (clock.t >= clock.timeCapSec) clock.done = true;
  return clock;
}
