import { describe, expect, it } from 'vitest';
import {
  PHASE_AFTER,
  PHASE_BEFORE,
  createBoxPhase,
  finishWorkout,
  leaveBox,
  phaseOf,
} from './box-phase.js';

describe('box-phase: 운동 전과 후', () => {
  it('처음은 운동 전이다', () => {
    expect(phaseOf(createBoxPhase())).toBe(PHASE_BEFORE);
  });

  it('운동을 마치고 돌아오면 운동 후가 되고 여러 번 불러도 그대로다', () => {
    const p = createBoxPhase();
    finishWorkout(p);
    finishWorkout(p);
    expect(phaseOf(p)).toBe(PHASE_AFTER);
  });

  it('박스를 떠나면 다시 운동 전이다', () => {
    const p = createBoxPhase();
    finishWorkout(p);
    leaveBox(p);
    expect(phaseOf(p)).toBe(PHASE_BEFORE);
    leaveBox(p);
    expect(phaseOf(p)).toBe(PHASE_BEFORE);
  });

  it('상태 객체를 그대로 고친다(새 객체를 만들지 않는다)', () => {
    const p = createBoxPhase();
    expect(finishWorkout(p)).toBe(p);
    expect(leaveBox(p)).toBe(p);
  });
});
