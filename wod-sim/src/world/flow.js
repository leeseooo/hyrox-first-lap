// 장면 흐름: 월드(집, 동네)와 박스(기존 운동 장면) 사이를 오가는 규칙. 순수 함수만 있다.
// DOM, 시계, Math.random 을 모른다. 바깥 틀(main.js)이 이 결과대로 화면을 바꾼다.
//
// 장면: 'world' 는 집과 동네를 걷는 장면, 'gym' 은 박스 안 운동 장면(지금까지의 게임 그대로).
// 월드 코어의 사건(stepWorld 가 돌려준다)이 장면을 바꾼다: enterGym -> gym.
// 박스에서 나가는 것은 사건이 아니라 사용자의 선택(단추, Esc)이다.

export const SCENE_WORLD = 'world';
export const SCENE_GYM = 'gym';

// 박스에서 나갈 수 있는 때: WOD 가 진행 중(run)이 아닐 때(시작 대기, 끝, 연습 포함)
export function canLeaveGym(phase) {
  return phase === 'ready' || phase === 'done';
}

// 월드 사건 목록을 보고 다음 장면을 정한다. 장면이 바뀌면 changed 가 true 다.
export function sceneAfterEvents(scene, events) {
  let next = scene;
  if (scene === SCENE_WORLD && events.some((e) => e.type === 'enterGym')) next = SCENE_GYM;
  return { scene: next, changed: next !== scene };
}

// 박스에서 나가기 요청: 나갈 수 있으면 월드로 돌아간다
export function sceneAfterLeave(scene, phase) {
  if (scene !== SCENE_GYM || !canLeaveGym(phase)) return { scene, changed: false };
  return { scene: SCENE_WORLD, changed: true };
}

// 월드 장면에서 운동 입력으로 새면 안 되는 키(방향키, E 말고도 모두 막는다)
export const WORLD_BLOCKED_KEYS = new Set([
  'Space',
  'Tab',
  'Digit1',
  'Digit2',
  'Digit3',
  'KeyR',
  'KeyM',
]);
