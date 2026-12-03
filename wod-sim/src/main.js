import * as THREE from 'three';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { splitDt } from './core/clock.js';
import { isMuted, setMuted } from './hud/voice.js';
import {
  cmdTotals,
  createWod,
  currentCore,
  resetWod,
  selectExercise,
  setWodMode,
  startPractice,
  startWod,
  stepWod,
  timeLeftText,
  wodScore,
} from './core/wod.js';
import { createRig, applyDeadlift } from './render/pose.js';
import { applyLook, createPlayer, loadPlayerBase } from './render/player/index.js';
import { lookFrom } from './core/player-look.js';
import { createWardrobe } from './hud/wardrobe.js';
import { FADE_MS, createWorldHud } from './hud/world.js';
import { worldHudModel } from './hud/world-model.js';
import {
  SCENE_GYM,
  SCENE_WORLD,
  WORLD_BLOCKED_KEYS,
  sceneAfterEvents,
  sceneAfterLeave,
} from './world/flow.js';
import {
  RUN_CODES,
  WALK_CODES,
  createWorldInput,
  dirInput,
  pressKey,
  releaseAll,
  releaseKey,
  takeInteract,
  worldInputOf,
} from './world/input.js';
import { createWorld, guideOf, stepWorld, teleportWorld } from './world/world.js';
import {
  arriveInBox,
  createBoxSession,
  finishWorkout,
  inBox,
  routeBoxEvents,
  stepBox,
  takeBoxTalk,
} from './world/box-flow.js';
import { getPlace } from './world/map.js';
import { SKIP_CODE, applySkip, createWalkSkip, noteTravel, skipPlan } from './world/walk-skip.js';
import { loadTownData } from './world/real/load.js';
import { installTownData } from './world/real/town-place.js';
import { applyBurpee } from './render/pose-burpee.js';
import { applyRowing } from './render/pose-rowing.js';
import { attachBox } from './render/box.js';
import { createScene, frameCamera, loadModel, loadTexture } from './render/scene.js';
import { loadTownKit } from './render/real/kit.js';
import { createWorldView } from './render/world-view.js';
import { createBoxNpcs } from './render/box-npcs.js';
import { createTalkHud } from './hud/talk.js';
import { createCharacterCreator } from './hud/creator.js';
import { createHud } from './hud/hud.js';
import { barRestHeightM } from './core/plates-link.js';
import { createBarbellPlates } from './render/barbell-plates.js';
import { createBarbell, totalLb } from './core/plates.js';
import { loadBarbell, saveBarbell } from './hud/plates-model.js';
import { createPlatesPanel } from './hud/plates-panel.js';
import { createMusic } from './music/music.js';
import { loadProfile, saveProfile, updateProfile } from './core/profile.js';
import {
  appendLift,
  goalOptions,
  liftEntryOf,
  loadLiftHistory,
  saveLiftHistory,
} from './core/wod-weights.js';
import {
  addYen,
  equip,
  levelProgress,
  loadWallet,
  purchase,
  rewardLine,
  saveWallet,
  settleRun,
  summarizeWod,
  unequip,
} from './core/economy.js';

// 개발 설정(시드, test, debug)은 쿼리가 아니라 import.meta.env.DEV 와 훅으로만 연다.
const DEV = import.meta.env.DEV;
const PLATFORM_H = 0.05; // 리프팅 플랫폼 두께(public/models/platform.glb 윗면 높이)
const MAX_FRAME_SEC = 0.25; // 탭이 가려졌다 돌아와도 한 프레임에 이만큼만 간다(밀린 시간으로 이득과 손해를 보지 않게)

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const MAX_QUEUED_KEYS = 8; // 탭이 멈춘 사이 쌓여도 한꺼번에 쏟아지지 않게
const MODE_NEXT = { A: 'B', B: 'C', C: 'A' };

// localStorage 는 막혀 있을 수 있다(접근만 해도 던지는 브라우저가 있다). 못 쓰면 null.
function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const canvas = document.getElementById('stage');
const view = createScene(canvas);
const hud = createHud();
const worldHud = createWorldHud();
const talkHud = createTalkHud();
// 실제 동네 데이터(local/town-data.json, 개발 서버에서만)가 있으면 월드 뷰를 만들기 전에 동네로 건다. 없으면 로우폴리 동네.
let townKit = null;
{
  const data = await loadTownData();
  if (data) {
    installTownData(data);
    townKit = await loadTownKit(THREE, new GLTFLoader(), {
      trees: new URL('../public/models/town-trees.glb', import.meta.url).href,
      props: new URL('../public/models/town-props.glb', import.meta.url).href,
    });
  }
}
const worldView = createWorldView(view, { kit: townKit });
const boxNpcs = createBoxNpcs(view.scene);
const tagV = new Vector3();
const tagPx = { x: 0, y: 0 };

