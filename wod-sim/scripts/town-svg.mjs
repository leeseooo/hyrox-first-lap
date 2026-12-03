// TownData -> SVG (확인용 지도). 도로 회색, 건물 갈색, 경로 빨강, 집 파랑, 박스 초록.
const COLORS = {
  residential: '#ece8dc',
  industrial: '#d8d4e0',
  commercial: '#eadcdc',
  retail: '#f1dcc8',
  railway: '#cfcfcf',
  park: '#cfe8c0',
  wood: '#b9d9a8',
  parking: '#e4e4e4',
  school: '#f3efc9',
  construction: '#e3d2b8',
  water: '#b8d4ee',
};
const KIND_FILL = {
  apartment: '#a9825f',
  villa: '#c49a72',
  house: '#d1ab82',
  shop: '#d9a441',
  office: '#8c8c9e',
  public: '#9ab0a0',
  church: '#b88aa8',
  station: '#7e8fb0',
  other: '#b49a86',
};

export function renderTownSvg(town, opt = {}) {
  const scale = opt.scale ?? 2;
  const b = town.bounds;
  const W = (b.maxX - b.minX) * scale;
  const H = (b.maxZ - b.minZ) * scale;
  const X = (x) => ((x - b.minX) * scale).toFixed(1);
  const Z = (z) => ((z - b.minZ) * scale).toFixed(1);
  const poly = (pts) => pts.map((p) => `${X(p[0])},${Z(p[1])}`).join(' ');
  const out = [];
  // crop: { x, z, r } 이면 그 점 둘레 r m 만 잘라 보여 준다(확대 확인용)
  const c = opt.crop;
  const view = c
    ? `${((c.x - c.r - b.minX) * scale).toFixed(0)} ${((c.z - c.r - b.minZ) * scale).toFixed(0)} ${(2 * c.r * scale).toFixed(0)} ${(2 * c.r * scale).toFixed(0)}`
    : `0 0 ${W.toFixed(0)} ${H.toFixed(0)}`;
  const size = c ? 1600 : null;
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size ?? W.toFixed(0)}" height="${size ?? H.toFixed(0)}" viewBox="${view}" font-family="Apple SD Gothic Neo, sans-serif">`,
  );
  out.push(`<rect x="-99999" y="-99999" width="199999" height="199999" fill="#f6f4ee"/>`);
  for (const a of town.areas) {
    out.push(`<polygon points="${poly(a.pts)}" fill="${COLORS[a.kind] || '#ddd'}" opacity="0.8"/>`);
  }
  const order = {
    trunk: 5,
    primary: 5,
    secondary: 4,
    tertiary: 3,
    residential: 2,
    service: 1,
    footway: 0,
    steps: 0,
    pedestrian: 0,
  };
  const roads = [...town.roads].sort((p, q) => (order[p.cls] ?? 0) - (order[q.cls] ?? 0));
  for (const r of roads) {
    const w = Math.max(r.width * scale, 1);
    const col =
      r.cls === 'footway' || r.cls === 'steps'
        ? '#d8b4b4'
        : r.cls === 'service'
          ? '#b9b9b9'
          : '#8f8f8f';
    out.push(
      `<polyline points="${poly(r.pts)}" fill="none" stroke="${col}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }
  for (const bd of town.buildings) {
    const fill = bd.source === 'infill' ? '#cdb8a2' : KIND_FILL[bd.kind] || '#b49a86';
    out.push(
      `<polygon points="${poly(bd.pts)}" fill="${fill}" stroke="#6d5848" stroke-width="0.6"/>`,
    );
  }
  for (const t of town.trees)
    out.push(
      `<circle cx="${X(t[0])}" cy="${Z(t[1])}" r="${(2 * scale).toFixed(1)}" fill="#4f9a4a" opacity="0.7"/>`,
    );
  for (const l of town.lamps)
    out.push(`<circle cx="${X(l[0])}" cy="${Z(l[1])}" r="1.2" fill="#e6c200"/>`);
  for (const c of town.crossings) {
    const dx = Math.sin(c.yaw);
    const dz = Math.cos(c.yaw);
    const h = (c.w / 2) * scale;
    out.push(
      `<line x1="${X(c.x) - dx * h}" y1="${Z(c.z) - dz * h}" x2="${+X(c.x) + dx * h}" y2="${+Z(c.z) + dz * h}" stroke="${c.signal ? '#e04040' : '#ffffff'}" stroke-width="4" stroke-dasharray="3 2"/>`,
    );
  }
  for (const s of town.busStops)
    out.push(`<rect x="${+X(s.x) - 3}" y="${+Z(s.z) - 3}" width="6" height="6" fill="#2b6cb0"/>`);
  for (const p of town.pois)
    out.push(`<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="2.5" fill="#d95d9b"/>`);
  for (const s of town.streetSigns) {
    out.push(
      `<circle cx="${X(s.x)}" cy="${Z(s.z)}" r="3" fill="${s.kind === 'road' ? '#1a5fb4' : '#26a269'}"/>`,
    );
  }
  // 도로 이름: 길이가 긴 길의 가운데 근처에 한 번
  const done = new Set();
  for (const r of town.roads) {
    if (!r.name || r.cls === 'footway') continue;
    let len = 0;
    for (let i = 0; i + 1 < r.pts.length; i++)
      len += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
    if (len < 40 || done.has(r.name + Math.round(len / 100))) continue;
    done.add(r.name + Math.round(len / 100));
    const m = r.pts[Math.floor(r.pts.length / 2)];
    const a = r.pts[Math.max(0, Math.floor(r.pts.length / 2) - 1)];
    let ang = (Math.atan2(m[1] - a[1], m[0] - a[0]) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    out.push(
      `<text x="${X(m[0])}" y="${Z(m[1])}" font-size="11" fill="#222" stroke="#fff" stroke-width="2.5" paint-order="stroke" text-anchor="middle" transform="rotate(${ang.toFixed(0)} ${X(m[0])} ${Z(m[1])})">${r.name}</text>`,
    );
  }
  const rp = town.route.pts;
  if (rp.length) {
    out.push(
      `<polyline points="${poly(rp)}" fill="none" stroke="#e11" stroke-width="3" stroke-linejoin="round" opacity="0.9"/>`,
    );
  }
  for (const st of town.route.steps) {
    out.push(
      `<circle cx="${X(st.x)}" cy="${Z(st.z)}" r="3.5" fill="#fff" stroke="#e11" stroke-width="1.5"/>`,
    );
  }
  out.push(
    `<circle cx="${X(town.home.x)}" cy="${Z(town.home.z)}" r="7" fill="#1e66f5" stroke="#fff" stroke-width="2"/>`,
  );
  out.push(
    `<circle cx="${X(town.gym.x)}" cy="${Z(town.gym.z)}" r="7" fill="#1fa34a" stroke="#fff" stroke-width="2"/>`,
  );
  out.push('</svg>');
  return out.join('\n');
}
