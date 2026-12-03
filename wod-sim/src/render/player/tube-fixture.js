// 시험용 세로 원통(반지름 r, 높이 0..height, 둘레 seg, 줄 rows). 아래 절반은 뼈 0, 위 절반은 뼈 1 에 묶는다.
export function tube({ seg = 12, rows = 10, r = 0.1, height = 1 } = {}) {
  const n = seg * (rows + 1);
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < seg; i++) {
      const v = j * seg + i;
      const a = (i / seg) * Math.PI * 2;
      position.set([Math.cos(a) * r, (j / rows) * height, Math.sin(a) * r], v * 3);
      normal.set([Math.cos(a), 0, Math.sin(a)], v * 3);
      skinIndex[v * 4] = j / rows < 0.5 ? 0 : 1;
      skinWeight[v * 4] = 1;
    }
  }
  const idx = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * seg + i;
      const b = j * seg + ((i + 1) % seg);
      const c = (j + 1) * seg + i;
      const d = (j + 1) * seg + ((i + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  }
  return { position, normal, skinIndex, skinWeight, index: new Uint32Array(idx) };
}
