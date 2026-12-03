import { describe, expect, it } from 'vitest';
import {
  createWorldInput,
  dirInput,
  pressKey,
  releaseAll,
  releaseKey,
  worldInputOf,
} from './input.js';

describe('월드 입력: 뛰기(Shift)', () => {
  it('Shift 를 누르고 있는 동안 run 이 true 다', () => {
    const inp = createWorldInput();
    expect(worldInputOf(inp).run).toBe(false);
    pressKey(inp, 'ShiftLeft');
    expect(worldInputOf(inp).run).toBe(true);
    releaseKey(inp, 'ShiftLeft');
    expect(worldInputOf(inp).run).toBe(false);
  });

  it('왼쪽, 오른쪽 Shift 를 따로 센다(하나를 떼도 다른 하나가 눌려 있으면 계속 뛴다)', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ShiftLeft');
    pressKey(inp, 'ShiftRight');
    releaseKey(inp, 'ShiftLeft');
    expect(worldInputOf(inp).run).toBe(true);
    releaseKey(inp, 'ShiftRight');
    expect(worldInputOf(inp).run).toBe(false);
  });

  it('창이 포커스를 잃어 모두 떼면 뛰기도 풀린다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ArrowUp');
    pressKey(inp, 'ShiftRight');
    releaseAll(inp);
    const i = worldInputOf(inp);
    expect(i.up).toBe(false);
    expect(i.run).toBe(false);
  });

  it('repeat 로 다시 들어와도 한 번 떼면 풀린다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ShiftLeft', false);
    pressKey(inp, 'ShiftLeft', true);
    releaseKey(inp, 'ShiftLeft');
    expect(worldInputOf(inp).run).toBe(false);
  });

  it('Shift 는 방향이나 E 눌림으로 새지 않는다', () => {
    const inp = createWorldInput();
    pressKey(inp, 'ShiftLeft');
    const i = worldInputOf(inp, false);
    expect([i.up, i.down, i.left, i.right, i.interact]).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('개발 훅 입력(dirInput)도 run 을 받는다', () => {
    expect(dirInput({ right: true, run: true }).run).toBe(true);
    expect(dirInput({ right: true }).run).toBe(false);
  });
});
