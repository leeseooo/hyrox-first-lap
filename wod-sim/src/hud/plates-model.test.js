import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATES,
  KEY_HINTS,
  MESSAGES,
  PANEL_KEYS,
  PORTRAIT_SHIFT_X,
  STORAGE_KEY,
  TARGETS,
  applyAction,
  canAdd,
  createPanelState,
  defaultBarbell,
  keyAction,
  loadBarbell,
  panelView,
  saveBarbell,
  sceneShift,
  warningText,
  weightText,
  weightTextFull,
} from './plates-model.js';
import { createBarbell, sortPlates, totalLb } from '../core/plates.js';
import { goalOptions } from '../core/wod-weights.js';

const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    m,
  };
};

const panelOf = (barId, plates, sel = 0) => createPanelState(createBarbell({ barId, plates }), sel);

describe('기본 상태와 저장', () => {
  it('처음은 45 lb 봉에 한쪽 45 lb 한 장, 135 lb 다', () => {
    const b = defaultBarbell();
    expect(b.barId).toBe('bar45');
    expect(b.plates).toEqual(DEFAULT_PLATES);
    expect(totalLb(b)).toBe(135);
  });

  it('저장하고 다시 읽으면 같다', () => {
    const st = memoryStorage();
    const b = createBarbell({ barId: 'bar35', plates: ['p25', 'p10'] });
    expect(saveBarbell(st, b)).toBe(true);
    expect(st.m.has(STORAGE_KEY)).toBe(true);
    expect(loadBarbell(st)).toEqual(b);
  });

  it('저장이 없거나 깨졌으면 기본 상태다', () => {
    expect(loadBarbell(memoryStorage())).toEqual(defaultBarbell());
    expect(loadBarbell(memoryStorage({ [STORAGE_KEY]: '{깨짐' }))).toEqual(defaultBarbell());
    expect(
      loadBarbell(
        memoryStorage({ [STORAGE_KEY]: JSON.stringify({ barId: 'x', plates: ['p45'] }) }),
      ),
    ).toEqual(defaultBarbell());
    expect(loadBarbell(null)).toEqual(defaultBarbell());
  });

  it('저장소가 막혀 있어도 던지지 않는다', () => {
    const blocked = {
      getItem() {
        throw new Error('막힘');
      },
      setItem() {
        throw new Error('막힘');
      },
    };
    expect(loadBarbell(blocked)).toEqual(defaultBarbell());
    expect(saveBarbell(blocked, defaultBarbell())).toBe(false);
    expect(saveBarbell(null, defaultBarbell())).toBe(false);
  });
});

