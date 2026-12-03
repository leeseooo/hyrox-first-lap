// 결정적 난수와 노이즈, 색 도우미. three.js 도 DOM 도 모른다(순수 함수).

// 32비트 정수 해시(같은 입력이면 늘 같은 값)
export function hash32(n) {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

// 문자열 -> 32비트 해시
export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// 0..1 난수 생성기(mulberry32)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 격자 점의 난수(0..1)
export function lattice(ix, iy, seed) {
  return hash32(ix * 374761393 + iy * 668265263 + seed * 2246822519) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

// 주기 period 로 이어 붙는 값 노이즈(0..1). 텍스처가 타일처럼 반복돼도 이음매가 안 보이게 한다.
export function tileNoise(x, y, period, seed = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const wrap = (v) => ((v % period) + period) % period;
  const a = lattice(wrap(x0), wrap(y0), seed);
  const b = lattice(wrap(x0 + 1), wrap(y0), seed);
  const c = lattice(wrap(x0), wrap(y0 + 1), seed);
  const d = lattice(wrap(x0 + 1), wrap(y0 + 1), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// 여러 겹 노이즈(0..1 근처). cells = 가장 큰 무늬가 한 변에 몇 칸인가
export function tileFbm(u, v, cells, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let c = cells;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileNoise(u * c, v * c, c, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    c *= 2;
  }
  return sum / norm;
}

// 정렬되지 않은 평면 노이즈(맵 전체 색 얼룩 같은 데 쓴다)
export function valueNoise(x, y, seed = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = lattice(x0, y0, seed);
  const b = lattice(x0 + 1, y0, seed);
  const c = lattice(x0, y0 + 1, seed);
  const d = lattice(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function pick(rnd, list) {
  return list[Math.floor(rnd() * list.length) % list.length];
}

// 색: sRGB 0xRRGGBB -> 선형 [r,g,b](정점 색에 쓴다. 텍스처는 sRGB 로 디코딩돼 선형으로 곱해진다)
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function linearRgb(hex) {
  return [
    toLin(((hex >> 16) & 255) / 255),
    toLin(((hex >> 8) & 255) / 255),
    toLin((hex & 255) / 255),
  ];
}
// 색에 밝기(곱)와 약간의 색조 흔들림을 준다
export function tint(rgb, k, shift = [0, 0, 0]) {
  return [rgb[0] * k * (1 + shift[0]), rgb[1] * k * (1 + shift[1]), rgb[2] * k * (1 + shift[2])];
}
