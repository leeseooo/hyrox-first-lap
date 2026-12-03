// 박스(체육관) 공간 GLB 를 장면에 붙인다: 화이트보드 글씨, 타이머 숫자, 천장 조명.
// GLB 에는 글씨와 조명이 없고 노드 이름만 있다(scripts/blender/build_box.py).
// BoardFace 와 TimerFace 는 UV 0~1 한 장이라 캔버스를 그대로 입힌다(glTF 라 flipY=false).

import { CanvasTexture, PointLight, SRGBColorSpace } from 'three';

const BOARD_LINES = [
  { text: 'TODAY WOD', size: 78, color: '#1f3b8a', y: 120 },
  { text: 'AMRAP 12:00', size: 92, color: '#111111', y: 250 },
  { text: '10  DEADLIFT', size: 70, color: '#111111', y: 380 },
  { text: '10  BURPEE', size: 70, color: '#111111', y: 470 },
  { text: '200 m  ROW', size: 70, color: '#111111', y: 560 },
];

// 타이머는 GLB 에서 벽 오른쪽 위 모서리(x 0.7~2.1, y 1.9~2.95)에 달려 있어 HUD(오른쪽 위 운동 이름)에 가려지고 화면 밖으로 잘린다.
// 조금 줄여서 화이트보드 바로 오른쪽 옆 빈 벽으로 옮긴다. 얼굴 가운데(PIVOT)가 AT 에 오고 벽 면은 그대로다(m).
const TIMER_PIVOT = { x: 1.4, y: 2.7, z: -3.89 };
const TIMER_AT = { x: 0.5, y: 1.7 };
const TIMER_SCALE = 0.7;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas) {
  const t = new CanvasTexture(canvas);
  t.flipY = false; // glTF UV 는 왼쪽 위가 (0,0)
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function drawBoard(canvas) {
  const g = canvas.getContext('2d');
  g.fillStyle = '#f4f5f2';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of BOARD_LINES) {
    g.fillStyle = l.color;
    g.font = `700 ${l.size}px "Helvetica Neue", Arial, sans-serif`;
    g.fillText(l.text, canvas.width / 2, l.y);
  }
  g.strokeStyle = '#1f3b8a';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(120, 190);
  g.lineTo(canvas.width - 120, 190);
  g.stroke();
}

function drawTimer(canvas, text) {
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(canvas.height * 0.78)}px "Courier New", monospace`;
  g.shadowColor = '#ff2a1a';
  g.shadowBlur = 24;
  g.fillStyle = '#ff3b2a';
  g.fillText(text, canvas.width / 2, canvas.height / 2 + 6);
  g.shadowBlur = 0;
}

// gltf: loadModel 이 돌려준 결과. env: 바닥과 방이 들어갈 묶음.
export function attachBox(gltf, env, { lamps = true } = {}) {
  const root = gltf.scene;
  // 박스 안에서는 다른 선수 그림자 외에 벽과 철골이 그림자를 받을 필요가 없다(성능)
  root.traverse((o) => {
    if (o.isMesh) o.castShadow = false;
  });
  env.add(root);

  const timer = root.getObjectByName('Timer');
  if (timer) {
    timer.scale.setScalar(TIMER_SCALE);
    timer.position.set(
      TIMER_AT.x - TIMER_PIVOT.x * TIMER_SCALE,
      TIMER_AT.y - TIMER_PIVOT.y * TIMER_SCALE,
      TIMER_PIVOT.z * (1 - TIMER_SCALE),
    );
  }

  const board = root.getObjectByName('BoardFace');
  if (board) {
    const c = makeCanvas(1024, 614);
    drawBoard(c);
    board.material = board.material.clone();
    board.material.map = toTexture(c);
    board.material.needsUpdate = true;
  }

  let timerCanvas = null;
  let timerTex = null;
  let timerText = '';
  const face = root.getObjectByName('TimerFace');
  if (face) {
    timerCanvas = makeCanvas(1024, 315);
    drawTimer(timerCanvas, '12:00');
    timerText = '12:00';
    timerTex = toTexture(timerCanvas);
    face.material = face.material.clone();
    face.material.emissive.set(0xffffff);
    face.material.emissiveMap = timerTex;
    face.material.emissiveIntensity = 1.1;
    face.material.needsUpdate = true;
  }

  // 램프 노드 위치에 약한 점광을 단다(그림자 없음)
  if (lamps) {
    for (const n of ['LampA', 'LampB', 'LampC', 'LampD']) {
      const lamp = root.getObjectByName(n);
      if (!lamp) continue;
      const light = new PointLight(0xfff4e0, 6, 9, 1.6);
      lamp.add(light);
      light.position.set(0, -0.15, 0);
    }
  }

  return {
    // 타이머 숫자. 바뀔 때만 다시 그린다.
    setTimer(text) {
      if (!timerCanvas || text === timerText) return;
      timerText = text;
      drawTimer(timerCanvas, text);
      timerTex.needsUpdate = true;
    },
  };
}
