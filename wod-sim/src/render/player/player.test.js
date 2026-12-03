import { describe, expect, it } from 'vitest';
import { REST_BONES } from '../rig-fixture.js';
import { createRig } from '../pose.js';
import { TRI_BUDGET, applyLook, createPlayer, disposePlayer } from './index.js';
import { REST_TABLE } from './rest.js';

describe('선수 모델', () => {
  it('뼈 이름, 부모, 휴식 방향이 athlete 뼈대 표와 같다(손가락 끝 잎 뼈는 뺀다)', () => {
    const player = createPlayer();
    const table = new Map(REST_BONES.map((r) => [r[0], r]));
    for (const [name, bone] of Object.entries(player.bones)) {
      if (name.startsWith('middle_') || name.startsWith('thumb_')) continue;
      const row = table.get(name);
      expect(row, name).toBeTruthy();
      expect(bone.parent?.name ?? null, name).toBe(row[1] ?? 'player-body');
      expect(bone.position.toArray(), name).toEqual(row[2].map((v) => expect.closeTo(v, 5)));
      expect(bone.quaternion.toArray(), name).toEqual(row[3].map((v) => expect.closeTo(v, 5)));
    }
    expect(Object.keys(player.bones)).toEqual(REST_TABLE.map((r) => r[0]));
  });

  it('createRig 가 그대로 돌아간다', () => {
    const player = createPlayer();
    const rig = createRig(player.scene);
    expect(rig).toBeTruthy();
  });

  it('삼각형이 예산 안이다(남녀 모두)', () => {
    for (const sex of ['male', 'female']) {
      const p = createPlayer({ sex });
      expect(p.triangles).toBeGreaterThan(500);
      expect(p.triangles).toBeLessThanOrEqual(TRI_BUDGET);
    }
  });

  it('값 없이 만든 것과 기본 look 으로 만든 것이 같다', () => {
    const a = createPlayer();
    const b = createPlayer(a.look);
    expect(b.vertices).toBe(a.vertices);
    expect(b.mesh.geometry.getAttribute('color').array).toEqual(
      a.mesh.geometry.getAttribute('color').array,
    );
  });

  it('색만 바꾸면 메시를 다시 만들지 않고 정점 색만 바뀐다', () => {
    const p = createPlayer();
    const geo = p.mesh.geometry;
    const before = Array.from(geo.getAttribute('color').array);
    const res = applyLook(p, { ...p.look, top: { color: 0xcc2222, accent: 0xcc2222 } });
    expect(res).toEqual({ rigChanged: false, regenerated: false });
    expect(p.mesh.geometry).toBe(geo);
    expect(Array.from(geo.getAttribute('color').array)).not.toEqual(before);
  });

  it('머리 모양을 바꾸면 메시만 다시 만든다', () => {
    const p = createPlayer();
    const geo = p.mesh.geometry;
    const res = applyLook(p, { ...p.look, hair: { style: 'bob', color: p.look.hair.color } });
    expect(res).toEqual({ rigChanged: false, regenerated: true });
    expect(p.mesh.geometry).not.toBe(geo);
    expect(p.look.hair.style).toBe('bob');
  });

  it('성별을 바꾸면 뼈대가 바뀌었다고 알린다', () => {
    const p = createPlayer();
    const h0 = p.bones.thigh_l.position.length();
    const res = applyLook(p, { ...p.look, sex: 'female' });
    expect(res.rigChanged).toBe(true);
    expect(p.bones.thigh_l.position.length()).not.toBeCloseTo(h0, 5);
    expect(createRig(p.scene)).toBeTruthy();
  });

  it('disposePlayer 가 장면에서 뗀다', () => {
    const p = createPlayer();
    disposePlayer(p);
    expect(p.scene.parent).toBeNull();
  });
});
