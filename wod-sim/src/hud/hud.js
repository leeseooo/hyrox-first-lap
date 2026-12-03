// HUD 의 DOM 쪽: hudModel 이 준 값을 요소에 옮긴다. 인라인 스크립트 없이 이 파일 하나로 돈다.

import { callText, hudModel, noteText } from './model.js';
import { speak } from './voice.js';

const $ = (id) => document.getElementById(id);

export function createHud() {
  const el = {
    hud: $('hud'),
    mode: $('mode'),
    timer: $('timer'),
    round: $('round'),
    exName: $('ex-name'),
    exCount: $('ex-count'),
    score: $('score'),
    staminaFill: $('stamina-fill'),
    staminaVal: $('stamina-val'),
    callout: $('callout'),
    rhythm: $('rhythm'),
    rhythmWin: $('rhythm-win'),
    rhythmFill: $('rhythm-fill'),
    rhythmLock: $('rhythm-lock'),
    rhythmNote: $('rhythm-note'),
    cmd: $('cmd'),
    cmdChips: $('cmd-chips'),
    cmdPre: $('cmd-pre'),
    cmdGood: $('cmd-good'),
    cmdPerfect: $('cmd-perfect'),
    cmdCenter: $('cmd-center'),
    cmdMarker: $('cmd-marker'),
    cmdNote: $('cmd-note'),
    help: $('help'),
    start: $('start'),
    startMode: $('start-mode'),
    result: $('result'),
    resScore: $('res-score'),
    resRounds: $('res-rounds'),
    resNoRep: $('res-norep'),
    resDeadlift: $('res-deadlift'),
    resBurpee: $('res-burpee'),
    resRow: $('res-row'),
    resMode: $('res-mode'),
    resForm: $('res-form'),
    exButtons: [...document.querySelectorAll('#side button[data-ex]')],
  };

  let lastKey = null;
  let lastCallId = 0;

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  // 단계 칩을 단계 수만큼 만든다(키 글자와 상태 글자 두 칸)
  function ensureChips(n) {
    while (el.cmdChips.children.length < n) {
      const chip = document.createElement('div');
      chip.className = 'cmd-chip';
      chip.append(document.createElement('b'), document.createElement('span'));
      el.cmdChips.append(chip);
    }
    while (el.cmdChips.children.length > n) el.cmdChips.lastChild.remove();
  }

  const pct = (v) => `${(v * 100).toFixed(1)}%`;

  return {
    // 판정 글(PERFECT 등)을 잠깐 띄운다. CSS 애니메이션을 다시 켜려고 클래스를 뗐다 붙인다.
    // scheme: 'C' 면 조작 C 의 글과 자리, 그 밖에는 B 리듬 막대
    note(kind, scheme = 'B') {
      const text = noteText(kind, scheme);
      if (!text) return;
      const node = scheme === 'C' ? el.cmdNote : el.rhythmNote;
      node.textContent = text;
      node.dataset.kind = kind;
      node.classList.remove('pop');
      void node.offsetWidth;
      node.classList.add('pop');
    },
    update(w, totals = null) {
      const m = hudModel(w, totals);
      const call = w.call && w.call.id !== lastCallId ? w.call : null;
      if (w.call) lastCallId = w.call.id;
      else lastCallId = 0;
      if (call) {
        const c = callText(call);
        el.callout.textContent = c.text;
        el.callout.dataset.tone = c.tone;
        el.callout.classList.remove('pop');
        void el.callout.offsetWidth;
        el.callout.classList.add('pop');
        speak(c.say, c.tone);
      }
      const key = `${m.phase}:${m.practice}`;
      if (key !== lastKey) {
        lastKey = key;
        // 연습 중에는 시작 안내를 치우고 화면을 다 보여 준다
        el.start.hidden = m.phase !== 'ready' || m.practice;
        el.result.hidden = m.phase !== 'done';
        el.hud.dataset.phase = m.phase;
        el.hud.dataset.practice = String(m.practice);
      }
      for (const b of el.exButtons) b.classList.toggle('on', m.practice && b.dataset.ex === m.ex);
      setText(el.mode, m.modeLabel);
      setText(el.startMode, m.modeLabel);
      setText(el.resMode, m.modeLabel);
      setText(el.help, m.help);
      setText(el.timer, m.practice ? '연습' : m.time);
      setText(el.round, m.practice ? '점수 없음' : `ROUND ${m.round}`);
      setText(el.exName, m.transition ? 'NEXT...' : m.exLabel);
      setText(el.exCount, m.count);
      setText(el.score, m.practice ? '' : `${m.points} 점`);
      el.staminaFill.style.width = `${(m.stamina * 100).toFixed(1)}%`;
      el.staminaFill.dataset.tone = m.tone;
      setText(el.staminaVal, m.depleted ? '바닥' : `${Math.round(m.stamina * 100)}%`);
      el.rhythm.hidden = !m.showRhythm;
      if (m.rhythm) {
        const r = m.rhythm;
        el.rhythm.dataset.state = r.state;
        el.rhythmFill.style.width = `${(r.fill * 100).toFixed(1)}%`;
        el.rhythmWin.style.left = `${(r.winStart * 100).toFixed(1)}%`;
        el.rhythmWin.style.width = `${((r.winEnd - r.winStart) * 100).toFixed(1)}%`;
        el.rhythmWin.hidden = r.state !== 'bar';
        el.rhythmLock.style.width = `${(r.lockRatio * 100).toFixed(1)}%`;
      }
      el.cmd.hidden = !m.cmd;
      if (m.cmd) {
        const c = m.cmd;
        ensureChips(c.chips.length);
        c.chips.forEach((chip, i) => {
          const node = el.cmdChips.children[i];
          node.dataset.state = chip.state;
          setText(node.firstChild, chip.label);
          setText(node.lastChild, chip.text);
        });
        const d = el.cmd.dataset;
        d.status = c.status;
        d.ready = String(c.ready);
        d.locked = String(c.locked);
        const x = c.win;
        el.cmdPre.style.width = pct(x.open);
        el.cmdGood.style.left = pct(x.goodStart);
        el.cmdGood.style.width = pct(x.goodEnd - x.goodStart);
        el.cmdPerfect.style.left = pct(x.perfectStart);
        el.cmdPerfect.style.width = pct(x.perfectEnd - x.perfectStart);
        el.cmdCenter.style.left = pct(x.center);
        el.cmdMarker.style.left = pct(c.marker);
        el.cmdMarker.hidden = !c.markerVisible;
      }
      if (m.phase === 'done') {
        setText(el.resForm, m.result.form ?? '');
        el.resForm.hidden = !m.result.form;
        const x = m.result;
        setText(el.resScore, `${x.points} 점`);
        setText(el.resRounds, x.text);
        setText(el.resNoRep, `${x.noReps} 회`);
        setText(el.resDeadlift, `${x.deadlift} 회`);
        setText(el.resBurpee, `${x.burpee} 회`);
        setText(el.resRow, `${x.rowM} m (${x.rowPoints} 점)`);
      }
    },
  };
}
