import { describe, expect, it } from 'vitest';
import { makeFixtureTown } from '../world/real/fixture.js';
import { createGuideIndex, guideAt } from '../world/real/guide.js';
import {
  ARRIVED_TEXT,
  GOAL_HIDE_M,
  OFF_ROUTE_M,
  OFF_ROUTE_TEXT,
  TOAST_FORGET_MS,
  TOAST_MS,
  TOAST_STABLE_MS,
  edgePoint,
  formatDist,
  guideLine,
  navModel,
  screenAngle,
  toastInit,
  toastStep,
  waypointInset,
  waypointModel,
} from './guide-model.js';

const idx = createGuideIndex(makeFixtureTown());
const at = (x, z) => guideAt(idx, x, z);

describe('거리 글', () => {
  it('가까우면 잘게, 멀면 뭉뚱그린다', () => {
    expect(formatDist(0)).toBe('0m');
    expect(formatDist(7.4)).toBe('7m');
    expect(formatDist(47)).toBe('45m');
    expect(formatDist(320)).toBe('320m');
    expect(formatDist(324)).toBe('320m');
    expect(formatDist(1240)).toBe('1.2km');
    expect(formatDist(-5)).toBe('0m');
  });
});

describe('안내 한 줄', () => {
  it('경로 위에서는 다음 안내와 거리, 남은 거리를 보여 준다', () => {
    const l = guideLine(at(0, -3));
    expect(l.kind).toBe('route');
    expect(l.text).toBe('30m 앞에서 큰길로 나가 서쪽으로');
    expect(l.sub).toBe('남은 거리 140m');
  });

  it('안내 지점이 10 m 안이면 곧 한다', () => {
    expect(guideLine(at(0, -28)).text).toBe('곧 큰길로 나가 서쪽으로');
  });

  it('경로에서 20 m 넘게 벗어나면 돌아가라고 한다', () => {
    const near = guideLine(at(-30, -33 + OFF_ROUTE_M - 1));
    expect(near.kind).toBe('route');
    const far = guideLine(at(-30, -33 + OFF_ROUTE_M + 5));
    expect(far.kind).toBe('off');
    expect(far.text).toBe(OFF_ROUTE_TEXT);
    expect(far.text).toBe('길에서 벗어났어요, 경로로 돌아가기');
    expect(far.sub).toContain('북쪽');
  });

  it('박스 문 가까이에서 안내가 끝나면 도착', () => {
    const l = guideLine(at(-109, -33));
    expect(l.kind).toBe('arrived');
    expect(l.text).toBe(ARRIVED_TEXT);
  });
});

describe('방향 화살표', () => {
  it('멀면 보이고 라벨에 거리가 있다', () => {
    const m = waypointModel(at(0, 0));
    expect(m.visible).toBe(true);
    expect(m.label).toBe('크로스핏 박스 110m');
    expect(m.aria).toContain('서쪽');
  });

  it('25 m 안이면 숨긴다', () => {
    expect(waypointModel(at(-110 + GOAL_HIDE_M - 1, -33)).visible).toBe(false);
    expect(waypointModel(at(-110 + GOAL_HIDE_M + 2, -33)).visible).toBe(true);
  });

  it('화면 방향: 서쪽은 왼쪽, 북쪽은 위, 남쪽은 아래, 앞뒤 거리는 화면에서 줄어 보인다', () => {
    expect(screenAngle(-10, 0)).toBeCloseTo(-Math.PI / 2, 9);
    expect(screenAngle(0, -10)).toBeCloseTo(0, 9);
    expect(Math.abs(screenAngle(0, 10))).toBeCloseTo(Math.PI, 9);
    // 북서 45도 월드 방향은 화면에서는 더 왼쪽으로 기운다
    expect(Math.abs(screenAngle(-10, -10))).toBeGreaterThan(Math.PI / 4);
  });

  it('도로명이 섞여 들어와도 토스트 글은 일반어만 나간다', () => {
    const g = at(-30, -33);
    expect(navModel({ ...g, road: '가짜대로' }).street).toBeNull();
    expect(navModel({ ...g, road: '골목' }).street).toBe('골목');
  });

  it('navModel 이 한 번에 묶어 준다', () => {
    const n = navModel(at(-30, -33));
    expect(n.street).toBe('큰길');
    expect(n.mapLabel).toContain('크로스핏 박스');
    expect(n.line.kind).toBe('route');
    expect(n.waypoint.visible).toBe(true);
  });

  it('문구에 가운뎃점과 줄표가 없다', () => {
    const texts = [OFF_ROUTE_TEXT, ARRIVED_TEXT];
    for (const g of [at(0, 0), at(-30, -3), at(-30, 20), at(-110, -33)]) {
      const n = navModel(g);
      texts.push(n.line.text, n.line.sub, n.waypoint.label, n.waypoint.aria, n.mapLabel);
    }
    for (const t of texts) expect(t).not.toMatch(/[·—]/);
  });
});

