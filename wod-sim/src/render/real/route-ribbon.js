// 길 안내선 띠 메시의 순수 계산(three 를 모른다). pts([x,z] 목록, 집에서 박스 쪽 순서)를 따라
// 일정 간격으로 찍은 점마다 양 옆 꼭짓점 둘을 만든다. uv.x 는 가로 0..1, uv.y 는 시작점부터 쌓인 길이(m)라서
// pts 순서대로(집에서 박스 쪽으로) 늘어난다.
export function buildRibbon(pts, heightAt = () => 0, { step = 1.2, width = 1.0 } = {}) {
  const samples = [];
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      samples.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s: acc + l * t });
    }
    acc += l;
  }
  const last = pts[pts.length - 1];
  samples.push({ x: last[0], z: last[1], s: acc });
  const pos = [];
  const uv = [];
  const idx = [];
  const hw = width / 2;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(samples.length - 1, i + 1)];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const p = samples[i];
    const lx = -dz * hw;
    const lz = dx * hw;
    // 가로로 높이가 다를 수 있어(연석) 양 끝에서 따로 잰다
    const yl =
      Math.max(heightAt(p.x + lx, p.z + lz), heightAt(p.x - lx, p.z - lz), heightAt(p.x, p.z)) +
      0.05;
    pos.push(p.x - lx, yl, p.z - lz, p.x + lx, yl, p.z + lz);
    uv.push(0, p.s, 1, p.s);
    if (i + 1 < samples.length) {
      const o = i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  return { pos, uv, idx, length: acc };
}
