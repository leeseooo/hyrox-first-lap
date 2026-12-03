// 버피 포즈 표. 단계(phase)마다 progress 0에서 1까지의 키프레임 목록이다.
// 길이는 m(월드 좌표, 선수는 +Z 를 보고 왼쪽이 +X, 서 있을 때 발목 쪽이 원점), 각도는 도.
//
// 몸 전체
//   hipY, hipZ   골반 뼈의 월드 높이와 앞뒤 위치(서 있을 때 0.955, -0.043)
//   pitch        골반이 앞으로 숙은 각도(몸통과 다리 뼈대 전체가 같이 눕는다). 90 이면 수평
//   spine        척추 세 마디가 더 숙이는 합계 각도(음수는 젖힘)
//   neck         목이 더 숙이는 각도(음수는 고개를 든다)
// 손(손목 뼈의 월드 좌표)
//   handX        몸 중심에서 좌우 간격(왼손 +, 오른손 -)
//   handY, handZ 손목 높이와 앞뒤
//   handFlat     0 이면 자연스러운 손, 1 이면 손바닥을 바닥에 평평하게(손가락은 앞)
//   elbowOut, elbowUp, elbowBack  팔꿈치가 향할 방향(세 값의 비율만 쓴다)
//   handClap     0 이면 자연스러운 손, 1 이면 손가락이 위, 손바닥이 서로 마주 본다(박수)
//   curl         손가락 말기 각도
// 발(발볼 뼈의 월드 좌표)
//   ballY, ballZ 발볼 높이(바닥에서 0.02)와 앞뒤
//   toe          발끝을 아래로 꺾은 각도(발볼은 반대로 펴서 발가락은 바닥에 눕는다)
//   kneeOut, kneeUp, kneeFwd  무릎이 향할 방향
// 값은 화면을 보며 조정한다. 각도, 높이, 이어짐은 pose-burpee.test.js 가 지킨다.

const smooth = (t) => t * t * (3 - 2 * t);

// 서 있기
export const STAND = {
  hipY: 0.955,
  hipZ: -0.043,
  pitch: 0,
  spine: 0,
  neck: 0,
  handX: 0.26,
  handY: 0.9,
  handZ: 0.0,
  handFlat: 0,
  handClap: 0,
  elbowOut: 0.3,
  elbowUp: 0,
  elbowBack: 0.5,
  curl: 18,
  ballY: 0.02,
  ballZ: 0.055,
  toe: 0,
  kneeOut: 0.1,
  kneeUp: 0,
  kneeFwd: 1,
};

const FLOOR = { handY: 0.045, handFlat: 1, curl: 0, ballY: 0.02 };

// 쪼그려 손 짚기(발 옆 바닥에 손을 짚은 자세). squat 끝, tuck 끝, jump 시작이 이 자세다.
export const SQUAT = {
  ...STAND,
  ...FLOOR,
  hipY: 0.44,
  hipZ: -0.2,
  pitch: 80,
  spine: 8,
  neck: -40,
  handX: 0.22,
  handZ: 0.3,
  toe: 15,
  elbowOut: 0.6,
  elbowUp: 0.2,
  elbowBack: 0.5,
  kneeOut: 0.5,
  kneeUp: 0.3,
  kneeFwd: 1,
};

// 플랭크(팔을 펴고 몸이 일직선, 발끝으로 선다)
export const PLANK = {
  ...SQUAT,
  hipY: 0.425,
  hipZ: -0.185,
  pitch: 72,
  spine: 0,
  neck: -30,
  elbowOut: 0.4,
  elbowUp: 0,
  elbowBack: 1,
  ballZ: -1.0,
  toe: 60,
  kneeOut: 0.1,
  kneeUp: -1,
  kneeFwd: 0,
};

// 가슴이 바닥 가까이 내려간 자세(발과 손은 그대로)
export const CHEST = {
  ...PLANK,
  hipY: 0.2,
  hipZ: -0.14,
  pitch: 86.5,
  spine: -4,
  neck: -35,
  elbowOut: 0.6,
  elbowUp: 0.3,
  elbowBack: 1,
};

