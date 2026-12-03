// 캐릭터 외모 선택지: 피부색, 머리 색, 머리 모양과 성별의 화면 이름.
// 값 범위(허용 머리 모양, 성별)는 render/player/look.js 가 정본이고 여기서는 가져다 쓴다.
// 색은 0xRRGGBB. 기본 외모(DEFAULT_LOOK)의 색이 목록에 들어 있어야 한다(테스트가 지킨다).

import { DEFAULT_LOOK, HAIR_STYLES, SEXES } from '../render/player/look.js';

export { DEFAULT_LOOK, HAIR_STYLES, SEXES };

export const SKIN_TONES = Object.freeze([
  { color: 0xf3d2b5, label: '밝은 살색' },
  { color: 0xe8b894, label: '살구색' },
  { color: 0xd9a67c, label: '보통 살색' },
  { color: 0xb97d54, label: '구릿빛' },
  { color: 0x8d5a3b, label: '짙은 갈색' },
  { color: 0x5e3a26, label: '아주 짙은 갈색' },
]);

export const HAIR_COLORS = Object.freeze([
  { color: 0x15100d, label: '검정' },
  { color: 0x2a1d15, label: '짙은 갈색' },
  { color: 0x4a2c1a, label: '갈색' },
  { color: 0x7a4a26, label: '밝은 갈색' },
  { color: 0xb98a4a, label: '금갈색' },
  { color: 0xd8c08a, label: '금발' },
  { color: 0xa8321f, label: '붉은색' },
  { color: 0x8c8f94, label: '회색' },
]);

export const HAIR_STYLE_LABELS = Object.freeze({
  buzz: '스포츠머리',
  short: '짧은 머리',
  slick: '올백',
  curly: '곱슬',
  bob: '단발',
  ponytail: '포니테일',
});

export const SEX_LABELS = Object.freeze({ male: '남', female: '여' });
