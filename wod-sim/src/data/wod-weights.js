// 와드 바벨 운동의 무게 목표 표. 값만 있고 계산은 core/wod-weights.js 가 한다.
// 단위는 lb. 총 무게(봉 포함)다. 5 lb 의 배수로 둔다(원판은 한쪽 2.5 lb 단위라 양쪽 합이 5 lb 단위).
//
// 값은 일반적으로 쓰는 기준으로 시작한 것이다. 바꾸고 싶으면 이 표만 고친다.
// 이 무게는 겉모습 기능이다: 난이도(loadRel)에 이어지지 않는다.

export const WOD_WEIGHTS = Object.freeze({
  deadlift: Object.freeze({
    label: '데드리프트',
    rx: Object.freeze({ male: 225, female: 155 }), // Rx'd: 정해진 기준 그대로
    scaled: Object.freeze({ male: 155, female: 105 }), // Scaled: 가볍게 줄인 기준
  }),
});

// 추천이 쓰는 값(TUNE: 감 보며 고친다)
export const RECOMMEND_TUNE = Object.freeze({
  stepLb: 10, // 지난 기록이 있으면 성공은 이만큼 올리고 실패는 이만큼 내린다
  tiredDropFrac: 0.5, // 지쳐 있으면(준비도 0) Rx'd 와 Scaled 사이 간격의 이 비율만큼 내린다
  floorFrac: 0.6, // 추천이 내려갈 수 있는 바닥은 Scaled 의 이 비율
  doneRounds: 2, // 한 와드에서 이만큼 라운드를 채워야 '해냈다'로 기록한다
  historyCap: 20, // 기록은 이만큼만 남긴다
});
