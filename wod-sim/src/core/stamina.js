// 체력과 피로 모델. DOM, 시계, Math.random 을 모른다.
// technical-design 6절: 전신 저장량 W(임계 파워 CP 와 W' 균형을 단순화)와 부위 피로 4개.
//
// 쓰는 쪽(운동 상태 기계를 부르는 바깥 틀)의 순서:
//   1. lim = limits(st) 를 운동 입력에 넣는다: { press, limits: lim }
//   2. 운동이 돌려준 s.power 로 spend(st, s.power, dt) 를 부른다. 쉴 때는 restStep(st, dt)
//   3. rep 나 stroke 사건이 나오면 addFatigue(st, 운동, rel) 을 부른다

export const PARTS = ['lower', 'back', 'grip', 'shoulder'];

// TUNE: 아래 수치는 모두 시작값이다. 봇 시뮬(balance)으로 정한다.
export const TUNE = {
  wMax: 12000, // TUNE: 전신 저장량 최대(J). 크면 오래 버틴다
  cp: 180, // TUNE: 한계 출력 CP(W). 이 아래로 쓰면 W 가 찬다
  unlockFrac: 0.5, // TUNE: 바닥난 뒤 W 가 이 비율까지 차야 다시 힘을 쓴다. 높을수록 바닥난 시간이 길다
  depletedFrac: 0.6, // TUNE: 바닥난 동안 낼 수 있는 출력은 CP 의 이 비율. 낮을수록 바닥난 뒤가 아프다
  loadK: 1.5, // TUNE: rel^k 의 k. 무거울수록 피로가 가파르게 쌓인다
  // 운동별로 반복(스트로크) 한 번에 부위마다 쌓이는 기본 피로. rel 1 일 때 값이다
  load: {
    deadlift: { lower: 0.05, back: 0.07, grip: 0.06, shoulder: 0.01 }, // TUNE
    burpee: { lower: 0.05, back: 0.02, grip: 0.01, shoulder: 0.05 }, // TUNE
    row: { lower: 0.03, back: 0.03, grip: 0.05, shoulder: 0.01 }, // TUNE
  },
  recoverPerSec: 0.004, // TUNE: 쉴 때 부위 피로가 초당 줄어드는 양(0.004 면 완전 회복에 약 4분)
  forceLoss: 0.5, // TUNE: 피로 1 이면 부위 최대 힘이 이만큼 줄어든다
  windowLoss: { fatigue: 0.35, strain: 0.15 }, // TUNE: 판정 창이 줄어드는 정도
  windowMin: 0.4, // TUNE: 판정 창 배율의 바닥
  minTimeGain: { fatigue: 0.8, strain: 0.4 }, // TUNE: 단계 최소 시간이 늘어나는 정도
  speedLoss: { fatigue: 0.4, strain: 0.3 }, // TUNE: 애니메이션과 움직임 속도가 줄어드는 정도
  maxLevelMix: 0.5, // TUNE: 전체 피로 수준 = 최대 부위와 평균의 섞음 비율(최대 쪽 비중)
};

export function createStamina() {
  const fatigue = {};
  for (const p of PARTS) fatigue[p] = 0;
  return { W: TUNE.wMax, fatigue, depleted: false };
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));

// 바닥난 동안의 출력 상한(W)
export const depletedCap = () => TUNE.cp * TUNE.depletedFrac;

// 이번 걸음에 실제로 낼 수 있는 출력을 돌려준다. 바닥나면 CP 의 depletedFrac 배로 잘린다.
export function spend(st, power, dt) {
  const cap = st.depleted ? depletedCap() : Infinity;
  const p = Math.min(Math.max(0, power), cap);
  if (p > TUNE.cp) {
    st.W -= (p - TUNE.cp) * dt;
    if (st.W <= 0) {
      st.W = 0;
      st.depleted = true;
    }
  } else {
    st.W += (TUNE.cp - p) * dt * (1 - st.W / TUNE.wMax);
    st.W = Math.min(TUNE.wMax, st.W);
    if (st.depleted && st.W >= TUNE.unlockFrac * TUNE.wMax) st.depleted = false;
  }
  return p;
}

// 쉬는 걸음: 출력 0 으로 W 를 채우고 부위 피로를 조금 푼다.
export function restStep(st, dt) {
  spend(st, 0, dt);
  for (const p of PARTS) {
    st.fatigue[p] = Math.max(0, st.fatigue[p] - TUNE.recoverPerSec * dt);
  }
}

// 반복(스트로크) 한 번의 피로를 더한다. rel 은 선택 중량 대 그 부위 능력(0 초과, 보통 0..1.2).
export function addFatigue(st, exercise, rel = 1) {
  const L = TUNE.load[exercise];
  if (!L) throw new Error(`알 수 없는 운동: ${exercise}`);
  const r = Math.max(0, rel) ** TUNE.loadK;
  for (const p of PARTS) {
    st.fatigue[p] = clamp01(st.fatigue[p] + L[p] * r);
  }
}

// 전체 피로 수준 0..1. 가장 지친 부위와 평균을 섞는다.
export function fatigueLevel(st) {
  let max = 0;
  let sum = 0;
  for (const p of PARTS) {
    max = Math.max(max, st.fatigue[p]);
    sum += st.fatigue[p];
  }
  const mean = sum / PARTS.length;
  return TUNE.maxLevelMix * max + (1 - TUNE.maxLevelMix) * mean;
}

// 피로 수준과 W 부담(strain 0..1)에서 배율을 만든다. 체력 객체가 없는 쪽(입력의 fatigue 만 있는 경우)도 쓴다.
//   force: 부위별 최대 힘 배율(1 이 온전)
//   windowMul: 판정 창 폭 배율(작을수록 좁다)
//   minTimeMul: 단계 최소 시간 배율(클수록 느리다)
//   speedMul: 속도 배율(애니메이션과 움직임)
//   powerCap: 낼 수 있는 출력 상한(W). 바닥나면 CP 의 depletedFrac 배, 아니면 Infinity
export function limitsAt(level, strain = 0, depleted = false, parts = null) {
  const lv = clamp01(level);
  const sn = clamp01(strain);
  const force = {};
  for (const p of PARTS) {
    const f = parts ? parts[p] : lv;
    force[p] = 1 - TUNE.forceLoss * clamp01(f);
  }
  return {
    level: lv,
    strain: sn,
    depleted,
    force,
    windowMul: Math.max(
      TUNE.windowMin,
      1 - TUNE.windowLoss.fatigue * lv - TUNE.windowLoss.strain * sn,
    ),
    minTimeMul: 1 + TUNE.minTimeGain.fatigue * lv + TUNE.minTimeGain.strain * sn,
    speedMul: 1 - TUNE.speedLoss.fatigue * lv - TUNE.speedLoss.strain * sn,
    powerCap: depleted ? depletedCap() : Infinity,
  };
}

export function limits(st) {
  const strain = 1 - st.W / TUNE.wMax;
  return limitsAt(fatigueLevel(st), strain, st.depleted, st.fatigue);
}
