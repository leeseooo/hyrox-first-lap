// 데드리프트 포즈 표. progress 0(바닥)에서 1(락아웃)까지의 키프레임이다.
// 길이는 m, 각도는 도. hipDrop 은 서 있을 때보다 골반이 내려간 높이,
// hipBack 은 골반이 뒤로 빠진 거리다. barY 는 바 중심의 높이(바닥 0.225 에서 락아웃 0.86 까지 거의 일정한 속도),
// barZ 는 바가 뒤로 물러나지 않게 하는 바닥값이다. 앞뒤 위치는 다리 앞면이 정하고 이 값보다 뒤로는 가지 않는다.
// 바가 무릎을 지난 뒤에는 이 값이 바를 거의 수직으로 세워 두고, 골반이 앞으로 와서 허벅지가 바에 닿는다(락아웃).
// barGap 은 바가 허벅지와 정강이 앞면에서 떨어진 거리(0 이면 스친다)다.
// lean 은 상체가 앞으로 숙은 각도(음수는 뒤로 젖힘)의 예상값이다.
// 실제 숙임은 팔이 곧게 펴지는 값을 pose.js 가 풀어서 구한다. 이 값은 해가 둘일 때 고르는 기준이다.
// 골반 값은 정강이가 거의 수직(3~6도)이고 무릎 굽힘이 98도(바닥)에서 0도(락아웃)로 고르게 줄도록 맞췄다.
// 시작 자세는 상체가 약 54도 숙고, 바닥에서 무릎이 지날 때까지 숙임이 거의 그대로다(다리부터 편다).
// 값은 화면을 보며 조정한다. 각도와 접촉은 pose.test.js 와 pose-deadlift.test.js 가 지킨다.
// prettier-ignore
export const DEADLIFT_KEYS = [
  { p: 0, hipDrop: 0.44, hipBack: 0.448, lean: 54, barY: 0.225, barZ: -0.1, barGap: 0.012, kneeOut: 0 },
  { p: 0.1, hipDrop: 0.382, hipBack: 0.45, lean: 53, barY: 0.2885, barZ: 0, barGap: 0.012, kneeOut: 0 },
  { p: 0.2, hipDrop: 0.318, hipBack: 0.443, lean: 53, barY: 0.352, barZ: 0.004, barGap: 0.012, kneeOut: 0 },
  { p: 0.3, hipDrop: 0.25, hipBack: 0.424, lean: 54, barY: 0.4155, barZ: 0.01, barGap: 0.012, kneeOut: 0 },
  { p: 0.4, hipDrop: 0.186, hipBack: 0.394, lean: 54, barY: 0.479, barZ: 0.03, barGap: 0.012, kneeOut: 0 },
  { p: 0.5, hipDrop: 0.136, hipBack: 0.359, lean: 51, barY: 0.5425, barZ: 0.05, barGap: 0.012, kneeOut: 0 },
  { p: 0.6, hipDrop: 0.095, hipBack: 0.316, lean: 47, barY: 0.606, barZ: 0.052, barGap: 0.012, kneeOut: 0 },
  { p: 0.7, hipDrop: 0.061, hipBack: 0.267, lean: 42, barY: 0.6695, barZ: 0.054, barGap: 0.012, kneeOut: 0.05 },
  { p: 0.8, hipDrop: 0.034, hipBack: 0.212, lean: 34, barY: 0.733, barZ: 0.056, barGap: 0.012, kneeOut: 0.05 },
  { p: 0.9, hipDrop: 0.01, hipBack: 0.131, lean: 23, barY: 0.7965, barZ: 0.058, barGap: 0.01, kneeOut: 0.05 },
  { p: 0.95, hipDrop: 0.002, hipBack: 0.07, lean: 14, barY: 0.828, barZ: 0.06, barGap: 0.008, kneeOut: 0.05 },
  { p: 0.975, hipDrop: 0.003, hipBack: 0.02, lean: 5, barY: 0.847, barZ: 0.062, barGap: 0.008, kneeOut: 0.05 },
  { p: 1, hipDrop: 0.003, hipBack: 0.008, lean: 0, barY: 0.86, barZ: 0.06, barGap: 0.008, kneeOut: 0.05 },
];

// 몸 굵기(반지름, m). athlete.glb 피부 꼭짓점에서 뼈 축까지 잰 앞면 값이다: [관절에 가까운 쪽, 먼 쪽]
export const LEG_R = { thigh: [0.115, 0.085], shin: [0.055, 0.04] };
export const BAR_R = 0.014; // 바 샤프트 반지름(barbell.md)

// 키 사이를 단조 3차 곡선(Fritsch-Carlson)으로 이어서 한 시점의 값을 돌려준다.
// 키마다 속도가 0 으로 멈추지 않고 이어지며, 키 값 밖으로 넘치지 않는다. 처음과 끝에서만 속도가 0 이다.
function slopes(keys, name) {
  const n = keys.length;
  const d = [];
  for (let i = 0; i < n - 1; i += 1)
    d.push((keys[i + 1][name] - keys[i][name]) / (keys[i + 1].p - keys[i].p));
  const m = [0];
  for (let i = 1; i < n - 1; i += 1) {
    if (d[i - 1] * d[i] <= 0) m.push(0);
    else {
      const h0 = keys[i].p - keys[i - 1].p;
      const h1 = keys[i + 1].p - keys[i].p;
      const w0 = 2 * h1 + h0;
      const w1 = h1 + 2 * h0;
      m.push((w0 + w1) / (w0 / d[i - 1] + w1 / d[i]));
    }
  }
  m.push(0);
  return m;
}

export function sampleKeys(keys, p) {
  const x = Math.min(1, Math.max(0, p));
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1].p) i += 1;
  const a = keys[i];
  const b = keys[i + 1];
  const h = b.p - a.p;
  const t = Math.min(1, Math.max(0, (x - a.p) / h));
  const t2 = t * t;
  const t3 = t2 * t;
  const out = { p: x };
  for (const k of Object.keys(a)) {
    if (k === 'p') continue;
    const m = slopes(keys, k);
    out[k] =
      (2 * t3 - 3 * t2 + 1) * a[k] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * b[k] +
      (t3 - t2) * h * m[i + 1];
  }
  return out;
}
