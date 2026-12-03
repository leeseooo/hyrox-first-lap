// 박스 안 NPC 의 자리와 움직임 값. 순수 데이터(THREE 도 DOM 도 쓰지 않는다).
// 좌표는 box-place.js 와 같다: 단위 m, 화면 위 = -z, yaw 0 은 +z(화면 아래)를 본다.
// 값은 box-place.test.js 와 npc-brain.test.js 가 지킨다(걷는 길과 운동 자리를 막지 않는지, 길이 비어 있는지).
//
//   승우, 정아  오른쪽 벽 쪽 두 줄. 한 사람이 월볼 같은 스쿼트를 하는 동안 다른 사람은 아래 구석에서 숨을 돌리고,
//               일정 시간마다 두 줄을 따라 걸어 자리를 바꾼다.
//   상현        코치. 왼쪽 통로를 천천히 걷다가 멈춰 서서 어딘가를 보며 이야기한다.
//   채원        접수대 뒤 의자에 앉아 노트북으로 회원 관리를 한다.
//   캐슈        접수대 왼쪽 앞에 서서 채원을 올려다본다(몸과 고개가 늘 채원 쪽). 채원만 따른다.

export const NPC_R = 0.35; // 사람 NPC 의 충돌 반지름(m). 걷는 사람(0.3)과 겹치지 않게 밀어낸다
export const DOG_R = 0.25;

// 승우와 정아. work 는 스쿼트 자리, rest 는 숨 고르는 구석. 두 사람의 줄은 평행해서 서로 지나치지 않는다.
export const DUO = {
  ids: ['seungwoo', 'jeonga'],
  stations: {
    seungwoo: {
      work: { x: 3.0, z: -0.3, yaw: -1.1 },
      rest: { x: 3.0, z: -2.4, yaw: -2.4 },
    },
    jeonga: {
      work: { x: 3.9, z: -0.3, yaw: 1.1 },
      rest: { x: 3.9, z: -2.4, yaw: 2.4 },
    },
  },
  firstWorker: 'seungwoo',
  workSec: 15.6, // 한 사람이 일하는 시간(초)
  repSec: 2.6, // 한 번 반복(앉았다 던지기)에 걸리는 시간
  walkSpeed: 1.2, // 자리를 바꿀 때 걷는 속도(m/s)
};

// 상현. stops 를 차례로 돌며(끝에서 되돌아온다) 멈춰 서 look 쪽을 보고 이야기한다.
export const SANGHYUN = {
  id: 'sanghyun',
  speed: 0.9,
  stops: [
    { x: -1.9, z: 2.2, look: { x: 0, z: 0.8 }, pauseSec: 6 },
    { x: -2.0, z: -1.5, look: { x: 0.8, z: -2.5 }, pauseSec: 5 },
    { x: -1.2, z: -3.0, look: { x: 1.35, z: -3.0 }, pauseSec: 6 },
  ],
};

// 채원. seat 는 box-place.js 의 COUNTER.seat 와 같다. 접수대 위 노트북(앞 가운데)을 본다.
export const CHAEWON = {
  id: 'chaewon',
  seat: { x: 1.35, z: -3.62, yaw: 0 },
};

// 캐슈. 채원을 따른다: 채원 자리에서 spotOff 만큼 떨어진 접수대 왼쪽 앞에 서서 늘 채원 쪽을 본다(몸과 고개).
// 접수대 뒤에 앉아 있으면 높은 카메라에 가려 안 보여서 접수대 앞쪽 바닥에 선다. spot 에서 leash 이상 떨어지면 걸어서 돌아온다.
// lookPitch 는 고개를 드는 각(rad, 앉은 채원을 올려다본다), lookMax 는 몸 방향 기준 고개를 돌릴 수 있는 최대각(rad).
export const CASHEW = {
  id: 'cashew',
  owner: 'chaewon',
  spotOff: { x: -1.25, z: 0.72 },
  leash: 0.5,
  walkSpeed: 0.7,
  lookPitch: 0.5,
  lookMax: 1.1,
};

// 말 걸 수 있는 거리(m, NPC 자리에서 걷는 사람 중심까지). 닫을 때는 hysteresis 만큼 더 멀어져야 한다.
export const TALK = {
  radius: { seungwoo: 1.7, jeonga: 1.7, sanghyun: 1.8, chaewon: 2.0, cashew: 1.3 },
  hysteresis: 0.6,
  resumeSec: 1.2, // 대화가 끝난 뒤 NPC 가 하던 일로 돌아가기까지(초)
};

// 화면에 보이는 이름표 높이(m, 머리 위)
export const TAG_H = {
  seungwoo: 2.1,
  jeonga: 1.75,
  sanghyun: 1.95,
  chaewon: 1.35,
  cashew: 0.7,
};
