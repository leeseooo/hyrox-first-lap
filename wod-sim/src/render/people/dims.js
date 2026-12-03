// 체형 값(spec.height, spec.body, spec.posture)을 치수(m)와 관절 위치로 바꾸는 순수 계산. THREE 를 쓰지 않는다.
// 좌표: +Y 위, +Z 앞(정면), +X 는 캐릭터의 왼쪽(선수 모델과 같다). 원점은 두 발 가운데 바닥이다.
// 서 있는 기준 자세(팔은 몸에서 armOut 만큼 벌어져 내려옴)에서 관절 위치를 잡는다.

export const BASE_BODY = {
  shoulderW: 1,
  chestW: 1,
  torsoD: 1,
  waistW: 1,
  hipW: 1,
  belly: 0,
  armT: 1,
  legT: 1,
  neckT: 1,
  trap: 1,
  armLen: 1,
  legLen: 1,
  neckLen: 1,
  headS: 1,
};

export const BASE_POSTURE = {
  lean: 0,
  headPitch: 0,
  headTilt: 0,
  armOut: 6,
  legSpread: 0,
  shoulderRoll: 0,
};

const RAD = Math.PI / 180;
export const clamp01 = (t) => Math.min(1, Math.max(0, t));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth01 = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

// 키 H 에 대한 비율로 모든 치수를 낸다(성인 평균 비율에 곱셈 값을 얹는다)
export function bodyDims(spec) {
  const H = spec.height;
  const b = { ...BASE_BODY, ...spec.body };
  const posture = { ...BASE_POSTURE, ...spec.posture };

  const headH = 0.145 * H * b.headS;
  const chinY = H - headH;
  const shoulderY = chinY - 0.05 * H * b.neckLen;
  const ankleY = 0.04 * H;
  const hipY = 0.52 * H * b.legLen;
  const torsoLen = shoulderY - hipY;
  const waistY = hipY + torsoLen * 0.36;
  const chestY = hipY + torsoLen * 0.72;
  const neckY = shoulderY + 0.012 * H;
  const headY = chinY + 0.33 * headH;
  const headCenterY = H - headH / 2;

  const legLen = hipY - ankleY;
  const thigh = legLen * 0.505;
  const shin = legLen - thigh;
  const kneeY = hipY - thigh;
  const upper = 0.186 * H * b.armLen;
  const fore = 0.146 * H * b.armLen;
  const hand = 0.1 * H;

  const hipX = 0.074 * H * b.hipW * (0.9 + 0.1 * b.legT) + posture.legSpread * 0.0012 * H;
  const shoulderX = 0.1 * H * b.shoulderW + 0.012 * H;
  const armOut = posture.armOut * RAD;

  const R = {
    thigh: 0.052 * H * b.legT,
    knee: 0.031 * H * Math.pow(b.legT, 0.8),
    calf: 0.0335 * H * b.legT,
    ankle: 0.0215 * H * Math.pow(b.legT, 0.6),
    upper: 0.029 * H * b.armT,
    elbow: 0.0225 * H * Math.pow(b.armT, 0.8),
    fore: 0.0245 * H * b.armT,
    wrist: 0.015 * H * Math.pow(b.armT, 0.6),
    neck: 0.034 * H * b.neckT,
  };

  const head = {
    rx: headH * 0.36,
    ry: headH * 0.5,
    rz: headH * 0.43,
    cy: headCenterY,
    cz: 0.012 * H,
    h: headH,
  };

  const dims = {
    H,
    b,
    posture,
    headH,
    chinY,
    shoulderY,
    hipY,
    waistY,
    chestY,
    neckY,
    headY,
    ankleY,
    kneeY,
    thigh,
    shin,
    legLen,
    upper,
    fore,
    hand,
    hipX,
    shoulderX,
    armOut,
    armLen: upper + fore,
    R,
    head,
    footLen: 0.15 * H,
  };
  dims.joints = jointPositions(dims);
  return dims;
}

// 팔 방향 단위벡터(side: +1 왼쪽, -1 오른쪽)
export function armDir(d, side) {
  return [side * Math.sin(d.armOut), -Math.cos(d.armOut), 0];
}

