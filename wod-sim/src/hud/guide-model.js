// 이정표 HUD 모델: 월드 코어의 guide 값(src/world/real/guide.js)에서 화면에 띄울 글과 자리를 정한다.
// 순수 함수만 있다(DOM 을 모른다). 문구는 한국어이고 가운뎃점과 줄표를 쓰지 않는다.
//
// 안내 한 줄(위쪽), 목적지 방향 화살표(화면 가장자리), 서 있는 길 종류 토스트(큰길, 골목 같은 일반어)를 만든다.

import { compassText } from '../world/real/guide.js';
import { isGenericRoadLabel } from '../world/real/labels.js';

export const OFF_ROUTE_M = 20; // 경로에서 이만큼 넘게 벗어나면 돌아가라고 알린다
export const GOAL_HIDE_M = 25; // 박스가 이만큼 안이면 방향 화살표를 숨긴다
export const GOAL_LABEL = '크로스핏 박스';
export const OFF_ROUTE_TEXT = '길에서 벗어났어요, 경로로 돌아가기';
export const ARRIVED_TEXT = '크로스핏 박스에 도착했어요';
export const TOAST_MS = 2400; // 길 종류 글이 떠 있는 시간
export const TOAST_STABLE_MS = 400; // 새 도로에 이만큼 머물러야 이름을 띄운다(갈림길에서 깜빡임 방지)
export const TOAST_FORGET_MS = 3000; // 길 밖에 이만큼 있으면 다음에 같은 길에 들어와도 이름을 다시 띄운다
export const SCREEN_TILT = 0.8; // 쿼터뷰에서 앞뒤(z) 거리가 화면에서 줄어 보이는 비율(방향 화살표를 화면에 맞춘다)

// 거리 글: 가까울수록 잘게, 멀수록 뭉뚱그린다("12m", "45m", "280m", "1.2km")
export function formatDist(m) {
  const v = Math.max(0, m);
  if (v < 20) return `${Math.round(v)}m`;
  if (v < 100) return `${Math.round(v / 5) * 5}m`;
  if (v < 1000) return `${Math.round(v / 10) * 10}m`;
  return `${(v / 1000).toFixed(1)}km`;
}

// 목적지가 화면에서 어느 쪽으로 보이는지(북쪽이 위인 방위각 -> 쿼터뷰 화면 방향). 북 0, 시계 방향 라디안.
export function screenAngle(dx, dz) {
  return Math.atan2(dx, -dz * SCREEN_TILT);
}

// 안내 한 줄. { text, sub, kind: 'route'|'off'|'arrived' }
export function guideLine(g) {
  if (g.goal.dist <= GOAL_HIDE_M && !g.step)
    return { text: ARRIVED_TEXT, sub: '', kind: 'arrived' };
  if (g.off > OFF_ROUTE_M) {
    return {
      text: OFF_ROUTE_TEXT,
      sub: `경로는 ${compassText(g.back.compass)} ${formatDist(g.off)}`,
      kind: 'off',
    };
  }
  if (!g.step) return { text: ARRIVED_TEXT, sub: '', kind: 'arrived' };
  const s = g.step;
  const text = s.dist < 10 ? `곧 ${s.text}` : `${formatDist(s.dist)} 앞에서 ${s.text}`;
  return { text, sub: `남은 거리 ${formatDist(g.remaining)}`, kind: 'route' };
}

// 목적지 방향 표시. { visible, label, angle(화면 방위각), aria }
export function waypointModel(g) {
  const dist = g.goal.dist;
  const label = `${GOAL_LABEL} ${formatDist(dist)}`;
  return {
    visible: dist > GOAL_HIDE_M,
    label,
    angle: screenAngle(g.goal.dx, g.goal.dz),
    aria: `${GOAL_LABEL}은 ${g.goal.dir} ${formatDist(dist)}`,
  };
}

