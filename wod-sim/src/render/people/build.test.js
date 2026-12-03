import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_NPCS, DOG, PEOPLE } from '../../data/people.js';
import { PARENTS } from './dims.js';
import { buildDog, DOG_BONES, DOG_TRI_BUDGET } from './dog.js';
import { BONE_NAMES, TRI_BUDGET, buildPerson } from './person.js';

function bounds(b) {
  const box = new THREE.Box3().setFromBufferAttribute(b.mesh.geometry.attributes.position);
  return box;
}

describe('사람 빌더', () => {
  for (const spec of PEOPLE) {
    describe(spec.id, () => {
      const p = buildPerson(THREE, spec);

      it('스킨 메시 하나(드로우콜 하나)에 삼각형 예산 안이다', () => {
        let meshes = 0;
        p.group.traverse((o) => {
          if (o.isMesh) meshes++;
        });
        expect(meshes).toBe(1);
        expect(p.mesh.isSkinnedMesh).toBe(true);
        expect(p.triangles).toBeLessThanOrEqual(TRI_BUDGET);
        expect(p.triangles).toBeGreaterThan(800);
      });

      it('이름 붙은 뼈가 모두 있고 부모가 이어진다', () => {
        expect(BONE_NAMES.length).toBe(Object.keys(PARENTS).length);
        for (const name of BONE_NAMES) {
          expect(p.rig[name], name).toBeDefined();
          const parent = PARENTS[name];
          if (parent) expect(p.rig[name].parent).toBe(p.rig[parent]);
        }
        expect(p.rig.skeleton.bones.length).toBe(BONE_NAMES.length);
      });

      it('몸 높이가 설정한 키와 비슷하다', () => {
        const box = bounds(p);
        expect(box.min.y).toBeGreaterThan(-0.02);
        expect(box.max.y).toBeGreaterThan(spec.height * 0.96);
        expect(box.max.y).toBeLessThan(spec.height * 1.08);
      });

      it('정점이 모두 유한하고 가중치 합이 1이다', () => {
        const g = p.mesh.geometry;
        const pos = g.attributes.position.array;
        for (let i = 0; i < pos.length; i++)
          if (!Number.isFinite(pos[i])) throw new Error(`정점 ${i} 이상`);
        const w = g.attributes.skinWeight.array;
        for (let i = 0; i < w.length; i += 4) {
          expect(w[i] + w[i + 1] + w[i + 2] + w[i + 3]).toBeCloseTo(1, 4);
        }
      });
    });
  }

  it('네 명의 몸 크기와 모양이 서로 다르다', () => {
    const built = PEOPLE.map((s) => buildPerson(THREE, s));
    const sizes = built.map((b) => {
      const box = bounds(b);
      return { h: box.max.y, w: box.max.x - box.min.x, tris: b.triangles };
    });
    expect(new Set(sizes.map((s) => Math.round(s.h * 20))).size).toBeGreaterThanOrEqual(3);
    expect(Math.min(...sizes.map((s) => s.h))).toBe(sizes[1].h);
    const jeonga = sizes[1];
    const seungwoo = sizes[0];
    expect(seungwoo.w).toBeGreaterThan(jeonga.w * 1.3);
  });

  it('update 가 동작에 따라 뼈를 움직인다', () => {
    const p = buildPerson(THREE, PEOPLE[0]);
    p.update(1 / 30, { anim: 'idle' });
    const idleKnee = p.rig.kneeL.rotation.x;
    for (let i = 0; i < 20; i++) p.update(1 / 30, { anim: 'walk', speed: 1.3 });
    const xs = [];
    for (let i = 0; i < 30; i++) {
      p.update(1 / 30, { anim: 'walk', speed: 1.3 });
      xs.push(p.rig.hipL.rotation.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.4);
    expect(Math.abs(p.rig.kneeL.rotation.x - idleKnee)).toBeGreaterThan(0.01);
    for (const x of xs) expect(Number.isFinite(x)).toBe(true);
  });

  it('말하면 입이 열리고 손을 흔들면 팔이 올라간다', () => {
    const p = buildPerson(THREE, PEOPLE[3]);
    let open = 0;
    for (let i = 0; i < 40; i++) {
      p.update(1 / 30, { anim: 'idle', talk: 1 });
      open = Math.max(open, p.rig.mouth.scale.y);
    }
    expect(open).toBeGreaterThan(0.3);
    const rest = p.rig.shoulderR.rotation.z;
    let up = 0;
    for (let i = 0; i < 20; i++) {
      p.update(1 / 30, { anim: 'idle', wave: 1 });
      up = Math.max(up, Math.abs(p.rig.shoulderR.rotation.z - rest));
    }
    expect(up).toBeGreaterThan(1);
  });
});

describe('강아지 빌더', () => {
  const dog = buildDog(THREE, DOG);

  it('스킨 메시 하나에 삼각형 4000 이하다', () => {
    let meshes = 0;
    dog.group.traverse((o) => {
      if (o.isMesh) meshes++;
    });
    expect(meshes).toBe(1);
    expect(dog.triangles).toBeLessThanOrEqual(DOG_TRI_BUDGET);
    expect(dog.triangles).toBeGreaterThan(1500);
  });

  it('뼈가 모두 있다', () => {
    for (const n of DOG_BONES) expect(dog.rig[n], n).toBeDefined();
    expect(dog.rig.skeleton.bones.length).toBe(DOG_BONES.length);
  });

  it('크기가 어깨 높이 설정과 맞는다', () => {
    const box = bounds(dog);
    expect(box.min.y).toBeGreaterThan(-0.02);
    expect(box.max.y).toBeGreaterThan(DOG.size * 1.3);
    expect(box.max.y).toBeLessThan(DOG.size * 1.9);
  });

  it('걷고 앉고 꼬리를 흔든다', () => {
    const d = buildDog(THREE, DOG);
    const xs = [];
    for (let i = 0; i < 40; i++) {
      d.update(1 / 30, { anim: 'walk', speed: 0.8 });
      xs.push(d.rig.legFL.rotation.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.5);
    const tail = [];
    for (let i = 0; i < 30; i++) {
      d.update(1 / 30, { anim: 'idle', wag: 1 });
      tail.push(d.rig.tail0.rotation.z);
    }
    expect(Math.max(...tail) - Math.min(...tail)).toBeGreaterThan(0.5);
    for (let i = 0; i < 40; i++) d.update(1 / 30, { anim: 'sit' });
    expect(d.rig.body.rotation.x).toBeLessThan(-0.4);
    expect(d.rig.root.position.y).toBeLessThan(-0.03);
  });

  it('모든 NPC 가 kind 에 맞는 빌더로 만들어진다', () => {
    for (const spec of ALL_NPCS) {
      const b = spec.kind === 'dog' ? buildDog(THREE, spec) : buildPerson(THREE, spec);
      expect(b.group.name).toBe(spec.id);
    }
  });
});
