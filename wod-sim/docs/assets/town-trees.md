# 동네 가로수 (town-trees.glb)

동네 맵의 나무는 CC0 저폴리 나무 세 종을 스크립트로 가공해 쓴다. 결과물은 `public/models/town-trees.glb` 한 개(약 857KB)이고, 같은 스크립트로 다시 굽는다.
렌더러는 이 파일을 읽어 InstancedMesh 로 그린다. 파일을 못 읽으면 예전처럼 코드로 만든 모양(`tree-geom.js`)으로 돈다.

## 출처

모두 Quaternius 가 만들고 Poly Pizza 에 올린 CC0 모델이다. 확인일은 2026-12-03.

| 쓰는 나무      | 원본 개체                      | Poly Pizza 주소                    | 라이선스 |
| -------------- | ------------------------------ | ---------------------------------- | -------- |
| 느티나무(둥근) | NormalTree_1, NormalTree_3     | https://poly.pizza/m/etFGNvsiFv    | CC0      |
| 은행나무(노랑) | BirchTree_1, BirchTree_3       | https://poly.pizza/m/R7qMWzb7nk    | CC0      |
| 소나무         | Pine_4(변형 두 개 모두)        | https://poly.pizza/m/79gmlLnweB    | CC0      |

원본 파일은 저장소에 넣지 않는다. 내려받은 폴더(`trees.glb`, `birch.glb`, `pine.glb`)를 스크립트 인자로 넘긴다.
Kenney 는 내려받기가 막혀(403) 쓰지 않았다. CC-BY 모델도 쓰지 않았다.

## 굽는 법

```bash
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_town_trees.py -- <원본 폴더> public/models/town-trees.glb
```

- Blender 5.2.2 LTS 에서 확인했다.
- 원본 폴더에는 `trees.glb`, `birch.glb`, `pine.glb` 가 있어야 한다.

## 스크립트가 하는 일

1. 나무마다 줄기와 잎을 가려내 높이를 7m 로 맞추고, 원점을 줄기 밑동에 둔다.
2. 잎은 카드(알파 잎 그림 한 장)로 다시 만든다. 단계별 삼각형 예산에 맞춰 잎 덩어리를 줄이고, 줄이는 만큼 카드를 키운다.
3. 잎 색과 줄기 색을 질감 칸 하나씩(한 가지 색)으로 모아 1024 x 256 아틀라스 한 장(webp)으로 합친다. 잎 가장자리 알파는 또렷하게 깎는다.
4. 정점 색에 잎 아래쪽을 어둡게 하는 값을 넣는다(`LEAF_BOTTOM`).
5. 개체 이름을 `<종류>_lod<단계>_v<변형>` 으로 붙여 GLB 로 내보낸다. 내보내기 품질은 88.

## 결과

| 단계(LOD) | 보이는 거리 | 삼각형(개체당) |
| --------- | ----------- | -------------- |
| 0         | 42m 안쪽    | 약 1100        |
| 1         | 42 ~ 86m    | 약 350         |
| 2         | 86m 바깥    | 104 ~ 136      |

- 단계 0 은 종류마다 변형 둘, 1과 2는 하나다. 개체는 모두 12개다.
- 옛 코드 나무는 단계 0 이 606 ~ 1286 삼각형이었다. 비슷한 예산에서 모양만 외부 모델로 바뀌었다.
- 질감은 `EXT_texture_webp` 한 장이다.

## 렌더러 연결

- `src/render/real/kit.js`: GLB 개체를 렌더러 속성(position, normal, uv, color 4칸, aBid)으로 바꾼다. 질감 u 가 0.75 이상이면 줄기 칸이라 aBid 를 -1, 나머지는 잎이라 1 로 둔다.
- `materials.js`: kit 아틀라스가 있으면 코드로 그린 나무 질감 대신 쓴다. 이때 `alphaToCoverage` 는 끈다. 켜 두면 잎 가장자리가 옅은 점선 테두리로 보여서다. 알파 테스트(0.45)만 쓴다.
- `props.js`: 나무 지오메트리를 `kit.trees.geometry(종류, 단계, 변형)` 에서 받는다. kit 이 없으면 코드로 만든 모양을 쓴다.
- `src/main.js`: 시작할 때 `loadTownKit` 으로 파일을 읽어 `createWorldView(view, { kit })` 에 넘긴다.

## 확인

- 시험: `src/render/real/kit.test.js` 가 이름 규칙, aBid, 파일 크기(1.5MB 이하), 단계별 삼각형 상한, webp 한 장을 지킨다.
- 눈으로: `PORT=<포트> node scripts/town-kit-shots.mjs <출력 폴더> [nokit]` 가 나무 줄을 심고 가까이, 중간, 멀리 장면을 찍는다. `nokit` 을 주면 옛 코드 나무로 찍는다.
