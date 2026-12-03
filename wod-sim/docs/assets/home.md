# 집 안 가구 (home.glb)와 바닥 벽 질감

집 안의 침대, 소파, 주방, 서랍장, 화분 같은 가구는 Kenney Furniture Kit(CC0)에서 골라 `public/models/home.glb` 한 개로 굽는다. 바닥과 벽 질감은 Poly Haven(CC0) 두 장이다. 벽, 창틀, 문, 포스터, 요가 매트는 코드(`src/render/home.js`)가 만든 그대로다.

## 출처

| 에셋 | 출처 | 라이선스 | 확인일 |
| ---- | ---- | -------- | ------ |
| Furniture Kit(Kenney, OBJ 모델 묶음) | https://opengameart.org/content/furniture-kit (Kenney 공식 사이트가 자동 내려받기를 막아 OpenGameArt 의 같은 묶음을 받았다. 묶음 안 License.txt 에도 CC0 라고 적혀 있다) | CC0 (https://creativecommons.org/publicdomain/zero/1.0/) | 2026-12-03 |
| Wooden Floor 01(Charlotte Baglioni, Rico Cilliers) | https://polyhaven.com/a/wooden_floor_01 | CC0 (https://polyhaven.com/license) | 2026-12-03 |
| Plastered Wall 02(Charlotte Baglioni) | https://polyhaven.com/a/plastered_wall_02 | CC0 (https://polyhaven.com/license) | 2026-12-03 |

## 쓴 모델

| 노드 이름 | 원본 파일 | 비고 |
| --------- | --------- | ---- |
| Bed | bedDouble | 이불 색을 청록으로 바꿨다 |
| Sofa | loungeSofa | 천 색을 파랑으로 바꾸고 1.05 배 키웠다 |
| Fridge, KitchenCabinet, KitchenSink, KitchenStove | kitchenFridge, kitchenCabinet, kitchenSink, kitchenStoveElectric | 코드가 동쪽 벽에 한 줄로 세운다 |
| Dresser | cabinetTelevision | 옷장 자리에 서는 낮은 서랍장이다(0.95 배) |
| TableLamp, Books | lampRoundTable, books | 서랍장 위 |
| Pillow | pillow | 소파 위, 색을 노랑으로 바꿨다 |
| Rug | rugRectangle | 1 x 1 m 로 맞췄다. 거실과 현관 두 곳에 크기와 색을 바꿔 놓는다 |
| Plant, CoatRack | pottedPlant(0.85 배), coatRackStanding | |

- 크기와 자리는 `src/world/map.js` 의 충돌 상자에서 읽는다. 상자 뒷면이 가구 뒷면이다.
- 결과물은 약 143 KB, 삼각형은 합쳐서 약 1,900 개다. 텍스처는 쓰지 않고 색 재질만 쓴다.

## 굽는 방법

```bash
# Furniture Kit 압축을 저장소 밖 빈 폴더에 풀고, 그 안의 Models 폴더를 --src 로 준다.
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/build_home.py -- \
  --src <풀어 둔 폴더>/Models --out public/models/home.glb
```

- 원본의 Y 위, 단위 0.2 m 를 미터로 바꾸고, 노드마다 원점을 바닥에 둔다(벽에 붙는 가구는 뒷면 가운데, 나머지는 발자국 가운데). 앞면은 +Z 다.
- 원본 mtl 색은 sRGB 라서 선형으로 바꿔 재질을 만든다. 같은 색은 한 재질로 합친다.
- Blender 5.2.2 LTS 에서 확인했다.

## 질감 만드는 방법

두 장 모두 Poly Haven 의 1k 색 이미지(jpg)를 받아 아래처럼 줄이고 밝힌 뒤 WEBP 로 저장했다.

| 파일 | 원본 | 크기 | 밝기 |
| ---- | ---- | ---- | ---- |
| `public/textures/home-floor.webp` | wooden_floor_01 diffuse 1k | 1024 x 1024 | 1.1 배 |
| `public/textures/home-wall.webp` | plastered_wall_02 diffuse 1k | 512 x 512 | 1.22 배 |

- 바닥은 1.7 m 에 한 번, 벽은 2 m 에 한 번 반복한다(`src/render/home.js` 의 `FLOOR_TILE`, `WALL_TILE`).
- 질감 파일을 못 읽으면 색과 캔버스로 그린 임시 바닥이 그대로 보인다.
