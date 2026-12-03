// 월드 입력: 방향키는 누르고 있는 동안 걷는 held 집합, E 는 한 번 눌림(key repeat 무시).
// 박스(gym) 안의 방향키 큐(조작 C)와는 따로 둔다. DOM 을 모른다: 바깥이 키 코드를 넣어 준다.
//
// 쓰는 순서: inp = createWorldInput() -> keydown 마다 pressKey(inp, code, repeat), keyup 마다 releaseKey,
//   창이 포커스를 잃으면 releaseAll -> 매 걸음 worldInputOf(inp, takeInteract(inp)) 를 stepWorld 에 넣는다.

export const WALK_CODES = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};
// Shift 를 누르고 있으면 뛴다(왼쪽과 오른쪽을 따로 센다: 하나를 떼도 다른 하나가 눌려 있으면 계속 뛴다)
export const RUN_CODES = { ShiftLeft: 'runL', ShiftRight: 'runR' };
export const INTERACT_CODE = 'KeyE';

export function createWorldInput() {
  return { held: new Set(), interact: false };
}

// 눌림. 방향키는 repeat 이어도 held 에 넣는다(이미 있으면 그대로). E 는 repeat 를 무시한다.
export function pressKey(inp, code, repeat = false) {
  if (WALK_CODES[code]) inp.held.add(WALK_CODES[code]);
  else if (RUN_CODES[code]) inp.held.add(RUN_CODES[code]);
  else if (code === INTERACT_CODE && !repeat) inp.interact = true;
}

export function releaseKey(inp, code) {
  if (WALK_CODES[code]) inp.held.delete(WALK_CODES[code]);
  else if (RUN_CODES[code]) inp.held.delete(RUN_CODES[code]);
}

// 포커스를 잃었거나 장면이 바뀔 때: 눌린 키를 모두 뗀다
export function releaseAll(inp) {
  inp.held.clear();
  inp.interact = false;
}

// E 한 번 눌림을 꺼내 간다(꺼내면 지워진다)
export function takeInteract(inp) {
  const v = inp.interact;
  inp.interact = false;
  return v;
}

// stepWorld 에 넣는 입력. 반대 방향을 함께 누르면 서로 지워진다(코어가 그렇게 계산한다).
export function worldInputOf(inp, interact = false) {
  return {
    up: inp.held.has('up'),
    down: inp.held.has('down'),
    left: inp.held.has('left'),
    right: inp.held.has('right'),
    run: inp.held.has('runL') || inp.held.has('runR'),
    interact,
  };
}

// 개발 훅용: { up, down, left, right, run } 불리언을 그대로 입력으로
export function dirInput(dir = {}) {
  return {
    up: !!dir.up,
    down: !!dir.down,
    left: !!dir.left,
    right: !!dir.right,
    run: !!dir.run,
    interact: false,
  };
}
