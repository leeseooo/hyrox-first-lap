import { describe, expect, it } from 'vitest';
import { Object3D, Vector3 } from 'three';
import { solveTwoBone } from './ik.js';

// 위로 뻗은 두 마디 뼈대: a(0,0,0) - b(0,1,0) - c(0,2,0)
function chain() {
  const a = new Object3D();
  const b = new Object3D();
  const c = new Object3D();
  b.position.set(0, 1, 0);
  c.position.set(0, 1, 0);
  a.add(b);
  b.add(c);
  a.updateMatrixWorld(true);
  return { a, b, c };
}

function pos(o) {
  return new Vector3().setFromMatrixPosition(o.matrixWorld);
}

describe('solveTwoBone', () => {
  it('닿는 곳은 1mm 안으로 맞춘다', () => {
    const { a, b, c } = chain();
    const target = new Vector3(0.8, 0.9, 0.5);
    const err = solveTwoBone(a, b, c, target, new Vector3(0, 0, 1));
    expect(err).toBeLessThan(0.001);
    expect(pos(c).distanceTo(target)).toBeLessThan(0.001);
  });

  it('마디 길이는 그대로다', () => {
    const { a, b, c } = chain();
    solveTwoBone(a, b, c, new Vector3(0.5, 0.5, 0.5), new Vector3(1, 0, 0));
    expect(pos(a).distanceTo(pos(b))).toBeCloseTo(1, 4);
    expect(pos(b).distanceTo(pos(c))).toBeCloseTo(1, 4);
  });

  it('극 방향 쪽으로 중간 마디가 꺾인다', () => {
    const { a, b, c } = chain();
    solveTwoBone(a, b, c, new Vector3(0, 1.2, 0), new Vector3(0, 0, 1));
    expect(pos(b).z).toBeGreaterThan(0.3);
    const second = chain();
    solveTwoBone(second.a, second.b, second.c, new Vector3(0, 1.2, 0), new Vector3(0, 0, -1));
    expect(pos(second.b).z).toBeLessThan(-0.3);
  });

  it('너무 멀면 최대한 뻗고 오차를 돌려준다', () => {
    const { a, b, c } = chain();
    const target = new Vector3(0, 5, 0);
    const err = solveTwoBone(a, b, c, target, new Vector3(0, 0, 1));
    expect(err).toBeGreaterThan(2.9);
    expect(pos(c).y).toBeGreaterThan(1.99);
  });

  it('부모가 돌아 있어도 월드 기준으로 맞춘다', () => {
    const root = new Object3D();
    root.rotation.x = -Math.PI / 2;
    root.position.set(0.3, 0.2, 0.1);
    const a = new Object3D();
    const b = new Object3D();
    const c = new Object3D();
    b.position.set(0, 1, 0);
    c.position.set(0, 1, 0);
    root.add(a);
    a.add(b);
    b.add(c);
    root.updateMatrixWorld(true);
    const target = new Vector3(0.9, 0.4, 0.8);
    const err = solveTwoBone(a, b, c, target, new Vector3(0, 1, 0));
    expect(err).toBeLessThan(0.001);
  });
});
