import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PLATES, barById, plateById } from '../data/plates.js';
import { addPlate, createBarbell, usedSleeveMm } from '../core/plates.js';
import {
  COLLAR_WIDTH_MM,
  GLB_BAR_END_MM,
  GLB_SLEEVE_START_MM,
  collarGeometryData,
  collarLayout,
  createBarbellPlates,
  plateDims,
  plateGeometryData,
  plateLayout,
} from './barbell-plates.js';

const stateOf = (plates, barId) => createBarbell({ plates, barId });

describe('plateLayout', () => {
  it('원판이 없으면 비어 있다', () => {
    expect(plateLayout(createBarbell())).toEqual([]);
    expect(plateLayout(null)).toEqual([]);
  });

  it('안쪽부터 두께를 차례로 쌓고 양쪽이 대칭이다', () => {
    const out = plateLayout(stateOf(['p45', 'p10']), { startMm: 690 });
    expect(out).toHaveLength(4);
    const right = out.filter((p) => p.side === 1);
    expect(right[0]).toMatchObject({ id: 'p45', index: 0, centerMm: 690 + 15 });
    expect(right[1]).toMatchObject({ id: 'p10', index: 1, centerMm: 690 + 30 + 7 });
    for (const r of right) {
      const l = out.find((p) => p.side === -1 && p.index === r.index);
      expect(l.centerMm).toBe(-r.centerMm);
    }
  });

  it('기본 시작점은 봉 길이 절반에서 슬리브 길이를 뺀 값이다', () => {
    const bar = barById('bar45');
    const out = plateLayout(stateOf(['p45']));
    expect(out[1].centerMm).toBe(bar.lengthMm / 2 - bar.sleeveMm + 15);
  });

  it('바깥 끝 면은 usedSleeveMm 과 같은 값이다', () => {
    const state = stateOf(['p45', 'p35', 'p25', 'p10', 'p5', 'p2_5']);
    const out = plateLayout(state, { startMm: 685 });
    const last = out.filter((p) => p.side === 1).at(-1);
    expect(last.centerMm + last.thicknessMm / 2).toBeCloseTo(685 + usedSleeveMm(state.plates));
  });

  it('슬리브가 꽉 차도 봉 끝(1100)을 넘지 않는다', () => {
    let state = createBarbell();
    for (;;) {
      const r = addPlate(state, 'p2_5');
      if (!r.ok) break;
      state = r.state;
    }
    const out = plateLayout(state, { startMm: GLB_SLEEVE_START_MM });
    const last = out.filter((p) => p.side === 1).at(-1);
    expect(last.centerMm + last.thicknessMm / 2).toBeLessThanOrEqual(GLB_BAR_END_MM);
  });
});

describe('collarLayout', () => {
  it('원판이 없으면 칼라도 없다', () => {
    expect(collarLayout(createBarbell())).toEqual([]);
  });

  it('바깥 원판 바로 바깥에 붙는다', () => {
    const [l, r] = collarLayout(stateOf(['p45']), { startMm: 690, endMm: 1100 });
    expect(r.centerMm).toBe(690 + 30 + COLLAR_WIDTH_MM / 2);
    expect(l.centerMm).toBe(-r.centerMm);
  });

  it('꽉 찬 슬리브에서는 봉 끝 안쪽으로 당겨진다', () => {
    let state = createBarbell();
    for (;;) {
      const r = addPlate(state, 'p5');
      if (!r.ok) break;
      state = r.state;
    }
    const [, r] = collarLayout(state, { startMm: 685, endMm: 1100 });
    expect(r.centerMm + COLLAR_WIDTH_MM / 2).toBeLessThanOrEqual(1100);
  });
});