export function jointPositions(d) {
  const H = d.H;
  const J = {
    root: [0, 0, 0],
    pelvis: [0, d.hipY, 0],
    spine: [0, d.waistY, 0],
    chest: [0, d.chestY, 0.005 * H],
    neck: [0, d.neckY, 0.008 * H],
    head: [0, d.headY, d.head.cz - 0.004 * H],
    eyes: [0, d.head.cy - d.head.ry * 0.04, d.head.cz],
    mouth: [0, d.head.cy - d.head.ry * 0.46, d.head.cz + d.head.rz * 0.86],
  };
  for (const [s, side] of [
    ['L', 1],
    ['R', -1],
  ]) {
    const dir = armDir(d, side);
    const sh = [side * d.shoulderX, d.shoulderY, 0];
    const el = [sh[0] + dir[0] * d.upper, sh[1] + dir[1] * d.upper, 0];
    const wr = [el[0] + dir[0] * d.fore, el[1] + dir[1] * d.fore, 0];
    const fi = [wr[0] + dir[0] * d.hand * 0.5, wr[1] + dir[1] * d.hand * 0.5, 0.004 * H];
    J[`clavicle${s}`] = [side * 0.03 * H, d.shoulderY + 0.006 * H, 0.004 * H];
    J[`shoulder${s}`] = sh;
    J[`elbow${s}`] = el;
    J[`wrist${s}`] = wr;
    J[`fingers${s}`] = fi;
    J[`hip${s}`] = [side * d.hipX, d.hipY, 0];
    J[`knee${s}`] = [side * d.hipX, d.kneeY, 0];
    J[`ankle${s}`] = [side * d.hipX, d.ankleY, 0];
  }
  return J;
}

export const PARENTS = {
  root: null,
  pelvis: 'root',
  spine: 'pelvis',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  eyes: 'head',
  mouth: 'head',
  clavicleL: 'chest',
  shoulderL: 'clavicleL',
  elbowL: 'shoulderL',
  wristL: 'elbowL',
  fingersL: 'wristL',
  hipL: 'pelvis',
  kneeL: 'hipL',
  ankleL: 'kneeL',
  clavicleR: 'chest',
  shoulderR: 'clavicleR',
  elbowR: 'shoulderR',
  wristR: 'elbowR',
  fingersR: 'wristR',
  hipR: 'pelvis',
  kneeR: 'hipR',
  ankleR: 'kneeR',
};

// 구간 값 보간(점 사이를 부드럽게 잇는다). keys: [[t, v], ...] t 오름차순
export function profile(keys) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const [t0, v0] = keys[i - 1];
        const [t1, v1] = keys[i];
        return lerp(v0, v1, smooth01((t - t0) / (t1 - t0)));
      }
    }
    return keys[keys.length - 1][1];
  };
}