// 점프 위로 뛰어 박수를 칠 때(꼭대기). 발이 바닥에서 뜬다.
export const APEX = {
  ...STAND,
  hipY: 1.2,
  hipZ: -0.043,
  pitch: 0,
  spine: -4,
  neck: -8,
  handX: 0.09,
  handY: 2.3,
  handZ: 0.0,
  handClap: 1,
  elbowOut: 0.1,
  elbowUp: 0,
  elbowBack: 0.3,
  curl: 0,
  ballY: 0.3,
  toe: 35,
  kneeOut: 0.2,
  kneeFwd: 1,
};

// 단계 사이에서 한 번 거치는 자세들(중간 키)

// 뒤로 뻗는 첫 순간: 손은 바닥에 둔 채 엉덩이를 살짝 들고 발이 바닥에서 떠서 뒤로 차 올려진다
const KICK_BACK = {
  ...PLANK,
  hipY: 0.5,
  hipZ: -0.25,
  pitch: 78,
  spine: 4,
  ballY: 0.14,
  ballZ: -0.75,
  toe: 76,
  kneeOut: 0.1,
  kneeUp: -1,
  kneeFwd: 0.5,
};

// 뒤로 뻗는 중간: 다리를 곧게 펴 몸이 머리부터 발끝까지 일직선이 된다(발은 아직 공중이다)
const PLANK_HOP = {
  ...PLANK,
  hipY: 0.52,
  hipZ: -0.2,
  pitch: 82,
  spine: 2,
  ballY: 0.22,
  ballZ: -1.0,
  toe: 70,
  kneeUp: -1,
  kneeFwd: 0.3,
};

// 발을 당기는 중간: 엉덩이를 들어 올려(접는 대신 들어 올린다) 발이 손 쪽으로 온다. 손은 바닥에 붙은 채다.
const TUCK_HOP = {
  ...PLANK,
  hipY: 0.5,
  hipZ: -0.27,
  pitch: 80,
  spine: 4,
  ballY: 0.06,
  ballZ: -0.45,
  toe: 55,
  kneeOut: 0.5,
  kneeUp: 0.2,
  kneeFwd: 1,
};

// 점프 시작: 손을 떼고 몸을 세우며 발바닥은 평평하게 바닥을 민다
const LAUNCH = {
  ...STAND,
  hipY: 0.72,
  hipZ: -0.2,
  pitch: 30,
  spine: 8,
  neck: -12,
  handX: 0.26,
  handY: 0.75,
  handZ: 0.35,
  elbowOut: 0.6,
  elbowUp: 0,
  elbowBack: 0.3,
  curl: 10,
  kneeOut: 0.3,
};

// 올라가는 중간: 팔을 휘둘러 올리고 발끝이 막 떠난다
const RISE = {
  ...APEX,
  hipY: 1.12,
  hipZ: -0.06,
  pitch: 4,
  spine: 0,
  neck: -4,
  handX: 0.17,
  handY: 2.05,
  handZ: 0.12,
  handClap: 0.6,
  elbowOut: 0.1,
  elbowUp: 0,
  elbowBack: 0.3,
  curl: 5,
  ballY: 0.12,
  toe: 45,
};

// 착지 충격을 받는 자세: 무릎을 굽히고 몸을 숙이며 팔이 내려온다
const ABSORB = {
  ...STAND,
  hipY: 0.74,
  hipZ: -0.18,
  pitch: 28,
  spine: 8,
  neck: -14,
  handX: 0.25,
  handY: 0.95,
  handZ: 0.2,
  elbowOut: 0.3,
  elbowUp: 0,
  elbowBack: 0.7,
  curl: 8,
  kneeOut: 0.3,
};

// 내려오는 중간
const FALL = {
  ...RISE,
  hipY: 1.05,
  handY: 1.7,
  handX: 0.22,
  ballY: 0.1,
  toe: 40,
};