describe('지오메트리 재료', () => {
  for (const plate of PLATES) {
    it(`${plate.id}: 크기 안에 들어가고 법선이 길이 1 이다`, () => {
      const d = plateDims(plate);
      const g = plateGeometryData(plate);
      expect(g.position.length / 3).toBe(g.normal.length / 3);
      expect(g.uv.length / 2).toBe(g.position.length / 3);
      let maxR = 0;
      let maxX = 0;
      for (let i = 0; i < g.position.length; i += 3) {
        maxX = Math.max(maxX, Math.abs(g.position[i]));
        maxR = Math.max(maxR, Math.hypot(g.position[i + 1], g.position[i + 2]));
        expect(Number.isFinite(g.position[i + 1])).toBe(true);
        expect(Math.hypot(g.normal[i], g.normal[i + 1], g.normal[i + 2])).toBeCloseTo(1, 4);
      }
      expect(maxR).toBeCloseTo(d.R, 5);
      expect(maxX).toBeCloseTo(plate.thicknessMm / 2000, 5);
      expect(Math.max(...g.index)).toBeLessThan(g.position.length / 3);
    });

    it(`${plate.id}: 삼각형이 바깥을 향한다`, () => {
      const g = plateGeometryData(plate);
      let bad = 0;
      let total = 0;
      const P = (i) => [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]];
      for (let t = 0; t < g.index.length; t += 3) {
        const [a, b, c] = [P(g.index[t]), P(g.index[t + 1]), P(g.index[t + 2])];
        const e1 = b.map((v, i) => v - a[i]);
        const e2 = c.map((v, i) => v - a[i]);
        const n = [
          e1[1] * e2[2] - e1[2] * e2[1],
          e1[2] * e2[0] - e1[0] * e2[2],
          e1[0] * e2[1] - e1[1] * e2[0],
        ];
        const vn = [0, 1, 2].map((k) => g.normal[g.index[t] * 3 + k]);
        const dot = n[0] * vn[0] + n[1] * vn[1] + n[2] * vn[2];
        total += 1;
        if (dot < 0) bad += 1;
      }
      expect(bad).toBe(0);
      expect(total).toBeGreaterThan(100);
    });
  }

  it('칼라는 정점 색을 가진다', () => {
    const g = collarGeometryData();
    expect(g.color.length).toBe(g.position.length);
  });
});

describe('createBarbellPlates', () => {
  const makeBar = () => {
    const scene = new THREE.Group();
    scene.name = 'Barbell';
    for (const n of ['Plate_L0', 'Plate_L1', 'Plate_R0', 'Plate_R1']) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
      m.name = n;
      scene.add(m);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    bar.name = 'Bar';
    scene.add(bar);
    return scene;
  };

  it('GLB 에 구워진 원판을 숨기고 dispose 가 되돌린다', () => {
    const scene = makeBar();
    const bp = createBarbellPlates(THREE, scene);
    expect(scene.getObjectByName('Plate_L0').visible).toBe(false);
    expect(scene.getObjectByName('Bar').visible).toBe(true);
    expect(bp.group.parent).toBe(scene);
    bp.dispose();
    expect(scene.getObjectByName('Plate_L0').visible).toBe(true);
    expect(bp.group.parent).toBe(null);
  });

  it('상태가 같으면 아무것도 다시 만들지 않는다', () => {
    const bp = createBarbellPlates(THREE, makeBar());
    const s = stateOf(['p45', 'p25']);
    expect(bp.setState(s)).toBe(true);
    const first = [...bp.group.children];
    expect(bp.setState(stateOf(['p45', 'p25']))).toBe(false);
    expect(bp.group.children).toEqual(first);
    expect(bp.setState(stateOf(['p45']))).toBe(true);
    expect(bp.group.children).not.toEqual(first);
    bp.dispose();
  });

  it('원판 한 장당 메시 하나, 칼라는 쪽마다 하나다', () => {
    const bp = createBarbellPlates(THREE, makeBar());
    bp.setState(stateOf(['p45', 'p35', 'p10']));
    expect(bp.stats().drawCalls).toBe(3 * 2 + 2);
    bp.setState(createBarbell());
    expect(bp.stats().drawCalls).toBe(0);
    bp.dispose();
  });

  it('같은 종류 원판은 지오메트리를 나눠 쓴다', () => {
    const bp = createBarbellPlates(THREE, makeBar());
    bp.setState(stateOf(['p45', 'p45', 'p10']));
    const plates = bp.group.children.filter((m) => m.name.startsWith('BP_p45'));
    expect(plates).toHaveLength(4);
    expect(new Set(plates.map((m) => m.geometry)).size).toBe(1);
    expect(new Set(plates.map((m) => m.material)).size).toBe(1);
    bp.dispose();
  });

  it('위치는 plateLayout 값을 m 로 쓴다', () => {
    const bp = createBarbellPlates(THREE, makeBar());
    bp.setState(stateOf(['p35']));
    const m = bp.group.getObjectByName('BP_p35_R0');
    const want = plateLayout(stateOf(['p35']), { startMm: GLB_SLEEVE_START_MM }).find(
      (p) => p.side === 1,
    );
    expect(m.position.x).toBeCloseTo(want.centerMm / 1000);
    expect(plateById('p35').thicknessMm).toBe(26);
    bp.dispose();
  });
});
