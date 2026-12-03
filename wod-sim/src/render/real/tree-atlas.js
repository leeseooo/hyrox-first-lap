// 나무 질감 그림판(아틀라스) 칸 배치. 순수 데이터라 모양 만들기(tree-geom)와 그리기(tree-texture)가 함께 쓴다.
// 가로 4칸 x 세로 2칸, 칸 하나는 256 픽셀(기준 크기 1024 x 512). 위 칸이 위쪽(캔버스 y 가 작은 쪽).

export const TREE_ATLAS_W = 1024;
export const TREE_ATLAS_H = 512;
export const TREE_CELL = 256;

// 칸 이름 -> [열, 행]
export const TREE_CELLS = {
  bark: [0, 0], // 나무껍질(가로로 이어 붙는다, 세로 줄무늬)
  zelkova: [1, 0], // 느티 잎 덩어리
  ginkgo: [2, 0], // 은행 부채잎 덩어리
  solid: [3, 0], // 한 가지 밝은 회색(먼 나무 덩어리용)
  spray: [0, 1], // 소나무 가지 한 줄(가로로 뻗는다)
  tuft: [1, 1], // 소나무 솔잎 뭉치(방사형)
};

// 칸의 uv 범위. 캔버스 텍스처는 위아래가 뒤집혀 올라가므로 v 는 아래가 0 이다. pad 는 가장자리에서 안쪽으로 들이는 비율.
export function treeCellUv(name, pad = 0.02) {
  const [c, r] = TREE_CELLS[name];
  const cw = TREE_CELL / TREE_ATLAS_W;
  const ch = TREE_CELL / TREE_ATLAS_H;
  const u0 = c * cw;
  const v1 = 1 - r * ch;
  const v0 = v1 - ch;
  const pu = cw * pad;
  const pv = ch * pad;
  return { u0: u0 + pu, u1: u0 + cw - pu, v0: v0 + pv, v1: v1 - pv };
}