// 몸통 단면 기준점. 엉덩이에서 어깨까지 길이의 비율 f 로 위치를 잡는다.
// rx 좌우 반폭, rz 앞뒤 반폭, cz 앞뒤 중심 이동(모두 m).
export function torsoKeys(d) {
  const { H, b } = d;
  const torsoLen = d.shoulderY - d.hipY;
  const bw = b.belly;
  const belly = (w) => w * bw;
  const waistRx = 0.086 * b.waistW;
  // 골반은 두 허벅지 윗부분을 감쌀 만큼 넓어야 한다
  const hipRx = Math.max(0.1 * b.hipW, d.hipX / H + 1.04 * (d.R.thigh / H));
  const neckH = d.R.neck / H;
  const hipRz = Math.max(0.071, 1.25 * (d.R.thigh / H));
  const rows = [
    {
      f: -0.28,
      rx: 0.96 * hipRx + belly(0.012),
      rz: 0.94 * hipRz + belly(0.016),
      cz: -0.004 + belly(0.004),
    },
    {
      f: -0.02,
      rx: hipRx + belly(0.034),
      rz: hipRz + belly(0.045),
      cz: -0.004 + belly(0.018),
    },
    {
      f: 0.17,
      rx: 0.09 * b.waistW + belly(0.04),
      rz: 0.064 * Math.sqrt(b.torsoD) + belly(0.062),
      cz: belly(0.03),
    },
    {
      f: 0.36,
      rx: waistRx + belly(0.04),
      rz: 0.06 * Math.sqrt(b.torsoD) + belly(0.062),
      cz: 0.002 + belly(0.034),
    },
    {
      f: 0.55,
      rx: 0.5 * (waistRx + 0.108 * b.chestW) + belly(0.03),
      rz: 0.066 * b.torsoD + belly(0.048),
      cz: 0.004 + belly(0.024),
    },
    {
      f: 0.74,
      rx: 0.112 * b.chestW + belly(0.012),
      rz: 0.072 * b.torsoD + belly(0.016),
      cz: 0.007 + belly(0.01),
    },
    { f: 0.92, rx: 0.112 * (0.5 * b.chestW + 0.5 * b.shoulderW), rz: 0.066 * b.torsoD, cz: 0.004 },
    { f: 1.0, rx: 0.098 * b.shoulderW, rz: 0.056 * b.torsoD, cz: 0.002 },
    { f: 1.04, rx: neckH * 1.6 + 0.026 * b.trap, rz: neckH * 1.5 + 0.004 * b.trap, cz: 0.003 },
    { f: 1.075, rx: neckH * 1.4 + 0.006 * b.trap, rz: neckH * 1.4, cz: 0.004 },
    { f: 1.1, rx: neckH * 1.25, rz: neckH * 1.25, cz: 0.005 },
  ];
  return rows.map((r) => ({
    f: r.f,
    y: d.hipY + torsoLen * r.f,
    rx: r.rx * H,
    rz: r.rz * H,
    cz: r.cz * H,
  }));
}

// 높이 y 에서 몸통 단면(보간)
export function torsoAt(keys, y) {
  const k = keys;
  if (y <= k[0].y) return { rx: k[0].rx, rz: k[0].rz, cz: k[0].cz };
  for (let i = 1; i < k.length; i++) {
    if (y <= k[i].y) {
      const t = smooth01((y - k[i - 1].y) / (k[i].y - k[i - 1].y));
      return {
        rx: lerp(k[i - 1].rx, k[i].rx, t),
        rz: lerp(k[i - 1].rz, k[i].rz, t),
        cz: lerp(k[i - 1].cz, k[i].cz, t),
      };
    }
  }
  const e = k[k.length - 1];
  return { rx: e.rx, rz: e.rz, cz: e.cz };
}

// 다리 굵기 프로필: 엉덩이 관절에서 발목까지 0~1(s). 값은 반지름(m)
export function legRadius(d) {
  return profile([
    [0, d.R.thigh * 1.06],
    [0.18, d.R.thigh],
    [0.46, d.R.thigh * 0.74],
    [0.505, d.R.knee],
    [0.62, d.R.calf],
    [0.74, d.R.calf * 0.86],
    [0.93, d.R.ankle * 1.1],
    [1, d.R.ankle],
  ]);
}

// 팔 굵기 프로필: 어깨 관절에서 손목까지 0~1(s)
export function armRadius(d) {
  const u = d.upper / (d.upper + d.fore);
  return profile([
    [0, d.R.upper * 1.12],
    [u * 0.3, d.R.upper * 1.06],
    [u * 0.8, d.R.upper * 0.88],
    [u, d.R.elbow],
    [u + (1 - u) * 0.25, d.R.fore],
    [u + (1 - u) * 0.75, d.R.fore * 0.74],
    [1, d.R.wrist],
  ]);
}

// 한 쌍의 목표 치수 요약(시험과 점검용)
export function summary(spec) {
  const d = bodyDims(spec);
  return {
    height: d.H,
    shoulderSpan: 2 * d.shoulderX,
    hipSpan: 2 * d.hipX,
    legLen: d.legLen,
    armLen: d.armLen,
    bellyDepth: torsoKeys(d)[3].rz * 2,
    chestDepth: torsoKeys(d)[5].rz * 2,
    thighR: d.R.thigh,
    upperArmR: d.R.upper,
  };
}