const wod = createWod({ mode: 'A' }); // 조작 후보 A 가 기본이다
const game = {
  pull: false, // 스페이스를 누르고 있는가
  swallow: false, // 시작하려고 누른 스페이스는 놓을 때까지 입력으로 치지 않는다
  ready: false, // 모델 불러오기가 끝나야 시작할 수 있다(실패해도 끝나면 열린다)
  manual: false, // true 면 rAF 로 시간이 가지 않고 advance 로만 간다(시험, 스크린샷)
  bot: null, // 개발 훅 botAdvance 가 쓰는 봇
  keys: [], // 조작 C: 아직 코어에 넘기지 않은 새 방향키(눌린 순서)
  model: { player: null, barbell: null, rowing: null, platform: null, box: null },
  barbell: loadBarbell(safeStorage()), // 바벨 원판 구성 { barId, plates }(보여주기용, 저장한다)
  wallet: loadWallet(safeStorage()), // 원, 경험치, 레벨, 가진 옷과 입은 옷(core/economy.js, 저장한다)
  settled: false, // 끝난 판의 보상을 이미 지갑에 넣었는가(판이 끝날 때 한 번만)
  lastReward: null, // 가장 최근 판에서 받은 보상(원, 경험치, 레벨 오름)
  profile: loadProfile(safeStorage()), // 플레이어 프로필 { name, sex }(저장한다)
  lifts: loadLiftHistory(safeStorage()), // 바벨 운동의 지난 기록 [{ ex, lb, done }](추천 무게가 읽는다)
  barbellPlates: null, // createBarbellPlates 가 돌려준 3D 원판(모델이 읽힌 뒤에 생긴다)
  boxFx: null, // attachBox 가 돌려준 타이머 갱신기
  rig: null,
  scene: SCENE_WORLD, // 'world'(집, 동네를 걷는다) | 'gym'(박스 안 운동 장면)
  world: createWorld({ place: 'home' }), // 집 침대 옆에서 시작
  winput: createWorldInput(), // 월드 입력(걷는 방향키 집합과 E). 박스의 방향키 큐와 따로 둔다
  worldTime: 0, // 월드에서 지난 실제 시간(숨쉬기, 문 표시 움직임)
  box: createBoxSession(), // 박스 안 NPC 머릿속과 말 걸기 상태
  skip: createWalkSkip(), // 걷기 건너뛰기: 동네로 어느 문에서 나왔는지 기억한다
  busy: false, // 장면 전환 검은 막이 덮여 있는 동안은 월드를 멈춘다
};

// 바벨 원판 구성을 바꾼다(패널과 개발 훅이 같은 길로). 저장하고 3D 에 바로 반영한다.
function setBarbell(next) {
  game.barbell = next;
  saveBarbell(safeStorage(), next);
  draw();
}

// 프로필을 고친다(개발 훅과 나중의 화면이 같은 길로). 저장하고 새 프로필을 돌려준다.
function setProfile(patch) {
  game.profile = updateProfile(game.profile, patch);
  saveProfile(safeStorage(), game.profile);
  applyPlayerLook(); // 성별, 머리, 피부가 바뀌면 게임 안 선수에 바로 입힌다
  return game.profile;
}

// 캐릭터 만들기 화면(이름, 성별, 머리, 피부). 끝내면 setProfile 로 저장한다. 게임 안 선수에 입히는 일은 따로 이어 붙인다.
const characterCreator = createCharacterCreator({
  get: () => game.profile,
  set: setProfile,
  outfit: () => {
    const { top, bottom, shoes } = lookFrom(game.profile, game.wallet); // 미리보기에도 입은 옷을 입힌다
    return { top, bottom, shoes };
  },
});
export function openCharacterCreator() {
  characterCreator.open();
}

// 끝난 와드에서 바벨 운동 기록을 남긴다(연습과 자유 연습은 제외). 추천 무게가 다음에 읽는다.
function recordLifts() {
  const entry = liftEntryOf('deadlift', totalLb(game.barbell), wod.round);
  if (!entry) return;
  game.lifts = appendLift(game.lifts, entry);
  saveLiftHistory(safeStorage(), game.lifts);
}

// 패널이 가린 만큼 3D 장면을 밀어 빈자리 가운데에 오게 한다(카메라 구도는 그대로, 화면 안에서만 민다).
// 월드 장면에서는 쓰지 않으므로 박스를 나갈 때 0 으로 되돌린다.
let shiftKey = '';
function applySceneShift({ x, y }) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const key = `${x}|${y}|${w}|${h}`;
  if (key === shiftKey) return;
  shiftKey = key;
  if (x === 0 && y === 0) view.camera.clearViewOffset();
  else view.camera.setViewOffset(w, h, -x, -y, w, h);
  view.camera.updateProjectionMatrix();
}

// 원판 패널은 박스 장면의 와드 시작 대기에서만 보이고 바뀐다(와드 중과 결과 화면, 연습에서는 잠긴다)
const platesUi = createPlatesPanel({
  get: () => game.barbell,
  set: setBarbell,
  goals: () => goalOptions({ sex: game.profile.sex, st: wod.st, history: game.lifts }),
  active: () => game.scene === SCENE_GYM && wod.phase === 'ready' && !wod.practice && !wod.free,
});

// 이동 중 음악(월드 장면에서만 보이고, 운동 장면에 들어가면 멈춘다). 못 만들어도 게임은 그대로 돈다.
const music = await createMusic({ storage: safeStorage() }).catch(() => null);

