// 박스(크로스핏 체육관) 안을 걷는 장소 데이터. 값만 있다(코드와 DOM 이 없다). map.js 가 PLACES.box 로 등록한다.
// 좌표 약속은 map.js 머리말과 같다: 단위 m, 화면 위 = -z, 오른쪽 = +x, yaw 0 은 +z(화면 아래)를 본다.
//
// 방 모양은 public/models/box.glb 를 따른다: 바닥 -4.5 ~ 4.5 m, 뒷벽(z=-4)과 왼쪽 벽(x=-4)이 있고
// 오른쪽(+x)과 앞쪽(+z)은 열려 있다. 운동 자리(리프팅 플랫폼, 바벨)는 방 한가운데 원점이다.
//
//        -z (뒷벽: 화이트보드, 타이머)
//   x=-4                                         x=+4.5
//   +--[화이트보드]------[접수대]--[덤벨 선반]---+ z=-4
//   | 로잉   코치    .   캐슈 : 채원        .     |
//   | 머신   걷는 길 .  [  플랫폼  ] 길2  승우 정아 |
//   |        .       .  [ 바벨  ]  .   (작업, 쉼) |
//   | 원판   .       .         .          .      |
//   |                                     [나가는 문] |
//   +--------------------------------------------+ z=+4.5
//        +z (앞쪽, 열림: 카메라가 있는 쪽)
//
// 걷는 길(lanes): 들어오는 자리에서 운동 자리까지(길1), 운동 자리 오른쪽에서 접수대 앞까지(길2).
// NPC 가 서는 자리는 이 길과 운동 자리 근처를 비워 둔다(box-place.test.js 가 지킨다).

const PI = Math.PI;

export const BOX_BOUNDS = { minX: -4, maxX: 4.5, minZ: -4, maxZ: 4.5 };

// 운동 자리(플랫폼 윗면 사각형 반 변). NPC 는 이 사각형에서 PLATFORM_CLEAR 이상 떨어진다.
export const PLATFORM = { x: 0, z: 0, half: 1.2 };
export const PLATFORM_CLEAR = 0.6;

// 걷는 길의 가운뎃선(선분 목록)과 반폭. NPC 가 서는 자리는 반폭 + NPC 반지름 안에 들지 않는다.
export const LANE_HALF = 0.55;
export const LANES = [
  { id: 'entry-to-platform', a: { x: 3.4, z: 3.2 }, b: { x: 0.2, z: 2.7 } },
  { id: 'platform-to-counter', a: { x: 1.9, z: 2.6 }, b: { x: 1.9, z: -1.7 } },
];

// 접수대 구역: 채원이 앉는 자리 주변. 캐슈가 움직이는 좁은 틈도 여기다.
export const COUNTER = {
  x: 1.35,
  z: -3.025,
  w: 1.9,
  d: 0.55,
  h: 0.76,
  seat: { x: 1.35, z: -3.62 }, // 채원의 골반 자리(의자 가운데)
  strip: { minX: 0.45, maxX: 2.25, minZ: -3.95, maxZ: -3.35 }, // 접수대 뒤 틈(채원 자리 둘레)
};

export const box = {
  id: 'box',
  label: '크로스핏 박스',
  bounds: BOX_BOUNDS,
  defaultSpawn: 'entry',
  spawns: {
    entry: { x: 3.4, z: 3.2, yaw: -3 * (PI / 4) }, // 동네에서 들어온 자리: 안쪽을 본다
    platform: { x: 0, z: 2.7, yaw: PI }, // 운동 장면에서 나온 자리: 플랫폼 앞에서 플랫폼을 본다
  },
  ground: { color: '#1a1a1d' },
  colliders: [
    // 바벨(바 길이 2.2 m)과 플랫폼 가운데. 플랫폼 가장자리는 밟고 다닌다.
    { id: 'barbell', x: 0, z: 0, w: 2.1, d: 0.5, h: 0.45, color: '#2b2b30', label: '바벨' },
    // 로잉 머신: 뒤쪽 왼쪽 벽 옆(레일이 +z 로 2.44 m 뻗는다)
    {
      id: 'rower',
      x: -3.2,
      z: -2.18,
      w: 0.7,
      d: 2.5,
      h: 0.8,
      color: '#3a3d45',
      label: '로잉 머신',
    },
    // 벽 장비: box.glb 의 덤벨 선반과 원판 선반
    { id: 'dumbbell-rack', x: 3.35, z: -3.62, w: 1.9, d: 0.5, h: 0.96, color: '#2b2b30' },
    { id: 'plate-rack', x: -3.8, z: 2.5, w: 0.4, d: 1.4, h: 1.8, color: '#2b2b30' },
    // 소품(box-gear.glb): 왼쪽 벽 스쿼트 랙, 앞쪽 플라이오 박스와 타이어, 오른쪽 벤치
    { id: 'squat-rig', x: -3.2, z: 0.45, w: 1.4, d: 1.8, h: 2.5, color: '#2b2b30' },
    { id: 'plyo-a', x: -1.7, z: 3.85, w: 0.7, d: 0.7, h: 0.6, color: '#d9b98a' },
    { id: 'plyo-b', x: -0.95, z: 3.9, w: 0.6, d: 0.6, h: 0.5, color: '#d9b98a' },
    { id: 'tires', x: -3.2, z: 3.9, w: 1.1, d: 1.1, h: 0.4, color: '#18181a' },
    { id: 'bench', x: 4.05, z: 1.15, w: 0.45, d: 1.5, h: 0.45, color: '#2b2b30' },
    // 접수대, 의자, 옆 칸막이(접수대 뒤 틈으로 걸어 들어가지 못하게 한다)
    {
      id: 'counter',
      x: COUNTER.x,
      z: COUNTER.z,
      w: COUNTER.w,
      d: COUNTER.d,
      h: COUNTER.h,
      color: '#d8d2c4',
      label: '접수대',
    },
    { id: 'chair', x: COUNTER.seat.x, z: COUNTER.seat.z, w: 0.5, d: 0.5, h: 0.9, color: '#2b2b30' },
    { id: 'desk-wing', x: 0.3, z: -3.65, w: 0.2, d: 0.7, h: 1.0, color: '#d8d2c4' },
  ],
  props: [],
  doors: [
    {
      id: 'box-platform',
      x: 0,
      z: 1.6,
      r: 0.85,
      prompt: 'E 운동하기',
      to: { gym: true },
    },
    {
      id: 'box-exit',
      x: 4.0,
      z: 4.0,
      r: 0.7,
      prompt: 'E 밖으로 나가기',
      to: { place: 'town', spawn: 'gym-door' },
    },
  ],
};
