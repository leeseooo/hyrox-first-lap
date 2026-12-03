// 가림 처리: 카메라에서 선수 쪽으로 쏜 선 위에 걸린 건물만 디더로 낮추고, 선 가까이의 나무는 인스턴스별로 흐리게 한다.
// 선수 주변만 보므로 건물 검사는 선분 위 몇십 점이면 된다.
import { fadeToward } from '../occlusion.js';

const MIN_ALPHA = 0;
const STEP = 0.9;
const MAX_ACTIVE = 8;

export class Occluder {
  constructor({ grid, plans, materials, treeSets = [] }) {
    this.grid = grid;
    this.byIdx = new Map();
    for (const p of plans) this.byIdx.set(p.idx, { bid: p.bid, H: p.H });
    this.M = materials;
    this.treeSets = treeSets;
    this.alpha = new Map(); // bid -> 현재 알파
    this.hit = new Set();
    this.last = [];
  }

  // 선분 (ax,ay,az) -> (bx,by,bz) 가 지나는 건물 번호들
  _scan(a, b, out) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    const n = Math.max(2, Math.ceil(len / STEP));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = a.y + dy * t;
      const idx = this.grid.at(a.x + dx * t, a.z + dz * t);
      if (idx < 0) continue;
      const bd = this.byIdx.get(idx);
      if (bd && y < bd.H) out.add(bd.bid);
    }
  }

  update(player, camera, dt) {
    const cp = camera.position;
    const hit = this.hit;
    hit.clear();
    const py = 1.0;
    const tops = [
      { x: player.x, y: py, z: player.z },
      { x: player.x - 1.1, y: py + 0.8, z: player.z },
      { x: player.x + 1.1, y: py + 0.8, z: player.z },
    ];
    for (const t of tops) this._scan(t, cp, hit);
    // 선수 바로 위에 지붕이 있는 건물(선수가 건물 안쪽 가장자리일 때)도 흐리게
    const own = this.grid.at(player.x, player.z);
    if (own >= 0) {
      const bd = this.byIdx.get(own);
      if (bd) hit.add(bd.bid);
    }
    // 알파 갱신
    for (const bid of hit) if (!this.alpha.has(bid)) this.alpha.set(bid, 1);
    const list = [];
    for (const [bid, a] of this.alpha) {
      const target = hit.has(bid) ? MIN_ALPHA : 1;
      let na = fadeToward(a, target, dt, 7);
      if (Math.abs(na - target) < 0.01) na = target;
      if (na >= 0.999 && !hit.has(bid)) {
        this.alpha.delete(bid);
        continue;
      }
      this.alpha.set(bid, na);
      list.push({ bid, a: na });
    }
    list.sort((p, q) => p.a - q.a);
    this.M.setFade(list.slice(0, MAX_ACTIVE));

    // 나무: 카메라와 선수 사이 선에 가까운 것
    if (this.treeSets.length) {
      const ax = player.x;
      const az = player.z;
      const sx = cp.x - ax;
      const sz = cp.z - az;
      const l2 = sx * sx + sz * sz || 1;
      const target = (it) => {
        const rx = it.x - ax;
        const rz = it.z - az;
        const t = (rx * sx + rz * sz) / l2;
        if (t < 0.02 || t > 1) return 1;
        const px = ax + sx * t - it.x;
        const pz = az + sz * t - it.z;
        const r = 1.6 * (it.sx ?? 1) + 0.6;
        const d = Math.hypot(px, pz);
        // 선 높이가 나무 덩어리 높이(대략 3~6m)에 닿을 때만
        const yLine = 1 + (cp.y - 1) * t;
        if (d < r && yLine > 1.8 && yLine < (it.h ?? 6.5) * 1.05) return 0.18;
        return 1;
      };
      for (const s of this.treeSets) s.fadeStep(target, dt);
    }
    this.last = list;
  }
}