function rawInput() {
  return game.pull && !game.swallow;
}

// 리듬(B)과 커맨드(C) 사건을 HUD 글로
function emit(events) {
  for (const e of events) {
    if (e === 'beat') hud.note(wod.rhythm.last?.kind);
    else if (e === 'locked') hud.note('locked');
    else if (e === 'miss') hud.note('miss');
    else if (e === 'cmd') hud.note(wod.cmd.last?.kind, 'C');
  }
}

// stepWod 한 번. 쌓인 방향키는 첫 조각에만 넘긴다(지금 실제 시각에 눌린 것이라 한 번만 센다).
function stepOnce(raw, dt) {
  const before = wod.phase;
  emit(stepWod(wod, raw, dt, game.keys.splice(0)));
  if (before === 'run' && wod.phase === 'done' && !wod.practice && !wod.free) recordLifts();
  settleRunIfDone();
}

// 지갑을 바꾸고 저장한다(보상, 개발 훅, 나중의 상점 화면이 같은 길로)
function setWallet(next) {
  game.wallet = next;
  saveWallet(safeStorage(), next);
  applyPlayerLook(); // 입은 옷이 바뀌면 게임 안 선수에 바로 입힌다
}

// 프로필(성별, 외모)과 지갑(입은 옷)으로 게임 안 선수의 look 을 다시 입힌다. 뼈대는 늘 같아 리그를 다시 만들 일이 없다.
function applyPlayerLook() {
  const player = game.model.player;
  if (!player) return;
  applyLook(player, lookFrom(game.profile, game.wallet));
}

// 옷장(집의 옷장 앞에서 E). 입기와 사기는 지갑을 바꾸고 저장한다.
const wardrobe = createWardrobe({
  getWallet: () => game.wallet,
  setWallet,
  getProfile: () => game.profile,
  onRecreate: () => openCharacterCreator(),
});

// 판이 끝난 순간 한 번만 결과를 지갑에 반영하고 결과 화면 한 줄에 보여 준다. 판이 다시 시작되면 표시를 비운다.
function settleRunIfDone() {
  const line = document.getElementById('res-reward');
  if (wod.phase !== 'done') {
    game.settled = false;
    if (line && line.textContent) line.textContent = '';
    return;
  }
  if (game.settled) return;
  game.settled = true;
  const summary = summarizeWod(wod);
  if (!summary) return;
  const { wallet, reward } = settleRun(game.wallet, summary);
  setWallet(wallet);
  game.lastReward = reward;
  if (line) line.textContent = rewardLine(reward);
}

// 한 걸음(실제 경과 시간은 잘게 나눠 넣는다)
function advance(sec, rawOverride = null) {
  for (const dt of splitDt(sec)) stepOnce(rawOverride ?? rawInput(), dt);
}

// 박스 장면 그리기(기존 그대로)
function drawGym() {
  const t = wod.clock.t;
  hud.update(wod, cmdTotals(wod));
  platesUi.update();
  applySceneShift(platesUi.shift());
  game.barbellPlates?.setState(game.barbell);
  // 운동 장비는 쓰는 운동에서만 보인다
  const bar = game.model.barbell?.scene;
  if (bar) bar.visible = wod.ex === 'deadlift';
  // 데드리프트는 나무 플랫폼 위에서 한다: 윗면(0.05 m)이 y=0 에 오도록 환경을 내린다
  const onPlatform = wod.ex === 'deadlift' && !!game.model.platform;
  const plat = game.model.platform?.scene;
  if (plat) plat.visible = onPlatform;
  view.env.position.y = onPlatform ? -PLATFORM_H : 0;
  const rower = game.model.rowing?.scene;
  if (rower) rower.visible = wod.ex === 'rowing'; // 로잉 포즈가 선수 발밑으로 옮겨 놓는다
  if (game.rig) {
    if (wod.ex === 'burpee') applyBurpee(game.rig, wod.burpee, { time: t });
    else if (wod.ex === 'rowing')
      applyRowing(game.rig, game.model.rowing?.scene ?? null, wod.row, { time: t });
    else
      applyDeadlift(game.rig, bar ?? null, wod.dl, {
        time: t,
        restY: barRestHeightM(game.barbell), // 작은 원판이면 바가 더 낮게 놓인다
      });
  }
  game.boxFx?.setTimer(timeLeftText(wod));
  view.renderer.render(view.scene, view.camera);
}

// NPC 머리 위 월드 좌표를 화면 픽셀로(이름표가 따라다닌다). 화면 뒤쪽이면 null.
function projectTag(id) {
  boxNpcs.tagPoint(game.box.brains, id, tagV).project(view.camera);
  if (tagV.z > 1) return null;
  tagPx.x = (tagV.x * 0.5 + 0.5) * window.innerWidth;
  tagPx.y = (-tagV.y * 0.5 + 0.5) * window.innerHeight;
  return tagPx;
}

