// OSM 원본(local/osm-raw.json) -> 게임용 동네 데이터(local/town-data.json) + 확인용 지도(local/town-map.svg).
// 개인 위치 정보가 든 local/ 은 git 에 올리지 않는다. 사용: node wod-sim/scripts/build-town-data.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { buildTown, serializeTown, WALK_SPEED } from '../src/world/real/build.js';
import { validateTown } from '../src/world/real/validate.js';
import { renderTownSvg } from './town-svg.mjs';

const local = (name) => new URL(`../local/${name}`, import.meta.url);

const raw = JSON.parse(readFileSync(local('osm-raw.json'), 'utf8'));
const config = JSON.parse(readFileSync(local('route.config.json'), 'utf8'));

const { town, stats } = buildTown(raw, config);
writeFileSync(local('town-data.json'), serializeTown(town));
writeFileSync(local('town-map.svg'), renderTownSvg(town));

const check = validateTown(town);
const sec = Math.round(stats.walkSeconds);
console.log(
  `도로 ${stats.roads}개, 건물 osm ${stats.osmBuildings} + infill ${stats.infillBuildings}`,
);
console.log(
  `경로 ${Math.round(stats.routeLength)} m, 걷는 시간 ${sec}초(${WALK_SPEED} m/s), 점 ${town.route.pts.length}개`,
);
console.log(
  `박스 건물: ${stats.gymBuildingMapped}, 가로수 포함 나무 ${stats.trees}, 가로등 ${stats.lamps}`,
);
console.log(
  `건널목 ${stats.crossings}, 정류장 ${town.busStops.length}, 가게 ${town.pois.length}, 도로명판 ${town.streetSigns.length}`,
);
if (stats.junctionsFixed) console.log(`끊긴 T 자 이음 ${stats.junctionsFixed}곳을 이었다`);
console.log('안내:');
for (const s of town.route.steps) console.log(`  - ${s.text}`);
console.log(
  `검사: infill 끼리 겹침 ${check.infillOverlaps}, infill 과 osm 겹침 ${check.osmInfillOverlaps}, ` +
    `차도 위 건물 infill ${check.onRoad.infill} / osm ${check.onRoad.osm}, 경로가 건물 안 ${check.routeInBuilding}, ` +
    `경로 처음 집과 ${check.startOff?.toFixed(1)} m, 끝 박스 문과 ${check.endOff?.toFixed(1)} m`,
);
for (const w of stats.warnings) console.warn(`경고: ${w}`);
if (stats.routeError) process.exitCode = 1;
