// 위경도 -> 로컬 m. 원점은 집 문 앞. x = 동쪽 m, z = 남쪽 m (북쪽이 -z).
// 1km 안팎의 좁은 동네라 등장방형 근사(cos(lat) 보정)면 충분하다.

const EARTH_R = 6371008.8;
const DEG = Math.PI / 180;

/** @param {{lat:number, lon:number}} origin */
export function makeProjection(origin) {
  const cosLat = Math.cos(origin.lat * DEG);
  const mx = EARTH_R * DEG * cosLat; // 경도 1도당 m
  const mz = EARTH_R * DEG; // 위도 1도당 m
  return {
    /** @returns {[number, number]} */
    toLocal(lat, lon) {
      return [(lon - origin.lon) * mx, -(lat - origin.lat) * mz];
    },
    toLatLon(x, z) {
      return { lat: origin.lat - z / mz, lon: origin.lon + x / mx };
    },
  };
}

export const round2 = (v) => Math.round(v * 100) / 100;
