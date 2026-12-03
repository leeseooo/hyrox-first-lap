// 조작 후보 C(단계별 방향키 커맨드)의 운동별 단계 표. 값은 모두 플레이테스트용 가설(TUNE)이다.
// cap 은 그 단계가 끝날 때 코어 progress 가 멈추는 체크포인트다(데드리프트: 바 높이로 정했다).
//   p 0.45 = 바 0.51 m(무릎 높이), p 0.82 = 바 0.74 m(허벅지 가운데, 고관절이 거의 펴진 자리), p 1 = 락아웃.
// centerSec 은 기준 순간(준비 시작, 또는 직전 체크포인트 도착)에서 완벽한 타이밍까지의 시간이다.

export const COMMANDS = {
  deadlift: [
    { id: 'knee', key: 'ArrowUp', label: '↑', cue: '바닥에서 무릎까지', cap: 0.45, centerSec: 0.9 },
    { id: 'hip', key: 'ArrowRight', label: '→', cue: '엉덩이 펴기', cap: 0.82, centerSec: 0.7 },
    { id: 'lockout', key: 'ArrowUp', label: '↑', cue: '락아웃', cap: 1, centerSec: 0.6 },
  ],
};

export const CMD_TUNE = {
  perfectMs: 90, // TUNE: 중심 대비 오차 이내면 PERFECT
  goodMs: 220, // TUNE: 이내면 GOOD, 그 밖의 유효 구간은 BAD
  leadMs: 400, // TUNE: 중심보다 이만큼 앞서 키 표시가 뜨고 입력을 받는다
  timeoutMs: 500, // TUNE: 중심이 지난 뒤 이만큼 안에 못 누르면 MISS
  // 판정이 다음 구간의 속도에 곱해진다. 기록은 유효 rep 로 정해지고 판정은 속도와 힘으로만 반영된다
  speedMul: { perfect: 1.15, good: 1, bad: 0.7 },
  earlyLockSec: 0.4, // TUNE: 표시가 뜨기 전에 누르면(연타) 입력이 이만큼 잠긴다
  wrongLockSec: 0.3, // TUNE: 틀린 키를 누르면 잠기는 시간
  lockAddSec: 0.1, // TUNE: 잠긴 동안 또 누르면 더해지는 시간
  lockMaxSec: 0.8, // TUNE: 잠김 상한(조작 불능에 빠지지 않게)
};

// 기술 점수 = 100 × (PERFECT + 0.7 GOOD + 0.2 BAD) / 전체 판정 수(MISS 포함)
export const FORM_WEIGHT = { perfect: 1, good: 0.7, bad: 0.2, miss: 0 };