// 월드 장면 그리기: dt 는 카메라가 따라가는 데 쓰는 실제 경과 시간(초)
function drawWorld(dt = 0) {
  if (game.busy) return; // 검은 막이 덮인 동안은 마지막 화면 그대로 둔다
  worldView.update(game.world, dt, game.worldTime, view.camera.aspect);
  worldHud.update(
    worldHudModel(game.world, game.scene, skipPlan(game.skip, game.world)),
    game.world,
    getPlace(game.world.place),
  );
  const here = inBox(game.world);
  boxNpcs.update(dt, game.box.brains, here);
  talkHud.update(game.box.talk, here, projectTag);
  view.renderer.render(view.scene, view.camera);
}

function draw(dt = 0) {
  if (game.scene === SCENE_WORLD) drawWorld(dt);
  else drawGym();
}

// ---- 장면 전환(월드와 박스) ----
// 바벨과 로잉 머신은 env 밖에 있어 월드에서는 따로 숨긴다(박스에 들어가면 drawGym 이 다시 켠다)
function hideGymProps() {
  for (const k of ['barbell', 'rowing']) {
    const m = game.model[k]?.scene;
    if (m) m.visible = false;
  }
}

// 장면 하나를 화면에 올린다. 월드 그룹은 한 번 만들어 두고 visible 만 바꾼다.
function applyScene(next) {
  game.scene = next;
  document.body.dataset.scene = next;
  music?.setScene(next);
  if (next === SCENE_WORLD) {
    applySceneShift({ x: 0, y: 0 });
    view.mode = 'world';
    view.env.visible = false; // 바닥, 박스 모델, 플랫폼, 박스 타이머와 램프(자식 조명 포함)
    for (const l of view.gymLights) l.visible = false;
    hideGymProps();
    worldView.show(game.world.place);
    view.resize();
  } else {
    worldView.hide();
    view.mode = 'gym';
    view.env.visible = true;
    for (const l of view.gymLights) l.visible = true;
    frameCamera(view.camera);
    view.camera.updateProjectionMatrix();
    view.resize();
  }
}

// 바꾸는 일(apply)을 검은 막 사이에 한다. instant 이면 바로 바꾸고 막이 걷히는 모양만 남긴다(개발 훅).
function changeView(apply, instant = false) {
  if (instant || game.busy) {
    apply();
    worldHud.flash();
    return;
  }
  game.busy = true;
  worldHud.fade(true);
  setTimeout(() => {
    apply();
    game.busy = false;
    worldHud.fade(false);
    draw();
  }, FADE_MS);
}

function enterGymScene(instant) {
  releaseAll(game.winput);
  game.pull = false;
  game.swallow = false;
  game.keys.length = 0;
  changeView(() => applyScene(SCENE_GYM), instant);
}

// 월드 사건(문 열기)을 화면에 옮긴다
function handleWorldEvents(events, instant = false) {
  noteTravel(game.skip, events);
  if (events.some((e) => e.type === 'station' && e.kind === 'wardrobe')) {
    releaseAll(game.winput);
    wardrobe.open();
  }
  const next = sceneAfterEvents(game.scene, events);
  if (next.changed) {
    enterGymScene(instant);
    return;
  }
  if (events.some((e) => e.type === 'travel')) {
    changeView(() => worldView.show(game.world.place), instant);
  }
}

// 박스에서 나가기(단추, Esc): 시작 대기나 끝난 판에서만. 나가면서 판을 처음 상태로 돌리고 동네 박스 문 앞에 선다.
function leaveGym(instant = false) {
  if (game.busy) return false;
  const r = sceneAfterLeave(game.scene, wod.phase);
  if (!r.changed) return false;
  resetWod(wod);
  game.bot = null;
  game.keys.length = 0;
  game.pull = false;
  game.swallow = false;
  arriveInBox(game.world); // 운동 장면에서 나오면 박스 안 운동 자리 앞에 선다
  finishWorkout(game.box); // 박스로 돌아왔다: 박스를 떠날 때까지 NPC 대사는 운동 후 묶음이다
  releaseAll(game.winput);
  changeView(() => applyScene(SCENE_WORLD), instant);
  return true;
}

// 걷기 건너뛰기(동네에서만): 집에서 왔으면 박스 앞, 박스에서 왔으면 집 앞으로 바로 선다. 건너뛰었으면 true.
function skipWalk(instant = false) {
  if (game.busy || game.scene !== SCENE_WORLD || !skipPlan(game.skip, game.world)) return false;
  releaseAll(game.winput);
  changeView(() => {
    applySkip(game.skip, game.world);
    worldView.show(game.world.place);
    stepBox(game.box, game.world, 1 / 60);
    draw(0);
  }, instant);
  return true;
}

worldHud.onSkip(() => skipWalk());

// 월드 한 프레임(걷기와 문 열기). dt 는 실제 경과 시간
function stepWorldFrame(dt) {
  game.worldTime += dt;
  const pressed = takeInteract(game.winput);
  if (game.busy) return;
  const interact = takeBoxTalk(game.box, game.world, pressed); // 문과 운동이 먼저, 그 밖이면 NPC 에게 말을 건다
  const events = [];
  splitDt(dt).forEach((c, i) => {
    events.push(...stepWorld(game.world, worldInputOf(game.winput, i === 0 && interact), c));
    stepBox(game.box, game.world, c);
  });
  if (events.length) handleWorldEvents(routeBoxEvents(game.world, events));
}

