// 박스 대사가 운동 전인지 후인지. 순수 로직이다.
//   before  박스에 들어온 뒤 운동을 하기 전(기본)
//   after   운동 장면에서 박스로 돌아온 뒤부터 박스를 떠날 때까지
// 박스를 떠나면(동네나 집으로 가면) 다시 before 로 돌아간다. 다음에 들어오면 처음부터 새로 시작이다.

export const PHASE_BEFORE = 'before';
export const PHASE_AFTER = 'after';

export function createBoxPhase() {
  return { phase: PHASE_BEFORE };
}

// 운동 장면에서 박스로 돌아왔다
export function finishWorkout(p) {
  p.phase = PHASE_AFTER;
  return p;
}

// 박스를 떠났다
export function leaveBox(p) {
  p.phase = PHASE_BEFORE;
  return p;
}

export const phaseOf = (p) => p.phase;
