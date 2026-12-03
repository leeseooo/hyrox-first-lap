// 박스 안 NPC 를 장면에 올린다. 사람 넷과 강아지 하나를 한 번 만들어 두고, 박스에 있을 때만 보이고 움직인다.
// 움직임의 판단은 world/npc-brain.js 가 하고, 이 파일은 그 값(자리, 방향, 동작)을 그대로 몸에 옮긴다.
// 월볼(승우, 정아)은 두 손목의 가운데를 따라다니는 작은 물체다(자세에 따라 손이 어디 있든 손에 붙는다).

import * as THREE from 'three';
import { Group, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import { TAG_H } from '../data/box-npcs.js';
import { DOG, PEOPLE } from '../data/people.js';
import { buildDog } from './people/dog.js';
import { buildPerson } from './people/person.js';
import { registerBoxPoses } from './people/poses-box.js';

const BALL_R = 0.12;

function makeBall() {
  const m = new Mesh(
    new SphereGeometry(BALL_R, 14, 10),
    new MeshStandardMaterial({ color: '#c9553a', roughness: 0.7 }),
  );
  m.castShadow = true;
  m.visible = false;
  return m;
}

export function createBoxNpcs(scene) {
  registerBoxPoses();
  const items = {}; // id -> { built, group }
  const root = new Group();
  root.name = 'box-npcs';
  root.visible = false;
  scene.add(root);

  for (const spec of PEOPLE) items[spec.id] = buildPerson(THREE, spec);
  items[DOG.id] = buildDog(THREE, DOG);
  for (const b of Object.values(items)) root.add(b.group);

  const ball = { seungwoo: makeBall(), jeonga: makeBall() };
  for (const o of Object.values(ball)) root.add(o);

  const a = new Vector3();
  const b2 = new Vector3();

  // 두 손목의 가운데(월드 좌표). 몸을 먼저 놓고 자세를 푼 다음에 읽는다.
  function handsMid(p, out) {
    p.rig.wristL.getWorldPosition(a);
    p.rig.wristR.getWorldPosition(b2);
    return out.copy(a).add(b2).multiplyScalar(0.5);
  }

  const mid = new Vector3();

  // 한 프레임. active 가 false 면 모두 숨기고 아무것도 풀지 않는다.
  function update(dt, brains, active) {
    root.visible = active;
    if (!active) return;
    root.updateMatrixWorld(true);
    for (const n of brains.list) {
      const p = items[n.id];
      p.group.position.set(n.x, 0, n.z);
      p.group.rotation.y = n.yaw;
      if (p.kind === 'dog') {
        p.update(dt, {
          anim: n.anim,
          speed: n.speed,
          wag: n.wag,
          pant: n.pant,
          lookYaw: n.lookYaw,
          lookPitch: n.lookPitch,
        });
      } else {
        p.update(dt, { anim: n.anim, speed: n.speed, u: n.u, talk: n.talk });
      }
      p.group.updateMatrixWorld(true);
      const squat = n.anim === 'squat';
      const bl = ball[n.id];
      if (bl) {
        bl.visible = squat;
        if (squat) bl.position.copy(handsMid(p, mid));
      }
    }
  }

  // 이름표를 달 월드 좌표(머리 위)
  function tagPoint(brains, id, out) {
    const n = brains.byId[id];
    return out.set(n.x, TAG_H[id] ?? 1.9, n.z);
  }

  return { root, items, update, tagPoint };
}
