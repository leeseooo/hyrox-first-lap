// Distance from a point to a soup of triangles, with a coarse floor grid so a whole race of
// samples stays cheap.
const CELL = 3;
const key = (i, j) => i * 4096 + j;

function closestOnTriangle(p, a, b, c) {
  // Ericson, Real-Time Collision Detection 5.1.5. Points are [x, y, z].
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]],
    dot = (u, w) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2],
    at = (t, u, w, s = 0) => [
      a[0] + t * u[0] + s * w[0],
      a[1] + t * u[1] + s * w[1],
      a[2] + t * u[2] + s * w[2],
    ];
  const d1 = dot(ab, ap),
    d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]],
    d3 = dot(ab, bp),
    d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), ab, ab);
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]],
    d5 = dot(ab, cp),
    d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(d2 / (d2 - d6), ac, ac);
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])];
  }
  const denom = 1 / (va + vb + vc);
  return at(vb * denom, ab, ac, vc * denom);
}

export function buildIndex(solids) {
  const grid = new Map(),
    tris = [];
  for (const { name, positions } of solids)
    for (let t = 0; t < positions.length; t += 9) {
      const a = [positions[t], positions[t + 1], positions[t + 2]],
        b = [positions[t + 3], positions[t + 4], positions[t + 5]],
        c = [positions[t + 6], positions[t + 7], positions[t + 8]],
        id = tris.push({ name, a, b, c, top: Math.max(a[1], b[1], c[1]) }) - 1,
        xs = [a[0], b[0], c[0]],
        zs = [a[2], b[2], c[2]];
      for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
        for (
          let j = Math.floor(Math.min(...zs) / CELL);
          j <= Math.floor(Math.max(...zs) / CELL);
          j++
        ) {
          const k = key(i, j);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(id);
        }
    }
  return { grid, tris };
}

// The nearest solid to a point within `reach` metres: { distance, name }, or null.
export function nearest(index, p, reach) {
  let best = null;
  const seen = new Set();
  for (let i = Math.floor((p[0] - reach) / CELL); i <= Math.floor((p[0] + reach) / CELL); i++)
    for (let j = Math.floor((p[2] - reach) / CELL); j <= Math.floor((p[2] + reach) / CELL); j++)
      for (const id of index.grid.get(key(i, j)) || []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const { a, b, c, name } = index.tris[id],
          q = closestOnTriangle(p, a, b, c),
          d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        if (d < reach && (!best || d < best.distance)) best = { distance: d, name };
      }
  return best;
}