// 한 번에: 월드 HUD 가 쓰는 이정표 모델
export function navModel(g) {
  return {
    line: guideLine(g),
    waypoint: waypointModel(g),
    street: isGenericRoadLabel(g.road) ? g.road : null, // 실제 도로명은 화면에 내지 않는다
    mapLabel: `동네 지도, ${GOAL_LABEL}까지 ${formatDist(g.goal.dist)}`,
  };
}

// 화면 가장자리 자리: 중심에서 angle 방향으로 직사각형(화면에서 inset 만큼 안쪽)과 만나는 점을 px 로 돌려준다.
// W, H 는 화면 크기(px), inset = { l, r, t, b } 안쪽 여백(px). avoid 가 있으면 그 사각형({ x, y, w, h }) 안은 피해 비낀다.
export function edgePoint(angle, W, H, inset, avoid = null) {
  const cx = W / 2;
  const cy = H / 2;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const hx = dx > 0 ? W - inset.r - cx : cx - inset.l;
  const hy = dy > 0 ? H - inset.b - cy : cy - inset.t;
  let t = Infinity;
  if (Math.abs(dx) > 1e-9) t = Math.min(t, Math.abs(hx / dx));
  if (Math.abs(dy) > 1e-9) t = Math.min(t, Math.abs(hy / dy));
  let x = cx + dx * t;
  let y = cy + dy * t;
  if (avoid && x >= avoid.x && x <= avoid.x + avoid.w && y >= avoid.y && y <= avoid.y + avoid.h) {
    // 모서리 쪽은 지도 위에 겹치지 않게 지도 바깥 가장자리로 민다(가까운 쪽으로)
    const toRight = avoid.x + avoid.w - x;
    const toBottom = avoid.y + avoid.h - y;
    if (toRight < toBottom) x = avoid.x + avoid.w;
    else y = avoid.y + avoid.h;
    x = Math.min(W - inset.r, Math.max(inset.l, x));
    y = Math.min(H - inset.b, Math.max(inset.t, y));
  }
  return { x, y };
}

// 화면 크기에 맞는 안쪽 여백: 위쪽은 안내 한 줄, 아래쪽은 걷기 안내와 문 안내를 비킨다
export function waypointInset(W, H) {
  const small = H <= 520;
  const phone = W <= 600;
  return {
    l: small ? 70 : 84,
    r: small ? 70 : 84,
    t: small ? 84 : phone ? 150 : 100,
    b: small ? 56 : 140,
  };
}

// 도로 이름 토스트 상태 머신. now 는 ms. 이름이 바뀌어 안정되면 show 가 새 이름이다.
//   state: { seen, since, shown, hideAt, gone }  처음은 toastInit()
//   seen/since  지금 보이는 이름과 그 이름을 보기 시작한 때
//   shown       마지막으로 띄운 이름(같은 길에서 또 띄우지 않으려고)
//   gone        길 밖(이름 없음)을 보기 시작한 때
export function toastInit() {
  return { seen: null, since: 0, shown: null, hideAt: 0, gone: null };
}

export function toastStep(prev, name, now) {
  const s = { ...prev };
  let show = null;
  if (name === null) {
    if (s.seen !== null) {
      s.seen = null;
      s.gone = now;
    }
    if (s.shown !== null && s.gone !== null && now - s.gone >= TOAST_FORGET_MS) s.shown = null;
  } else {
    if (name !== s.seen) {
      s.seen = name;
      s.since = now;
      // 길 밖에서 방금 돌아온 것은 gone 을 그대로 두어 forget 판정에 쓴다
    }
    if (name !== s.shown && now - s.since >= TOAST_STABLE_MS) {
      s.shown = name;
      s.hideAt = now + TOAST_MS;
      s.gone = null;
      show = name;
    } else if (name === s.shown) {
      s.gone = null;
    }
  }
  return { state: s, show, visible: s.shown !== null && now < s.hideAt };
}
