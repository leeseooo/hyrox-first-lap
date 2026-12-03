// 월드 HUD 의 DOM 쪽: worldHudModel 이 준 값을 요소에 옮긴다. 인라인 스크립트 없이 이 파일 하나로 돈다.
// 장면이 바뀔 때 검은 화면이 0.25초 동안 덮였다가 걷히는 효과도 여기서 켠다(CSS 전환과 애니메이션).
// 실제 동네를 걸을 때는 안내 한 줄, 도로 이름 토스트, 박스 방향 화살표, 미니맵도 여기서 돌린다.

import { edgePoint, toastInit, toastStep, waypointInset } from './guide-model.js';
import { createMinimap } from './minimap.js';

export const FADE_MS = 250;

export function createWorldHud() {
  const $ = (id) => document.getElementById(id);
  const el = {
    root: $('world-hud'),
    place: $('w-place'),
    hint: $('w-hint'),
    door: $('w-door'),
    doorKey: $('w-door-key'),
    doorText: $('w-door-text'),
    skip: $('w-skip'),
    skipKey: $('w-skip-key'),
    skipText: $('w-skip-text'),
    fade: $('fade'),
    top: $('w-top'),
    line: $('w-line'),
    lineSub: $('w-line-sub'),
    toast: $('w-toast'),
    way: $('w-way'),
    wayArrow: $('w-way-arrow'),
    wayLabel: $('w-way-label'),
    map: $('w-map'),
    mapCanvas: $('w-map-canvas'),
  };
  const minimap =
    el.map && el.mapCanvas ? createMinimap({ button: el.map, canvas: el.mapCanvas }) : null;
  let doorText = '';
  let toast = toastInit();
  let avoid = null; // 지도가 차지한 화면 사각형(화살표가 비킨다)
  let avoidDirty = true;

  const setText = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };

  const refreshAvoid = () => {
    if (!minimap || el.map.hidden) {
      avoid = null;
    } else {
      const r = el.map.getBoundingClientRect();
      avoid = { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 };
    }
    avoidDirty = false;
  };

  const toggleMap = () => {
    if (!minimap || el.map.hidden) return false;
    const big = minimap.toggle();
    avoidDirty = true;
    return big;
  };

  if (minimap) {
    el.map.addEventListener('click', () => {
      toggleMap();
      el.map.blur(); // 포커스가 남으면 스페이스와 방향키가 단추에 먹힌다
    });
    window.addEventListener('resize', () => {
      avoidDirty = true;
      minimap.invalidate();
    });
  }

  // 이정표: nav 가 있을 때만 켠다. w 는 월드 상태, place 는 장소(real, guideIndex)
  const updateNav = (nav, w, place) => {
    const on = !!nav;
    el.top.hidden = !on;
    el.way.hidden = !on || !nav.waypoint.visible;
    if (el.map) el.map.hidden = !on;
    if (!on) {
      toast = toastInit();
      el.toast.classList.remove('on');
      return;
    }
    setText(el.line, nav.line.text);
    setText(el.lineSub, nav.line.sub);
    el.top.dataset.kind = nav.line.kind;

    const t = toastStep(toast, nav.street, performance.now());
    toast = t.state;
    if (t.show) setText(el.toast, t.show);
    el.toast.classList.toggle('on', t.visible);

    // 지도를 먼저 그려 크기를 정한 뒤에 화살표가 지도를 비킨다
    if (minimap) {
      el.map.setAttribute('aria-label', nav.mapLabel);
      minimap.draw(place.real, place.guideIndex.route, w);
    }
    if (!el.way.hidden) {
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (avoidDirty) refreshAvoid();
      const p = edgePoint(nav.waypoint.angle, W, H, waypointInset(W, H), avoid);
      el.way.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      el.wayArrow.style.transform = `rotate(${nav.waypoint.angle.toFixed(3)}rad)`;
      setText(el.wayLabel, nav.waypoint.label);
      el.way.setAttribute('aria-label', nav.waypoint.aria);
    }
  };

  // 걷기 건너뛰기 단추(동네에서만 보인다). 눌림은 onSkip 으로 알린다. 포커스가 남으면 스페이스와 방향키가 단추에 먹힌다.
  const onSkip = (fn) => {
    if (!el.skip) return;
    el.skip.addEventListener('click', () => {
      el.skip.blur();
      fn();
    });
  };

  return {
    // m: worldHudModel 의 값. w, place 는 이정표(m.nav)가 있을 때만 쓴다.
    update(m, w = null, place = null) {
      el.root.hidden = !m.visible;
      if (!m.visible) return;
      setText(el.place, m.place);
      setText(el.hint, m.hint);
      el.hint.classList.toggle('dim', m.hintDim);
      el.door.hidden = !m.door;
      if (m.door) {
        setText(el.doorKey, m.door.key);
        el.doorKey.hidden = !m.door.key;
        setText(el.doorText, m.door.text);
        // 새 문 앞에 서면 한 번 톡 튄다
        if (m.door.text !== doorText) {
          el.door.classList.remove('pop');
          void el.door.offsetWidth;
          el.door.classList.add('pop');
        }
        doorText = m.door.text;
      } else doorText = '';
      if (el.skip) {
        el.skip.hidden = !m.skip;
        if (m.skip) {
          setText(el.skipKey, m.skip.key);
          setText(el.skipText, m.skip.text);
        }
      }
      if (el.top) updateNav(m.nav && w && place ? m.nav : null, w, place);
    },
    onSkip,
    // 지도 크게, 작게(N 키). 지도가 없으면 false
    toggleMap,
    // 검게 덮는다(true) 또는 걷는다(false). 켜는 쪽과 끄는 쪽 모두 같은 길이의 전환이다.
    fade(on) {
      el.fade.classList.remove('flash');
      el.fade.classList.toggle('on', on);
    },
    // 이미 바뀐 화면 위에 검은 막이 걷히는 모양만 보인다(시험과 개발 훅이 쓴다)
    flash() {
      el.fade.classList.remove('on', 'flash');
      void el.fade.offsetWidth;
      el.fade.classList.add('flash');
    },
  };
}
