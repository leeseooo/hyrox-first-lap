// 색 섞기 도구. 0xRRGGBB 숫자나 THREE.Color 를 받아 새 THREE.Color 를 돌려준다.
export function makeColors(THREE) {
  const cache = new Map();
  const col = (c) => {
    if (typeof c === 'object') return c;
    if (!cache.has(c)) cache.set(c, new THREE.Color(c));
    return cache.get(c);
  };
  const mix = (a, b, t) => new THREE.Color().copy(col(a)).lerp(col(b), Math.min(1, Math.max(0, t)));
  const shade = (a, k) => new THREE.Color().copy(col(a)).multiplyScalar(k);
  return { col, mix, shade };
}
