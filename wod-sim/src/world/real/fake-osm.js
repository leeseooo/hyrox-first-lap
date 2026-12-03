// 시험용 가짜 OSM 조각(Overpass `out geom tags` 모양). 실제 좌표가 아니다.
// 로컬 m 로 그림을 그리고 가짜 기준점에서 위경도로 바꿔 만든다.
//
//   z=-40  ═══ 가짜대로(secondary, 동서) ═══════════  x=-200 ~ 200
//   x=0    골목(residential, 남북) z=-40 ~ 60, 집은 (0,0)
//   x=-110 박스 건물 자리(건물 없음 -> 새로 만든다)
import { makeProjection } from './geo.js';

export const FAKE_ORIGIN = { lat: 37.5, lon: 127.0 };

export function makeFakeOsm() {
  const proj = makeProjection(FAKE_ORIGIN);
  const ll = ([x, z]) => {
    const { lat, lon } = proj.toLatLon(x, z);
    return { lat, lon };
  };
  let id = 100;
  const way = (tags, pts, close = false) => ({
    type: 'way',
    id: id++,
    tags,
    geometry: (close ? [...pts, pts[0]] : pts).map(ll),
  });
  const node = (tags, p) => ({ type: 'node', id: id++, tags, ...ll(p) });
  const rect = (cx, cz, w, d) => [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
  ];

  const elements = [
    way({ highway: 'secondary', name: '가짜대로', lanes: '4' }, [
      [-200, -40],
      [0, -40],
      [200, -40],
    ]),
    way({ highway: 'residential', name: '가짜대로1길' }, [
      [0, -40],
      [0, 10],
      [0, 60],
    ]),
    way({ highway: 'residential', name: '가짜대로2길' }, [
      [60, -40],
      [60, 60],
    ]),
    way({ highway: 'footway' }, [
      [0, 60],
      [60, 60],
    ]),
    way(
      { building: 'apartments', 'building:levels': '15', name: '가짜아파트' },
      rect(35, -75, 40, 20),
      true,
    ),
    way({ building: 'house' }, rect(15, 20, 8, 8), true),
    way({ building: 'yes', shop: 'convenience' }, rect(-30, -60, 12, 10), true),
    way({ leisure: 'park' }, rect(-120, 40, 50, 40), true),
    node({ natural: 'tree' }, [10, -30]),
    node({ highway: 'street_lamp' }, [8, -34]),
    node({ highway: 'crossing', crossing: 'traffic_signals' }, [12, -40]),
    node({ highway: 'bus_stop', name: '가짜정류장' }, [-40, -36]),
    node({ shop: 'convenience', name: '가짜편의점' }, [-30, -55]),
  ];
  const bounds = { minX: -200, maxX: 200, minZ: -120, maxZ: 120 };
  const sw = proj.toLatLon(bounds.minX, bounds.maxZ);
  const ne = proj.toLatLon(bounds.maxX, bounds.minZ);
  const gym = proj.toLatLon(-110, -33);
  const config = {
    origin: { ...FAKE_ORIGIN, label: '가짜 집' },
    gym: { lat: gym.lat, lon: gym.lon, label: '가짜 박스', estimated: true, floor: 'B1' },
    bbox: [sw.lat, sw.lon, ne.lat, ne.lon],
  };
  return { raw: { elements }, config, bounds };
}
