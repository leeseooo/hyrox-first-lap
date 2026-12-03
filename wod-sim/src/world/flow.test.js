import { describe, expect, it } from 'vitest';
import {
  SCENE_GYM,
  SCENE_WORLD,
  WORLD_BLOCKED_KEYS,
  canLeaveGym,
  sceneAfterEvents,
  sceneAfterLeave,
} from './flow.js';
import {
  createWorldInput,
  dirInput,
  pressKey,
  releaseAll,
  releaseKey,
  takeInteract,
  worldInputOf,
} from './input.js';
import { createWorld, stepWorld } from './world.js';
import { PLACES } from './map.js';

describe('장면 전환 상태 기계', () => {
  it('박스 문 사건이 나오면 월드에서 박스로 간다', () => {
    const r = sceneAfterEvents(SCENE_WORLD, [{ type: 'enterGym' }]);
    expect(r).toEqual({ scene: SCENE_GYM, changed: true });
  });

  it('장소를 옮기는 사건(travel)은 장면을 바꾸지 않는다', () => {
    const r = sceneAfterEvents(SCENE_WORLD, [{ type: 'travel', from: 'home', to: 'town' }]);
    expect(r.scene).toBe(SCENE_WORLD);
    expect(r.changed).toBe(false);
  });

  it('박스에 있을 때는 월드 사건이 와도 그대로다', () => {
    expect(sceneAfterEvents(SCENE_GYM, [{ type: 'enterGym' }]).changed).toBe(false);
  });

  it('진행 중(run)이 아닐 때만 나갈 수 있다', () => {
    expect(canLeaveGym('ready')).toBe(true);
    expect(canLeaveGym('done')).toBe(true);
    expect(canLeaveGym('run')).toBe(false);
  });

  it('나가기: 대기와 끝에서는 월드로, 진행 중에는 박스에 남는다', () => {
    expect(sceneAfterLeave(SCENE_GYM, 'ready')).toEqual({ scene: SCENE_WORLD, changed: true });
    expect(sceneAfterLeave(SCENE_GYM, 'done').scene).toBe(SCENE_WORLD);
    expect(sceneAfterLeave(SCENE_GYM, 'run')).toEqual({ scene: SCENE_GYM, changed: false });
  });

  it('월드에서 나가기를 눌러도 아무 일 없다', () => {
    expect(sceneAfterLeave(SCENE_WORLD, 'ready').changed).toBe(false);
  });

  it('월드에서 막는 키에는 운동 키가 다 들어 있다', () => {
    for (const k of ['Space', 'Tab', 'Digit1', 'Digit2', 'Digit3', 'KeyR', 'KeyM']) {
      expect(WORLD_BLOCKED_KEYS.has(k)).toBe(true);
    }
  });

  it('실제 월드 코어: 박스 문에서 E 를 누르면 박스 장면이 된다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    const door = PLACES.town.doors.find((d) => d.to.gym);
    w.x = door.x;
    w.z = door.z;
    const events = stepWorld(w, { interact: true }, 1 / 60);
    expect(sceneAfterEvents(SCENE_WORLD, events).scene).toBe(SCENE_GYM);
  });
});

describe('월드 입력', () => {
  it('방향키는 누르고 있는 동안만 걷고 떼면 멈춘다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ArrowRight');
    expect(worldInputOf(inp).right).toBe(true);
    releaseKey(inp, 'ArrowRight');
    expect(worldInputOf(inp).right).toBe(false);
  });

  it('방향키 key repeat 는 같은 방향을 다시 넣을 뿐이다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ArrowUp');
    pressKey(inp, 'ArrowUp', true);
    pressKey(inp, 'ArrowUp', true);
    expect(inp.held.size).toBe(1);
    releaseKey(inp, 'ArrowUp');
    expect(worldInputOf(inp).up).toBe(false);
  });

  it('E 는 한 번 눌림이다: 꺼내면 지워지고 key repeat 는 무시한다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'KeyE');
    expect(takeInteract(inp)).toBe(true);
    expect(takeInteract(inp)).toBe(false);
    pressKey(inp, 'KeyE', true);
    expect(takeInteract(inp)).toBe(false);
  });

  it('창이 포커스를 잃으면 눌린 키를 모두 뗀다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ArrowUp');
    pressKey(inp, 'ArrowLeft');
    pressKey(inp, 'KeyE');
    releaseAll(inp);
    expect(worldInputOf(inp, takeInteract(inp))).toEqual(dirInput({}));
  });

  it('운동 키와 다른 키는 입력에 아무 흔적도 남기지 않는다', () => {
    const inp = createWorldInput();
    for (const k of ['Space', 'Tab', 'Digit1', 'KeyR', 'KeyM', 'Escape']) pressKey(inp, k);
    expect(inp.held.size).toBe(0);
    expect(takeInteract(inp)).toBe(false);
  });

  it('두 방향을 함께 누르면 입력으로는 둘 다 켜진다(코어가 서로 지운다)', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ArrowLeft');
    pressKey(inp, 'ArrowRight');
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    const x0 = w.x;
    stepWorld(w, worldInputOf(inp), 1 / 60);
    expect(w.x).toBeCloseTo(x0, 6);
  });
});