describe('행동', () => {
  it('원판을 끼우면 바깥에 쌓이고 키보드 선택이 따라간다', () => {
    const r = applyAction(createPanelState(), { type: 'add', id: 'p10' });
    expect(r.changed).toBe(true);
    expect(r.barbell.plates).toEqual(['p45', 'p10']);
    expect(r.sel).toBe(4); // PLATES 순서에서 10 lb 는 다섯째 칸
  });

  it('선택 칸은 양끝에서 돈다', () => {
    const a = applyAction(createPanelState(defaultBarbell(), 0), { type: 'sel', d: -1 });
    expect(a.sel).toBe(6);
    expect(a.changed).toBe(false);
    const b = applyAction(createPanelState(defaultBarbell(), 6), { type: 'sel', d: 1 });
    expect(b.sel).toBe(0);
  });

  it('addSel 은 고른 칸의 원판을 끼운다', () => {
    const r = applyAction(createPanelState(defaultBarbell(), 2), { type: 'addSel' });
    expect(r.barbell.plates).toEqual(['p45', 'p25']);
  });

  it('바깥 원판 빼기, 지정해서 빼기, 비우기', () => {
    const p = panelOf('bar45', ['p45', 'p25', 'p5']);
    expect(applyAction(p, { type: 'removeOuter' }).barbell.plates).toEqual(['p45', 'p25']);
    expect(applyAction(p, { type: 'remove', index: 0 }).barbell.plates).toEqual(['p25', 'p5']);
    const c = applyAction(p, { type: 'clear' });
    expect(c.barbell.plates).toEqual([]);
    expect(c.changed).toBe(true);
  });

  it('빈 봉에서 빼거나 비우면 이유만 알려 준다', () => {
    const p = panelOf('bar45', []);
    for (const action of [{ type: 'removeOuter' }, { type: 'clear' }]) {
      const r = applyAction(p, action);
      expect(r.changed).toBe(false);
      expect(r.message).toBe(MESSAGES.empty);
    }
  });

  it('슬리브가 꽉 차면 끼워지지 않고 이유가 나온다', () => {
    let panel = createPanelState();
    for (let i = 0; i < 100; i += 1) {
      const r = applyAction(panel, { type: 'add', id: 'p45' });
      if (!r.changed) {
        expect(r.message).toBe(MESSAGES['sleeve-full']);
        return;
      }
      panel = { ...panel, barbell: r.barbell };
    }
    throw new Error('슬리브가 안 찼다');
  });

  it('잠겨 있으면 아무것도 바꾸지 않는다', () => {
    const p = createPanelState();
    const r = applyAction(p, { type: 'add', id: 'p10' }, { locked: true });
    expect(r.changed).toBe(false);
    expect(r.barbell).toBe(p.barbell);
    expect(r.message).toBe(MESSAGES.locked);
  });

  it('봉을 바꾸면 무게가 봉 차이만큼 달라진다', () => {
    const r = applyAction(createPanelState(), { type: 'bar', id: 'bar35' });
    expect(r.barbell.barId).toBe('bar35');
    expect(totalLb(r.barbell)).toBe(125);
    expect(applyAction(createPanelState(), { type: 'toggleBar' }).barbell.barId).toBe('bar35');
    expect(applyAction(panelOf('bar35', []), { type: 'toggleBar' }).barbell.barId).toBe('bar45');
    expect(applyAction(createPanelState(), { type: 'bar', id: 'bar45' }).changed).toBe(false);
  });

  it('목표 무게 단추는 그 무게로 맞춘다', () => {
    for (const lb of TARGETS) {
      const r = applyAction(createPanelState(), { type: 'target', lb });
      expect(totalLb(r.barbell)).toBe(lb);
    }
  });

  it('봉보다 가벼운 목표는 만들지 못하고 이유가 나온다', () => {
    const r = applyAction(createPanelState(), { type: 'target', lb: 20 });
    expect(r.message).toBe(MESSAGES['below-bar']);
    expect(totalLb(r.barbell)).toBe(45);
  });

  it('알 수 없는 행동은 그대로 둔다', () => {
    const p = createPanelState();
    expect(applyAction(p, null).changed).toBe(false);
    expect(applyAction(p, { type: '없음' }).changed).toBe(false);
  });
});