let last = performance.now();
function frame(now) {
  if (!game.manual) {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_SEC);
    if (game.scene === SCENE_WORLD) stepWorldFrame(dt);
    else advance(dt);
    draw(dt);
  }
  last = now;
  requestAnimationFrame(frame);
}

function restart() {
  resetWod(wod);
  game.swallow = game.pull; // 누르고 있던 스페이스로 바로 시작하지 않는다
  game.bot = null;
  game.keys.length = 0;
  draw();
}

// 연습: 옆 패널(또는 1, 2, 3 키)로 운동 하나를 점수 없이 해 본다. WOD 도중에는 안 된다.
const PRACTICE_KEY = { Digit1: 'deadlift', Digit2: 'burpee', Digit3: 'rowing' };
function practice(ex) {
  if (!startPractice(wod, ex)) return;
  game.swallow = game.pull; // 누르고 있던 스페이스는 새 운동의 첫 입력이 아니다
  game.keys.length = 0;
  draw();
}
document.getElementById('side').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  b.blur(); // 포커스가 남으면 스페이스와 방향키가 버튼에 먹힌다
  if (b.id === 'side-leave') leaveGym();
  else if (b.dataset.ex) practice(b.dataset.ex);
  else restart();
});

// 방향키 한 번을 큐에 쌓는다(조작 C 가 아닐 때 쌓인 것은 stepWod 가 무시한다)
function queueKey(code) {
  if (game.keys.length < MAX_QUEUED_KEYS) game.keys.push(code);
}

// 월드에서의 키: 방향키는 누르고 있는 동안 걷고, E 는 한 번 눌림이다.
// 운동 키(스페이스, Tab, 1 2 3, R, M)는 박스 입력으로 새지 않게 여기서 끝낸다.
function onWorldKey(e) {
  if (WALK_CODES[e.code]) {
    e.preventDefault(); // 페이지 스크롤과 포커스 이동을 막는다
    pressKey(game.winput, e.code, e.repeat);
  } else if (RUN_CODES[e.code] || e.code === 'KeyE') {
    pressKey(game.winput, e.code, e.repeat);
  } else if (e.code === 'KeyN') {
    if (!e.repeat) worldHud.toggleMap();
  } else if (e.code === SKIP_CODE) {
    if (!e.repeat) skipWalk();
  } else if (WORLD_BLOCKED_KEYS.has(e.code)) {
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  }
}

window.addEventListener('keydown', (e) => {
  if (game.scene === SCENE_WORLD) {
    onWorldKey(e);
    return;
  }
  if (e.code === 'Escape') {
    if (!e.repeat) leaveGym();
    return;
  }
  if (platesUi.handleKey(e)) return; // 원판 패널 키(방향키 좌우, Enter, Backspace, Delete, B, 4 5 6 7)
  if (ARROWS.has(e.code)) {
    e.preventDefault(); // 페이지 스크롤과 포커스 이동을 막는다
    if (!e.repeat) queueKey(e.code);
    return;
  }
  if (PRACTICE_KEY[e.code]) {
    if (!e.repeat) practice(PRACTICE_KEY[e.code]);
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    if (!game.ready) return; // 불러오는 동안은 시작할 수 없다
    if (wod.phase === 'ready' && !wod.free && !wod.practice) {
      startWod(wod);
      game.swallow = true;
    }
    game.pull = true;
  } else if (e.code === 'Tab') {
    e.preventDefault();
    if (e.repeat) return;
    setWodMode(wod, MODE_NEXT[wod.mode]);
    game.keys.length = 0; // 이전 조작에서 쌓인 방향키는 버린다
    if (game.manual) draw();
  } else if (e.code === 'KeyR') {
    if (e.repeat) return;
    restart();
  } else if (e.code === 'KeyM') {
    if (e.repeat) return;
    setMuted(!isMuted()); // 렙 외침 소리 켜고 끄기
  }
});
window.addEventListener('keyup', (e) => {
  releaseKey(game.winput, e.code);
  if (e.code === 'Space') {
    game.pull = false;
    game.swallow = false;
  }
});
// 창을 벗어나면 누른 키가 안 떼어진 채 남지 않게
function releaseEverything() {
  releaseAll(game.winput);
  game.pull = false;
  game.swallow = false;
  game.keys.length = 0;
}
window.addEventListener('blur', releaseEverything);
document.addEventListener('visibilitychange', releaseEverything);

async function boot() {
  try {
    await load();
  } finally {
    game.ready = true;
    const cta = document.getElementById('start-cta');
    if (cta) cta.textContent = '스페이스를 눌러 시작';
  }
  if (game.scene === SCENE_WORLD) hideGymProps(); // 모델이 늦게 읽혀도 월드에 장비가 비치지 않게
  // 박스 안에서는 바벨, 로잉 머신, 플랫폼을 제자리에 놓는다(바벨은 플랫폼 윗면 위)
  worldView.setGym(
    {
      barbell: game.model.barbell?.scene ?? null,
      rowing: game.model.rowing?.scene ?? null,
      platform: game.model.platform?.scene ?? null,
    },
    () => barRestHeightM(game.barbell) + PLATFORM_H,
  );
  draw();
}

