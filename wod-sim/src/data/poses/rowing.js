// 로잉 포즈 표. 입력은 코어(core/rowing.js)의 legs, body, arms(각 0..1)다.
// 길이는 m, 각도는 도. 머신 좌표(rowing.glb 의 Rower 안, 선수가 +Z 를 본다)로 적는다.
// 값의 근거는 docs/assets/rowing.md 의 캐치, 피니시 치수다. 화면을 보며 조정한다.
// 각도와 접촉은 pose-rowing.test.js 가 지킨다.

export const ROWING = {
  // 좌석 윗면 높이와 좌석 위치 s(Seat 원점의 z)
  seatTop: 0.38,
  seatCatch: 1.24,
  // 코어의 seatTravel(0.75)은 레일(0.50)보다 길다. 레일이 실물 한계라 legs 비율로 0.50 만 쓴다
  seatTravel: 0.5,
  // 손잡이 위치. 캐치는 플라이휠에 가장 가깝고 피니시는 가슴 아래다
  handleCatch: { y: 0.5, z: 1.85 },
  handleFinish: { y: 0.71, z: 0.91 },
  // 손잡이가 당겨 나오는 거리를 다리, 몸통, 팔이 나눠 갖는다(합 0.94 = 캐치에서 피니시까지)
  handleTravel: { legs: 0.5, body: 0.33, arms: 0.11 },
  // 발목 목표(발판 노드 원점에서 뒤로 0.15, 판 위로 발목 높이만큼 뜬 곳)
  ankle: { x: 0.14, y: 0.267, z: 1.59 },
  plateTilt: 35,
  // 선수 뼈대 길이(athlete.md): 엉덩이 관절에서 어깨까지 위로 0.485, 어깨 간격 한쪽 0.212, 팔 어깨에서 손목 0.56
  shoulderUp: 0.485,
  shoulderX: 0.212,
  armLength: 0.56,
};

// 팔 치수(m). 위팔과 아래팔은 athlete.glb 에서 잰 길이, fist 는 손목에서 주먹 가운데까지,
// palm 은 주먹 가운데가 손목보다 아래로 떨어진 높이, gripX 는 손잡이 가운데에서 한 손까지 거리
export const ARM = { upper: 0.284, lower: 0.276, fist: 0.075, palm: 0.035, gripX: 0.2 };

// 손잡이 메시의 실제 폭은 0.343 m(rowing.glb, 반폭 0.171)라 손 간격 0.4 m 를 쥐기에는 좁다.
// 주먹이 손잡이 끝 밖으로 나가 허공을 쥐므로 손잡이 노드를 좌우로만 늘린다(주먹 반폭 약 0.045 가 들어가게)
export const HANDLE_HALF_WIDTH = 0.171;
export const FIST_HALF_WIDTH = 0.045;
export const HANDLE_SCALE_X = (ARM.gripX + FIST_HALF_WIDTH) / HANDLE_HALF_WIDTH;

// 엉덩이 관절에서 어깨 관절까지 몸통 숙임(도)별 오프셋(m). 실제 리그에서 probe 로 잰 값이다
// (척추 마디마다 숙임을 나눠 받아 단순한 사인 계산과 다르다). [숙임, 위, 앞]
const SHOULDER_KEYS = [
  [-20, 0.449, -0.142],
  [-7.3, 0.475, -0.072],
  [5.8, 0.489, 0.005],
  [15.3, 0.489, 0.063],
  [28, 0.478, 0.14],
];

// 엉덩이 관절이 좌석 위에 놓이는 높이와 앞뒤(좌석 원점 기준)
// leanDrop: 몸통이 앞으로 숙으면 골반이 굴러 엉덩이 바닥이 올라가서, 숙인 각도(도)당 이만큼 낮춘다
export const HIP = { above: 0.085, forward: 0.025, leanDrop: 0.001 };

