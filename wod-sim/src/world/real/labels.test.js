import { describe, expect, it } from 'vitest';
import {
  BUS_STOP_TEXT,
  PLATE_ALLEY,
  PLATE_ROAD,
  isGenericRoadLabel,
  plateTextOf,
  roadKindLabel,
  safePlateText,
} from './labels.js';

describe('길 종류 글', () => {
  it('등급으로 큰길, 샛길, 골목, 보행로, 계단을 가른다', () => {
    expect(['trunk', 'primary', 'secondary'].map(roadKindLabel)).toEqual(['큰길', '큰길', '큰길']);
    expect(roadKindLabel('tertiary')).toBe('샛길');
    expect(['residential', 'service'].map(roadKindLabel)).toEqual(['골목', '골목']);
    expect(['footway', 'pedestrian'].map(roadKindLabel)).toEqual(['보행로', '보행로']);
    expect(roadKindLabel('steps')).toBe('계단');
  });

  it('낯선 등급이나 등급 없음은 골목', () => {
    expect(roadKindLabel('whatever')).toBe('골목');
    expect(roadKindLabel(undefined)).toBe('골목');
  });

  it('일반어만 일반어로 인정한다', () => {
    expect(isGenericRoadLabel('큰길')).toBe(true);
    expect(isGenericRoadLabel('가짜대로')).toBe(false);
    expect(isGenericRoadLabel(null)).toBe(false);
  });
});

describe('판 글자', () => {
  it('도로명판 종류별 글자', () => {
    expect(plateTextOf('road')).toBe(PLATE_ROAD);
    expect(plateTextOf('alley')).toBe(PLATE_ALLEY);
  });

  it('옛 데이터의 실제 이름이 들어와도 일반 글자로 바꾼다', () => {
    expect(safePlateText('가짜대로')).toBe('ROAD');
    expect(safePlateText('가짜대로3번길')).toBe('ALLEY');
    expect(safePlateText('ALLEY')).toBe('ALLEY');
    expect(safePlateText(undefined)).toBe('ROAD');
  });

  it('정류장 글자는 정해져 있다', () => {
    expect(BUS_STOP_TEXT).toBe('정류장');
  });
});