async function load() {
  const url = (name) => new URL(`../public/models/${name}.glb`, import.meta.url).href;
  // 선수는 athlete.glb 를 틀로 읽어 두고 옷과 머리카락을 얹는다(render/player). 미리보기도 같은 틀을 쓴다.
  const texUrl = (name) => new URL(`../public/textures/${name}.webp`, import.meta.url).href;
  const [base, barbell, rowing, platform, box, gear, home, homeFloor, homeWall] = await Promise.all(
    [
      loadPlayerBase(url('athlete'), url('hair')),
      loadModel(url('barbell')),
      loadModel(url('rowing')),
      loadModel(url('platform')),
      loadModel(url('box')),
      loadModel(url('box-gear')),
      loadModel(url('home')),
      loadTexture(texUrl('home-floor')),
      loadTexture(texUrl('home-wall')),
    ],
  );
  worldView.setHome(home, { floor: homeFloor, wall: homeWall });
  const player = base ? createPlayer(lookFrom(game.profile, game.wallet)) : null;
  game.model.player = player;
  game.model.barbell = barbell;
  game.model.rowing = rowing;
  game.model.platform = platform;
  game.model.box = box;
  if (player) {
    view.scene.add(player.scene);
    game.rig = createRig(player.scene);
    worldView.setAthlete(player.scene, game.rig);
  }
  if (barbell) {
    view.scene.add(barbell.scene);
    // GLB 에 구워진 원판 대신 패널에서 정한 원판을 실제 모양으로 끼운다
    game.barbellPlates = createBarbellPlates(THREE, barbell.scene);
    game.barbellPlates.setState(game.barbell);
  }
  // 임시 배치: 장비를 옆에 세워 로드와 재질을 확인한다. 실제 배치는 박스 장면에서 정한다.
  if (rowing) {
    rowing.scene.position.set(-2.4, 0, -1);
    view.scene.add(rowing.scene);
  }
  if (platform) {
    platform.scene.position.set(0, 0, 0); // 선수가 서는 자리(원점). 데드리프트에서만 보인다
    view.env.add(platform.scene);
  }
  if (box) {
    // 박스 바닥이 있으니 임시 바닥은 숨겨 겹침(z-fighting)을 막는다
    view.floor.visible = false;
    game.boxFx = attachBox(box, view.env);
    // 스쿼트 랙, 플라이오 박스 같은 소품은 박스 장면과 함께 보이고 숨는다(없으면 건너뛴다)
    if (gear) box.scene.add(gear.scene);
  }
}

