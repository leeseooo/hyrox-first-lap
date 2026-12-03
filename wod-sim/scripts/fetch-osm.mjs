// local/route.config.json 의 bbox 안 OSM 데이터를 Overpass 로 받아 local/osm-raw.json 에 쓴다.
// 사용: node wod-sim/scripts/fetch-osm.mjs   (한 번 받아 두면 build-town-data.mjs 는 네트워크가 필요 없다)
// 개인 정보를 보내지 않는다. 박스 범위와 일반적인 User-Agent 만 간다.
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const USER_AGENT = 'wod-sim-map-prototype/0.1';
const TRIES_PER_MIRROR = 2;

const local = (name) => new URL(`../local/${name}`, import.meta.url);

/** bbox 는 [남, 서, 북, 동]. 길, 건물, 구역, 가로수, 가로등, 가게, 정류장 등을 geometry 와 함께 받는다. */
export function buildQuery(bbox) {
  const b = bbox.join(',');
  return `[out:json][timeout:90];
(
  way["highway"](${b});
  way["building"](${b});
  way["landuse"](${b});
  way["leisure"~"park|garden|playground"](${b});
  way["natural"~"wood|water"](${b});
  way["amenity"="parking"](${b});
  way["railway"](${b});
  node["natural"="tree"](${b});
  node["highway"~"street_lamp|bus_stop|crossing|traffic_signals"](${b});
  node["amenity"](${b});
  node["shop"](${b});
  node["public_transport"](${b});
);
out geom tags;`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchOnce(url, query) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json.elements)) throw new Error('elements 가 없다');
  return json;
}

async function main() {
  const config = JSON.parse(readFileSync(local('route.config.json'), 'utf8'));
  if (!Array.isArray(config.bbox) || config.bbox.length !== 4) {
    throw new Error('route.config.json 에 bbox [남, 서, 북, 동] 이 필요하다');
  }
  const query = buildQuery(config.bbox);
  let lastError = null;
  for (const url of MIRRORS) {
    for (let i = 0; i < TRIES_PER_MIRROR; i++) {
      try {
        const json = await fetchOnce(url, query);
        writeFileSync(local('osm-raw.json'), JSON.stringify(json));
        console.log(`받음: 요소 ${json.elements.length}개 (${new URL(url).host})`);
        return;
      } catch (err) {
        lastError = err;
        console.warn(`실패(${new URL(url).host}, ${i + 1}번째): ${err.message}`);
        await sleep(2000 * (i + 1));
      }
    }
  }
  throw new Error(`모든 미러가 실패했다: ${lastError?.message}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