const smooth = (t) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const mix = (a, b, t) => a + (b - a) * t;
// 손잡이 높이가 몸통과 팔에서 오르는 몫(합은 캐치에서 피니시까지의 높이 차)
const BODY_RISE = 0.06;
const ARMS_RISE = ROWING.handleFinish.y - ROWING.handleCatch.y - BODY_RISE;

// 키(x 오름차순)를 부드럽게 이어서 한 값을 돌려준다.
export function sampleCurve(keys, x) {
  const v = Math.min(keys[keys.length - 1][0], Math.max(keys[0][0], x));
  let i = 0;
  while (i < keys.length - 2 && v > keys[i + 1][0]) i += 1;
  const [x0, y0] = keys[i];
  const [x1, y1] = keys[i + 1];
  return mix(y0, y1, smooth((v - x0) / (x1 - x0)));
}

// 몸통 숙임(도, 양수는 앞으로): body 에 따라 캐치에서 피니시로 젖힌다
export const LEAN_KEYS = [
  [0, 24],
  [0.5, 4],
  [1, -20],
];
// 무릎이 벌어지는 정도(극 방향의 x): 캐치에서는 팔이 무릎 바깥으로 지나가도록 오히려 모은다
export const KNEE_OUT_KEYS = [
  [0, -0.15],
  [1, 0.05],
];
// 팔꿈치가 접힐 쪽(극 방향) 세 성분, arms 에 따라. 캐치는 위와 바깥(무릎 위로 지나감), 피니시는 뒤와 아래
export const ELBOW_OUT_KEYS = [
  [0, 0.1],
  [1, 0],
];
export const ELBOW_UP_KEYS = [
  [0, -0.4],
  [1, -0.6],
];
export const ELBOW_BACK_KEYS = [
  [0, -0.4],
  [1, -1],
];

// 숙임에서 어깨 오프셋({up, fwd})을 구한다(위 표를 선형으로 잇는다)
export function shoulderOffset(lean) {
  const k = SHOULDER_KEYS;
  const v = Math.min(k[k.length - 1][0], Math.max(k[0][0], lean));
  let i = 0;
  while (i < k.length - 2 && v > k[i + 1][0]) i += 1;
  const t = (v - k[i][0]) / (k[i + 1][0] - k[i][0]);
  return { up: mix(k[i][1], k[i + 1][1], t), fwd: mix(k[i][2], k[i + 1][2], t) };
}

// 회복 때 손잡이가 드라이브 길보다 위로 뜨는 최대 높이(m). 스트로크 가운데에서 가장 높다
export const RECOVERY_LIFT = 0.04;

// 팔이 곧게 펴지는 정도: arms 가 0 이면 1(곧게), ARM_STRAIGHT_END 를 넘으면 0
export const ARM_STRAIGHT_END = 0.35;
export const armStraightness = (arms) => 1 - smooth(arms / ARM_STRAIGHT_END);

// 손목까지 거리(chord)를 팔이 곧게 펴져야 할 때는 팔 길이 끝까지 늘린다.
// 목표가 조금 모자라도 팔꿈치가 굽은 채 드라이브하는 일이 없게 한다(손잡이는 손이 쥔 곳을 따라온다).
export function stretchChord(chord, arms) {
  const reach = (ARM.upper + ARM.lower) * 0.999;
  const w = armStraightness(arms);
  return chord < reach ? chord + (reach - chord) * w : chord;
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a) => Math.sqrt(dot3(a, a));