describe('화면 값', () => {
  it('기본 상태: 총 무게 글, 단추 7개, 막힌 단추 없음', () => {
    const v = panelView(createPanelState());
    expect(v.totalText).toContain('135 lb');
    expect(v.totalText).toContain('61.2 kg');
    expect(v.buttons).toHaveLength(7);
    expect(v.buttons.every((b) => !b.disabled && !b.full)).toBe(true);
    expect(v.buttons[0].selected).toBe(true);
    expect(v.countText).toBe('원판 2장');
    expect(v.sideText).toBe('한쪽 45');
    expect(v.canClear).toBe(true);
  });

  it('원판 단추 크기는 지름에 비례한다', () => {
    const { buttons } = panelView(createPanelState());
    for (let i = 1; i < buttons.length; i += 1)
      expect(buttons[i].px).toBeLessThan(buttons[i - 1].px);
    expect(buttons[0].px / buttons[6].px).toBeCloseTo(45 / 15, 0);
  });

  it('비었을 때: 원판 없음, 비우기 꺼짐', () => {
    const v = panelView(panelOf('bar45', []));
    expect(v.countText).toBe('원판 없음');
    expect(v.canClear).toBe(false);
    expect(v.plates).toEqual([]);
  });

  it('꽉 차면 단추가 꺼지고 이유가 나온다', () => {
    let panel = createPanelState();
    for (let i = 0; i < 100; i += 1) {
      const r = applyAction(panel, { type: 'add', id: 'p2_5' });
      if (!r.changed) break;
      panel = { ...panel, barbell: r.barbell };
    }
    const full = panelView(panel);
    expect(full.sleeveFull).toBe(true);
    expect(full.buttons.every((b) => b.disabled && b.full)).toBe(true);
    expect(full.note).toBe(MESSAGES['sleeve-full']);
  });

  it('남은 자리가 모자란 큰 원판만 흐려진다', () => {
    let panel = createPanelState();
    for (let i = 0; i < 100; i += 1) {
      const r = applyAction(panel, { type: 'add', id: 'p45' });
      if (!r.changed) break;
      panel = { ...panel, barbell: r.barbell };
    }
    const v = panelView(panel);
    const p45 = v.buttons.find((b) => b.id === 'p45');
    expect(p45.full).toBe(true);
    expect(canAdd(panel.barbell, 'p45')).toBe(false);
  });

  it('잠그면 모든 단추가 꺼진다', () => {
    const v = panelView(createPanelState(), { locked: true });
    expect(v.buttons.every((b) => b.disabled)).toBe(true);
    expect(v.canClear).toBe(false);
    expect(v.canRemove).toBe(false);
  });

  it('슬리브 그림은 원판 순서와 크기를 따른다', () => {
    const v = panelView(panelOf('bar45', ['p45', 'p10']));
    expect(v.plates.map((p) => p.id)).toEqual(['p45', 'p10']);
    expect(v.plates[0].h).toBeGreaterThan(v.plates[1].h);
    expect(v.plates[0].w).toBeGreaterThan(v.plates[1].w);
    expect(v.sleevePx).toBeGreaterThan(100);
  });

  it('목표와 봉 단추는 지금 상태에 불이 켜진다', () => {
    const v = panelView(createPanelState());
    expect(v.targets.map((t) => t.lb)).toEqual([...TARGETS]);
    expect(v.targets.find((t) => t.lb === 135).active).toBe(true);
    expect(v.targets.filter((t) => t.active)).toHaveLength(1);
    expect(v.bars.find((b) => b.id === 'bar45').active).toBe(true);
    expect(v.bars.find((b) => b.id === 'bar35').active).toBe(false);
    expect(v.targets.map((t) => t.key)).toEqual(['4', '5', '6', '7']);
  });
});

describe('순서 경고', () => {
  it('큰 원판이 바깥이면 한 줄 경고가 나오고 막지는 않는다', () => {
    // 상태는 늘 정렬되어 있으니, 정렬 전 값을 그대로 넣어 경고 글만 점검한다
    const p = createPanelState({ barId: 'bar45', plates: ['p10', 'p45'] });
    expect(warningText(p.barbell)).toContain('큰 원판은 안쪽');
    expect(panelView(p).plates.some((x) => x.warn)).toBe(true);
    expect(canAdd(p.barbell, 'p5')).toBe(true);
  });

  it('끼우는 순서와 상관없이 정렬되어 경고가 나오지 않는다', () => {
    const p = panelOf('bar45', ['p10', 'p45']);
    expect(p.barbell.plates).toEqual(['p45', 'p10']);
    expect(panelView(p).plates.map((x) => x.id)).toEqual(['p45', 'p10']);
    expect(panelView(p).warning).toBe('');
  });

  it('보통 순서면 경고가 없다', () => {
    expect(warningText(createBarbell({ barId: 'bar45', plates: ['p45', 'p25', 'p10'] }))).toBe('');
    expect(panelView(createPanelState()).warning).toBe('');
  });
});

describe('무게 글', () => {
  it('lb 와 kg 를 함께 쓴다', () => {
    expect(weightText(defaultBarbell())).toBe('135 lb');
    expect(weightTextFull(defaultBarbell())).toBe('135 lb (61.2 kg)');
    expect(weightText(createBarbell({ barId: 'bar45', plates: [] }))).toBe('45 lb');
  });
});