if (DEV) {
  // 훅: 에이전트와 시험이 같은 길로 조종한다.
  const oldHooks = {
    // 지금 운동의 코어 상태(예전 훅과 같은 모양)
    state: () => {
      const c = currentCore(wod);
      return {
        t: wod.clock.t,
        ex: wod.ex,
        phase: c.phase,
        progress: c.progress ?? c.pos ?? 0,
        reps: c.reps ?? c.strokes ?? 0,
        noReps: c.noReps ?? 0,
        distance: c.distance ?? 0,
      };
    },
    // WOD 전체 상태(점수, 시계, 체력, 리듬)
    wodState: () => {
      const sc = wodScore(wod);
      const r = wod.rhythm;
      return {
        phase: wod.phase,
        mode: wod.mode,
        ex: wod.ex,
        t: wod.clock.t,
        timeLeft: timeLeftText(wod),
        points: sc.points,
        text: sc.text,
        round: wod.round,
        reps: { ...wod.reps },
        rowM: Math.floor(
          wod.rowMeters +
            (wod.phase === 'run' && wod.ex === 'rowing' && !wod.trans ? wod.row.distance : 0),
        ),
        noRep: wod.noRepCount,
        W: wod.st.W,
        depleted: wod.st.depleted,
        rhythm: { state: r.state, unit: r.unit, fill: r.fill, last: r.last },
        cmd: { ...wod.cmd, stats: { ...wod.cmd.stats }, totals: cmdTotals(wod) },
        trans: !!wod.trans,
        modeSwitches: wod.modeSwitches,
      };
    },
    // 12분 전체가 빨리 가도록 큰 값도 받는다(잘게 나눠 돈다)
    advance: (sec) => {
      advance(sec);
      draw();
    },
    setManual: (v) => {
      game.manual = !!v;
      wod.free = game.manual && wod.phase === 'ready';
    },
    press: (down) => {
      game.pull = !!down;
      if (!down) game.swallow = false;
    },
    start: () => {
      if (wod.phase === 'ready') startWod(wod);
      wod.free = false;
      draw();
    },
    setMode: (mode) => {
      setWodMode(wod, mode);
      draw();
    },
    restart,
    practice,
    // 방향키 한 번(코드 예: 'ArrowUp'). 다음 advance 의 첫 조각에 들어간다
    pressKey: (code) => queueKey(code),
    // 봇이 sec 초 동안 대신 눌러 준다(kind: pace | spam | rush | early). 스크린샷용
    botAdvance: async (kind, sec) => {
      const bots = await import('./sim/bots.js');
      if (!game.bot || game.bot.kind !== kind || game.bot.mode !== wod.mode)
        game.bot = bots.createBot(kind, { seed: 1, mode: wod.mode });
      for (const dt of splitDt(sec)) stepOnce(game.bot.think(wod), dt);
      draw();
    },
    // 포즈 확인용: 코어를 거치지 않고 progress 를 바로 지정한다
    setProgress: (p) => {
      wod.dl.progress = p;
      draw();
    },
    // 접촉 점검용: 손, 발, 손잡이의 월드 좌표(m)
    probe: () => {
      const out = {};
      const rig = game.rig;
      const bar = game.model.barbell?.scene;
      if (!rig) return out;
      const w = (o) =>
        o
          .getWorldPosition(new Vector3())
          .toArray()
          .map((v) => +v.toFixed(3));
      for (const n of [
        'hand_l',
        'hand_r',
        'upperarm_l',
        'lowerarm_l',
        'thigh_l',
        'calf_l',
        'foot_l',
        'foot_r',
        'pelvis',
        'spine_03',
        'Head',
      ])
        out[n] = w(rig.bones[n]);
      // 로잉 머신 노드(있을 때만)
      const rower = game.model.rowing?.scene;
      for (const n of ['Seat', 'Handle', 'Chain', 'Footplate_L', 'Footplate_R']) {
        const g = rower?.getObjectByName(n);
        if (g) out[n] = w(g);
      }
      for (const n of ['Grip_L', 'Grip_R']) {
        const g = bar?.getObjectByName(n);
        if (g) out[n] = w(g);
      }
      return out;
    },
    // 재질 시험용: 캐릭터 노멀맵 세기를 바꾼다(0 이면 끈다)
    setNormalScale: (v) => {
      game.model.player?.scene.traverse((o) => {
        if (o.isMesh && o.material?.normalMap) o.material.normalScale.set(v, v);
      });
      draw();
    },
    setCamera: (x, y, z, tx, ty, tz) => {
      view.camera.position.set(x, y, z);
      view.camera.lookAt(tx, ty, tz);
      draw();
    },
    // 운동 전환과 상태 직접 지정(포즈 확인용). 코어 규칙은 거치지 않는다.
    setExercise: (name) => {
      selectExercise(wod, name);
      draw();
    },
    patchState: (patch) => {
      Object.assign(currentCore(wod), patch);
      draw();
    },
    // 바벨 원판(보여주기용): 지금 구성을 읽고 바꾼다
    barbell: () => ({ barId: game.barbell.barId, plates: [...game.barbell.plates] }),
    setBarbell: (barId, plates) => setBarbell(createBarbell({ barId, plates })),
    // 프로필(개발용): 읽고(profile) 고친다(setProfile({ name, sex })). 무게 목표의 남녀 기준이 따라 바뀐다.
    profile: () => ({ ...game.profile }),
    // 캐릭터 만들기 화면(개발용): 열고 닫고, 열려 있는지 본다
    openCreator: () => openCharacterCreator(),
    closeCreator: () => characterCreator.close(),
    creatorOpen: () => characterCreator.isOpen(),
    setProfile: (patch) => {
      setProfile(patch);
      draw();
      return { ...game.profile };
    },
    // 무게 목표 선택지와 지난 기록(개발용)
    goals: () => goalOptions({ sex: game.profile.sex, st: wod.st, history: game.lifts }),
    lifts: () => game.lifts.map((h) => ({ ...h })),
    setLoad: (loadRel) => {
      wod.loadRel = loadRel;
      wod.dl.loadRel = loadRel;
    },
    // 모델이 읽혔는지(null 이면 로드 실패)
    loaded: () => Object.fromEntries(Object.entries(game.model).map(([k, v]) => [k, !!v])),
    shot: () => canvas.toDataURL('image/png'),
  };

  // 예전 훅은 박스 장면을 조종한다: 월드에 있어도 부르면 박스로 바꾼 뒤 예전처럼 돈다(loaded 와 shot 은 그대로).
  const keepScene = new Set(['loaded', 'shot']);
  const hooks = {};
  for (const [name, fn] of Object.entries(oldHooks)) {
    hooks[name] = keepScene.has(name)
      ? fn
      : (...args) => {
          if (game.scene === SCENE_WORLD) enterGymScene(true);
          return fn(...args);
        };
  }

  const worldSummary = () => {
    const w = game.world;
    return {
      scene: game.scene,
      place: w.place,
      x: +w.x.toFixed(3),
      z: +w.z.toFixed(3),
      yaw: +w.yaw.toFixed(3),
      moving: w.moving,
      running: !!w.running,
      speed: +w.speed.toFixed(3),
      steps: +w.steps.toFixed(3),
      walkPhase: +w.walkPhase.toFixed(3),
      near: w.near ? w.near.id : null,
      prompt: w.near ? w.near.prompt : null,
      held: [...game.winput.held],
      busy: game.busy,
      talk: { near: game.box.talk.near, open: game.box.talk.open, text: game.box.talk.text },
    };
  };

  // 새 훅(월드): 에이전트와 시험이 같은 길로 조종한다.
  Object.assign(hooks, {
    world: worldSummary,
    scene: () => game.scene,
    // 방향({ up, down, left, right, run })을 sec 초 동안 누른 것처럼 걷는다. 월드에서만 돈다.
    walk: (dir, sec = 0.5) => {
      if (game.scene !== SCENE_WORLD) return worldSummary();
      game.worldTime += sec;
      const events = [];
      for (const dt of splitDt(sec)) {
        events.push(...stepWorld(game.world, dirInput(dir), dt));
        stepBox(game.box, game.world, dt);
      }
      if (events.length) handleWorldEvents(routeBoxEvents(game.world, events), true);
      draw(sec);
      return worldSummary();
    },
    // 실제 동네에서 (x, z) 로 바로 간다(개발 전용). 건물 안이면 가장 가까운 바깥으로 밀어낸다.
    teleport: (x, z) => {
      if (!DEV || game.scene !== SCENE_WORLD) return worldSummary();
      teleportWorld(game.world, x, z);
      stepBox(game.box, game.world, 0);
      draw(0);
      return worldSummary();
    },
    // 지금 이정표 값(실제 동네가 아니면 null)
    guide: () => {
      const g = guideOf(game.world);
      return g ? JSON.parse(JSON.stringify(g)) : null;
    },
    // E 한 번(문 앞이면 문이 열린다)
    interact: () => {
      if (game.scene !== SCENE_WORLD) return worldSummary();
      const interact = takeBoxTalk(game.box, game.world, true);
      const events = stepWorld(game.world, { ...dirInput({}), interact }, 1 / 60);
      stepBox(game.box, game.world, 1 / 60);
      if (events.length) handleWorldEvents(routeBoxEvents(game.world, events), true);
      draw(0);
      return worldSummary();
    },
    // 장소로 바로 간다. place 는 'home' | 'town' | 'gym'
    goto: (place, spawn) => {
      if (place === 'gym') {
        if (game.scene !== SCENE_GYM) enterGymScene(true);
        return worldSummary();
      }
      Object.assign(game.world, createWorld({ place, spawn }));
      releaseAll(game.winput);
      if (game.scene === SCENE_WORLD) worldView.show(place);
      else applyScene(SCENE_WORLD);
      worldHud.flash();
      draw(0);
      return worldSummary();
    },
    // 박스에서 나가기(단추, Esc 와 같은 규칙): 나갔으면 true
    leaveGym: () => leaveGym(true),
    // 걷기 건너뛰기(T 키와 같은 규칙): 건너뛰었으면 true
    skipWalk: () => skipWalk(true),
    skipOrigin: () => game.skip.origin,
    // 박스 안 NPC 자리와 동작(개발 전용). sec 초 흘려 보내고 싶으면 npcAdvance 를 먼저 부른다.
    npcs: () =>
      game.box.brains.list.map((n) => ({
        id: n.id,
        x: +n.x.toFixed(3),
        z: +n.z.toFixed(3),
        yaw: +n.yaw.toFixed(3),
        anim: n.anim,
        u: +n.u.toFixed(3),
      })),
    // 걷는 사람은 가만히 두고 NPC 시간만 sec 초 보낸다(박스 안에서만)
    npcAdvance: (sec) => {
      if (!inBox(game.world)) return worldSummary();
      for (const dt of splitDt(sec)) stepBox(game.box, game.world, dt);
      draw(0);
      return worldSummary();
    },
  });
  // 새 훅(지갑): 원, 경험치, 옷 상태를 보고 바꾼다. 바꾸면 저장한다.
  const walletSnapshot = () => ({
    ...game.wallet,
    owned: [...game.wallet.owned],
    equipped: { ...game.wallet.equipped },
    progress: levelProgress(game.wallet.xp),
  });
  const walletResult = (r) => {
    if (r.ok) setWallet(r.wallet);
    return { ok: r.ok, reason: r.reason ?? null, need: r.need ?? null, wallet: walletSnapshot() };
  };
  Object.assign(hooks, {
    wallet: walletSnapshot,
    lastReward: () => game.lastReward,
    walletAddYen: (amount) => {
      setWallet(addYen(game.wallet, amount));
      return walletSnapshot();
    },
    walletBuy: (id) => walletResult(purchase(game.wallet, id)),
    walletEquip: (id) => walletResult(equip(game.wallet, id)),
    walletUnequip: (slot) => walletResult(unequip(game.wallet, slot)),
    // 옷장(개발용): 열고 닫고, 열려 있는지 본다. playerLook 은 지금 선수에 입힌 look.
    openWardrobe: () => wardrobe.open(),
    closeWardrobe: () => wardrobe.close(),
    wardrobeOpen: () => wardrobe.isOpen(),
    playerLook: () => ({ ...game.model.player?.look }),
  });
  window.__wodSim = hooks;
}

applyScene(SCENE_WORLD); // 시작은 월드(집, 침대 옆)
if (!game.profile.created) openCharacterCreator(); // 처음이면 시작 전에 캐릭터부터 만든다
boot();
requestAnimationFrame(frame);