describe('화면 가장자리 자리', () => {
  const inset = { l: 80, r: 80, t: 60, b: 60 };

  it('정북은 위쪽 가운데, 정동은 오른쪽 가운데', () => {
    const n = edgePoint(0, 800, 600, inset);
    expect(n.x).toBeCloseTo(400, 6);
    expect(n.y).toBeCloseTo(60, 6);
    const e = edgePoint(Math.PI / 2, 800, 600, inset);
    expect(e.x).toBeCloseTo(720, 6);
    expect(e.y).toBeCloseTo(300, 6);
  });

  it('어느 방향이든 안쪽 여백 사각형 위에 있다', () => {
    for (let a = -Math.PI; a < Math.PI; a += 0.1) {
      const p = edgePoint(a, 800, 600, inset);
      expect(p.x).toBeGreaterThanOrEqual(80 - 1e-6);
      expect(p.x).toBeLessThanOrEqual(720 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(60 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(540 + 1e-6);
    }
  });

  it('지도 사각형을 비켜 간다', () => {
    const avoid = { x: 0, y: 0, w: 200, h: 200 };
    const p = edgePoint(-Math.PI * 0.75, 800, 600, { l: 10, r: 10, t: 10, b: 10 }, avoid);
    const inside = p.x > 0 && p.x < 200 && p.y > 0 && p.y < 200;
    expect(inside).toBe(false);
  });

  it('작은 가로 화면은 여백을 줄여 쓴다', () => {
    expect(waypointInset(667, 375).t).toBeLessThan(waypointInset(390, 800).t);
    expect(waypointInset(1280, 800).t).toBeGreaterThan(0);
  });
});

describe('도로 이름 토스트', () => {
  it('새 길에 잠깐 머문 뒤에 이름을 띄우고 일정 시간 뒤 숨긴다', () => {
    let s = toastInit();
    let r = toastStep(s, '큰길', 0);
    expect(r.show).toBeNull();
    s = r.state;
    r = toastStep(s, '큰길', TOAST_STABLE_MS);
    expect(r.show).toBe('큰길');
    expect(r.visible).toBe(true);
    s = r.state;
    r = toastStep(s, '큰길', TOAST_STABLE_MS + 100);
    expect(r.show).toBeNull();
    expect(r.visible).toBe(true);
    r = toastStep(r.state, '큰길', TOAST_STABLE_MS + TOAST_MS + 1);
    expect(r.visible).toBe(false);
  });

  it('갈림길을 스치기만 하면 이름을 띄우지 않는다', () => {
    let r = toastStep(toastInit(), '골목', 0);
    r = toastStep(r.state, '큰길', 100);
    r = toastStep(r.state, '골목', 200);
    expect(r.show).toBeNull();
  });

  it('길을 벗어났다 바로 같은 길로 돌아오면 다시 띄우지 않고, 오래 벗어났다면 다시 띄운다', () => {
    let r = toastStep(toastInit(), '큰길', 0);
    r = toastStep(r.state, '큰길', TOAST_STABLE_MS);
    expect(r.show).toBe('큰길');
    r = toastStep(r.state, null, 1000);
    r = toastStep(r.state, '큰길', 1500);
    r = toastStep(r.state, '큰길', 2000);
    expect(r.show).toBeNull();
    // 오래 길 밖
    r = toastStep(r.state, null, 5000);
    r = toastStep(r.state, null, 5000 + TOAST_FORGET_MS);
    r = toastStep(r.state, '큰길', 9000);
    r = toastStep(r.state, '큰길', 9000 + TOAST_STABLE_MS);
    expect(r.show).toBe('큰길');
  });

  it('이름이 바뀌면 새 이름을 띄운다', () => {
    let r = toastStep(toastInit(), '골목', 0);
    r = toastStep(r.state, '골목', TOAST_STABLE_MS);
    expect(r.show).toBe('골목');
    r = toastStep(r.state, '큰길', 3000);
    r = toastStep(r.state, '큰길', 3000 + TOAST_STABLE_MS);
    expect(r.show).toBe('큰길');
  });

  it('이름 없는 길(null)만 걸으면 아무것도 띄우지 않는다', () => {
    let r = toastStep(toastInit(), null, 0);
    r = toastStep(r.state, null, 5000);
    expect(r.show).toBeNull();
    expect(r.visible).toBe(false);
  });
});