describe('키', () => {
  it('와드 시작과 겹치는 키는 쓰지 않는다', () => {
    for (const code of [
      'Space',
      'Tab',
      'KeyR',
      'KeyM',
      'Digit1',
      'Digit2',
      'Digit3',
      'Escape',
      'ArrowUp',
      'ArrowDown',
    ]) {
      expect(keyAction(code)).toBe(null);
    }
  });

  it('키 하나가 행동 하나에 매인다', () => {
    expect(keyAction('Enter')).toEqual({ type: 'addSel' });
    expect(keyAction('Backspace')).toEqual({ type: 'removeOuter' });
    expect(keyAction('Digit5')).toEqual({ type: 'target', lb: 135 });
    expect(Object.keys(PANEL_KEYS).length).toBeGreaterThan(6);
    expect(KEY_HINTS.length).toBeGreaterThan(4);
  });
});

describe('3D 장면 밀기', () => {
  it('패널이 없으면 밀지 않는다', () => {
    expect(sceneShift({ active: false, portrait: true, panelHeight: 300 })).toEqual({ x: 0, y: 0 });
  });

  it('세로 폰은 패널 높이의 절반만큼 위로, 조금 왼쪽으로 민다', () => {
    expect(sceneShift({ active: true, portrait: true, panelHeight: 340 })).toEqual({
      x: PORTRAIT_SHIFT_X,
      y: -170,
    });
  });

  it('낮은 가로 폰은 오른쪽으로, PC 는 밀지 않는다', () => {
    expect(sceneShift({ active: true, shortLandscape: true })).toEqual({ x: 85, y: 0 });
    expect(sceneShift({ active: true })).toEqual({ x: 0, y: 0 });
  });
});

describe('무게 목표 세 선택지', () => {
  const goals = goalOptions({ sex: 'male' });

  it('panelView 가 운동마다 Rx, Scaled, 추천 글과 불 켜짐을 만든다', () => {
    const v = panelView(createPanelState(), { goals });
    expect(v.goals).toHaveLength(1);
    expect(v.goals[0].ex).toBe('deadlift');
    expect(v.goals[0].options.map((o) => o.text)).toEqual(["Rx'd 225", 'Scaled 155', '추천 190']);
    // 처음은 135 lb 라 어느 것에도 불이 안 켜진다
    expect(v.goals[0].options.some((o) => o.active)).toBe(false);
  });

  it('선택지를 누르면 그 무게로 원판이 채워지고 정렬되어 있다', () => {
    for (const o of goals[0].options) {
      const r = applyAction(createPanelState(), { type: 'target', lb: o.lb });
      expect(totalLb(r.barbell)).toBe(o.lb);
      expect(r.barbell.plates).toEqual(sortPlates(r.barbell.plates));
      const v = panelView(createPanelState(r.barbell), { goals });
      expect(v.goals[0].options.find((x) => x.kind === o.kind).active).toBe(true);
    }
  });

  it('225 는 한쪽 45 + 45 가 아니라 90 lb 를 가장 적은 장수로(45 두 장)', () => {
    const r = applyAction(createPanelState(), { type: 'target', lb: 225 });
    expect(r.barbell.plates).toEqual(['p45', 'p45']);
  });

  it('와드 중에는 선택지가 잠긴다', () => {
    const v = panelView(createPanelState(), { goals, locked: true });
    expect(v.goals[0].options.every((o) => o.disabled)).toBe(true);
    const r = applyAction(createPanelState(), { type: 'target', lb: 225 }, { locked: true });
    expect(r.changed).toBe(false);
  });

  it('goals 를 안 주면 줄이 없다', () => {
    expect(panelView(createPanelState()).goals).toEqual([]);
  });

  it('손으로 원판을 바꾸면 선택지의 불이 꺼진다', () => {
    const r = applyAction(createPanelState(), { type: 'target', lb: 225 });
    const r2 = applyAction(createPanelState(r.barbell), { type: 'removeOuter' });
    const v = panelView(createPanelState(r2.barbell), { goals });
    expect(v.goals[0].options.some((o) => o.active)).toBe(false);
  });
});