// 단계마다 키프레임. 단계 끝 값이 다음 단계 첫 값과 같아야 포즈가 튀지 않는다.
export const BURPEE_KEYS = {
  stand: [{ p: 0, ...STAND }],
  squat: [
    { p: 0, ...STAND },
    { p: 1, ...SQUAT },
  ],
  plank: [
    { p: 0, ...SQUAT },
    {
      p: 0.1,
      ...KICK_BACK,
      ballY: 0.06,
      ballZ: -0.35,
      toe: 53,
      hipY: 0.52,
      hipZ: -0.23,
      pitch: 80,
    },
    { p: 0.2, ...KICK_BACK },
    { p: 0.4, ...PLANK_HOP },
    { p: 1, ...PLANK },
  ],
  chest: [
    { p: 0, ...PLANK },
    { p: 1, ...CHEST },
  ],
  // 가슴이 닿은 자세에서 시작한다. 덜 내려가서 뗀 경우는 시작을 chestDepth 로 이어 붙인다.
  push: [
    { p: 0, ...CHEST },
    { p: 1, ...PLANK },
  ],
  // noRep 뒤 점프 없이 일어서는 단계. squat 을 거꾸로 쓴다(p=1 은 쪼그림, p=0 은 서 있기).
  rise: [
    { p: 0, ...STAND },
    { p: 1, ...SQUAT },
  ],
  tuck: [
    { p: 0, ...PLANK },
    {
      p: 0.25,
      ...PLANK_HOP,
      hipY: 0.5,
      ballZ: -0.8,
      ballY: 0.15,
      kneeOut: 0.4,
      kneeUp: 0.3,
      kneeFwd: 1,
    },
    { p: 0.65, ...TUCK_HOP },
    { p: 1, ...SQUAT },
  ],
  jump: [
    { p: 0, ...SQUAT },
    { p: 0.3, ...LAUNCH },
    { p: 0.65, ...RISE },
    { p: 1, ...APEX },
  ],
  // 내려오는 중(landing). p=1 은 꼭대기, p=0 은 서 있기다.
  land: [
    { p: 0, ...STAND },
    { p: 0.25, ...ABSORB },
    { p: 0.6, ...FALL },
    { p: 1, ...APEX },
  ],
};

// 키프레임 사이를 부드럽게 이어서 한 시점의 값을 돌려준다(단계 하나 안에서만 쓴다).
export function sampleBurpeeKeys(keys, p) {
  const x = Math.min(1, Math.max(0, p));
  if (keys.length === 1) return { ...keys[0], p: x };
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1].p) i += 1;
  const a = keys[i];
  const b = keys[i + 1];
  const t = smooth(Math.min(1, Math.max(0, (x - a.p) / (b.p - a.p))));
  const out = { p: x };
  for (const k of Object.keys(a)) {
    if (k === 'p') continue;
    out[k] = a[k] + (b[k] - a[k]) * t;
  }
  return out;
}

// 버피 상태 하나에 맞는 포즈 값. 뼈를 모른다(시험하기 쉽게 render 와 나눴다).
// state: { phase, progress, landing, chestDepth }
export function burpeePoseAt(state, keys = BURPEE_KEYS) {
  const p = state.progress ?? 0;
  const phase = state.phase in keys ? state.phase : 'stand';
  if (phase === 'jump' && state.landing) return sampleBurpeeKeys(keys.land, p);
  if (phase !== 'push') return sampleBurpeeKeys(keys[phase], p);
  // 밀어 올림: 뗀 순간의 깊이(chestDepth)에서 시작해 끝(플랭크)으로 이어 간다
  const base = sampleBurpeeKeys(keys.push, p);
  const start = sampleBurpeeKeys(keys.chest, state.chestDepth ?? 1);
  const w = 1 - smooth(Math.min(1, Math.max(0, p)));
  const out = { p: base.p };
  for (const k of Object.keys(base)) {
    if (k === 'p') continue;
    out[k] = base[k] + (start[k] - keys.push[0][k]) * w;
  }
  return out;
}