// 어깨 S 에서 손목 W 로 뻗을 때 팔꿈치 위치와 굽힘 각도(도, 0 이면 곧음). render/ik.js 의 solveTwoBone 과 같은 식이다.
// pole 은 팔꿈치가 향할 방향이다.
export function solveElbow(S, W, pole) {
  const l1 = ARM.upper;
  const l2 = ARM.lower;
  const toW = sub3(W, S);
  const reach = Math.min(Math.max(len3(toW), Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
  const dir = mul3(toW, 1 / len3(toW));
  let side = sub3(pole, mul3(dir, dot3(pole, dir)));
  side = mul3(side, 1 / len3(side));
  const cosA = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const E = add3(add3(S, mul3(dir, l1 * cosA)), mul3(side, l1 * sinA));
  // 팔꿈치 안쪽 각도 = 위팔과 아래팔 사이. 굽힘은 180 에서 뺀 값
  const cosE = (l1 * l1 + l2 * l2 - reach * reach) / (2 * l1 * l2);
  const flexion = 180 - (Math.acos(Math.min(1, Math.max(-1, cosE))) * 180) / Math.PI;
  return { E, flexion };
}

// 한 시점의 목표 값. 몸이 이것을 따라간다.
// phase 가 'recovery' 이고 pos 가 있으면 손잡이를 무릎 위로 살짝 들어 올린다(드라이브보다 높은 길).
export function rowingTargets({ legs = 0, body = 0, arms = 0, phase = 'drive', pos = null }) {
  const seatS = ROWING.seatCatch - ROWING.seatTravel * legs;
  const lean = sampleCurve(LEAN_KEYS, body);
  const hipY = ROWING.seatTop + HIP.above - HIP.leanDrop * Math.max(0, lean);
  const hipZ = seatS + HIP.forward;
  const T = ROWING.handleTravel;
  const handleZ = ROWING.handleCatch.z - (T.legs * legs + T.body * body + T.arms * arms);
  const lift =
    phase === 'recovery' && pos !== null
      ? RECOVERY_LIFT * Math.sin(Math.PI * Math.min(1, Math.max(0, pos)))
      : 0;
  const handleY = ROWING.handleCatch.y + BODY_RISE * body + ARMS_RISE * arms + lift;
  return {
    arms,
    seatS,
    hip: { y: hipY, z: hipZ },
    lean,
    kneeOut: sampleCurve(KNEE_OUT_KEYS, legs),
    elbowPole: {
      out: sampleCurve(ELBOW_OUT_KEYS, arms),
      up: sampleCurve(ELBOW_UP_KEYS, arms),
      back: sampleCurve(ELBOW_BACK_KEYS, arms),
    },
    handle: { y: handleY, z: handleZ },
  };
}

// 한 시점의 한쪽 팔(sx 1 왼쪽, -1 오른쪽)을 순방향으로 계산한다. 어깨는 SHOULDER_KEYS 로 어림하고
// 손목은 손잡이에서 주먹 길이만큼 되돌아온 곳이다. 렌더가 하는 일(손목 늘리기와 IK)과 같은 순서다.
export function armPlan(t, sx = 1) {
  const off = shoulderOffset(t.lean);
  const S = [sx * ROWING.shoulderX, t.hip.y + off.up, t.hip.z + off.fwd];
  const G = [sx * ARM.gripX, t.handle.y, t.handle.z];
  const pole = [sx * t.elbowPole.out, t.elbowPole.up, t.elbowPole.back];
  // 주먹이 아래팔 방향으로 나가 있어서, 아래팔 방향(팔꿈치에서 손목)을 구해 가며 세 번 푼다
  let a = sub3(G, S);
  a = mul3(a, 1 / len3(a));
  let W = G;
  let E = S;
  let flexion = 0;
  for (let i = 0; i < 3; i += 1) {
    W = [G[0] - a[0] * ARM.fist, G[1] - a[1] * ARM.fist + ARM.palm, G[2] - a[2] * ARM.fist];
    const toW = sub3(W, S);
    W = add3(S, mul3(toW, stretchChord(len3(toW), t.arms) / len3(toW)));
    ({ E, flexion } = solveElbow(S, W, pole));
    a = sub3(W, E);
    a = mul3(a, 1 / len3(a));
  }
  return { S, W, E, flexion };
}
