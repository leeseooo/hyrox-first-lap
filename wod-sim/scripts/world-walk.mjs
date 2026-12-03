// 월드 걷기 봇: 길찾기 봇이 방향키 입력만으로 stepWorld 를 돌려 집 침대에서 박스 문까지, 다시 침대까지 걷는다.
// 걸린 시뮬레이션 초와 걸은 거리를 찍는다. 성공 기준: 동네 구간 도보 25~60초.
// 사용: node wod-sim/scripts/world-walk.mjs
import process from 'node:process';
import { findPath } from '../src/world/pathfind.js';
import { PLACES } from '../src/world/map.js';
import { arriveFromGym, createWorld, stepWorld } from '../src/world/world.js';

const DT = 1 / 60;
const MAX_SEC = 200;
const NONE = { up: false, down: false, left: false, right: false, interact: false };
const BOT_R = 0.36; // 길 계획용 반지름. 실제(0.3)보다 크게 잡아 벽에 안 비비게 한다
const ARRIVE = 0.1; // 구간 끝점에 이 거리 안이면 다음 구간으로(DEAD 의 대각선 길이보다 커야 갇히지 않는다)
const DEAD = 0.05; // 축마다 이보다 가까우면 그 방향키는 떼어 둔다

const doorOf = (placeId, id) => PLACES[placeId].doors.find((d) => d.id === id);

// 시뮬레이션 시계와 걸은 거리를 같이 들고 다닌다
function createBot(w) {
  return { w, sec: 0, events: [] };
}

function tick(bot, input) {
  bot.events.push(...stepWorld(bot.w, input, DT));
  bot.sec += DT;
}

// 한 점(또는 문)까지 걷는다. 도착하면 true, 시간 안에 못 가면 false.
// door 가 있으면 그 문에 닿는 순간 멈추고, point 만 있으면 goalRadius 안에 들어올 때 멈춘다.
function walkTo(bot, { door, point, goalRadius }) {
  const w = bot.w;
  const goal = door ?? point;
  const path = findPath(w.place, { x: w.x, z: w.z }, goal, {
    r: BOT_R,
    goalRadius: door ? door.r * 0.8 : goalRadius,
  });
  if (!path) return false;
  const arrived = () =>
    door ? w.near?.id === door.id : Math.hypot(w.x - goal.x, w.z - goal.z) <= goalRadius;
  let k = 1;
  const t0 = bot.sec;
  while (!arrived()) {
    if (bot.sec - t0 > MAX_SEC) return false;
    while (
      k < path.points.length &&
      Math.hypot(path.points[k].x - w.x, path.points[k].z - w.z) < ARRIVE
    )
      k += 1;
    if (k >= path.points.length) {
      // 길 끝인데 아직 안 닿았다: 목표 쪽으로 마저 걷는다
      path.points.push({ x: goal.x, z: goal.z });
    }
    const t = path.points[k];
    const dx = t.x - w.x;
    const dz = t.z - w.z;
    tick(bot, {
      ...NONE,
      left: dx < -DEAD,
      right: dx > DEAD,
      up: dz < -DEAD,
      down: dz > DEAD,
    });
  }
  return true;
}

function pressE(bot) {
  tick(bot, { ...NONE, interact: true });
}

const fmt = (n) => n.toFixed(1);
const results = [];
function report(name, sec, meters, ok) {
  results.push(ok);
  console.log(
    `${name.padEnd(28)} ${fmt(sec).padStart(6)} 초  ${fmt(meters).padStart(6)} m  ${ok ? 'OK' : '실패'}`,
  );
}

// 한 구간을 재서 찍는다
function leg(bot, name, run, okRange) {
  const s0 = bot.sec;
  const m0 = bot.w.steps;
  const ok = run();
  const sec = bot.sec - s0;
  report(name, sec, bot.w.steps - m0, ok && (!okRange || (sec >= okRange[0] && sec <= okRange[1])));
  return ok;
}

console.log('가는 길: 집 침대 옆 -> 현관 -> 동네 -> 박스 문');
const go = createBot(createWorld({ place: 'home' }));
const homeDoor = doorOf('home', 'home-door');
leg(go, '집 안(침대 옆 -> 현관문)', () => walkTo(go, { door: homeDoor }));
pressE(go);
const left = go.events.some((e) => e.type === 'travel' && e.to === 'town');
const gymDoor = doorOf('town', 'town-gym-door');
const okGo = leg(
  go,
  '동네(집 문 앞 -> 박스 문)',
  () => left && walkTo(go, { door: gymDoor }),
  [25, 60],
);
pressE(go);
const entered = go.events.some((e) => e.type === 'enterGym');
console.log(
  `박스 입장 사건: ${entered ? '나옴' : '안 나옴'}  총 ${fmt(go.sec)} 초  ${fmt(go.w.steps)} m`,
);
results.push(entered);

console.log('\n오는 길: 박스 문 -> 동네 -> 집 현관 -> 침대 옆');
const back = createBot(createWorld({ place: 'town', spawn: 'gym-door' }));
arriveFromGym(back.w);
const townHome = doorOf('town', 'town-home-door');
const okBack = leg(
  back,
  '동네(박스 문 앞 -> 집 문)',
  () => walkTo(back, { door: townHome }),
  [25, 60],
);
pressE(back);
const entered2 = back.events.some((e) => e.type === 'travel' && e.to === 'home');
results.push(entered2);
const bed = PLACES.home.spawns.bed;
leg(back, '집 안(현관 -> 침대 옆)', () => walkTo(back, { point: bed, goalRadius: 0.5 }));
console.log(
  `총 ${fmt(back.sec)} 초  ${fmt(back.w.steps)} m  침대까지 남은 거리 ${fmt(Math.hypot(back.w.x - bed.x, back.w.z - bed.z))} m`,
);

const pass = results.every(Boolean) && okGo && okBack;
console.log(`\n성공 기준(동네 구간 도보 25~60초, 문 이동 사건): ${pass ? '통과' : '실패'}`);
if (!pass) process.exitCode = 1;
