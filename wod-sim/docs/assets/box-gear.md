# 박스 운동 소품 (box-gear.glb)

박스(체육관) 장면의 스쿼트 랙, 플라이오 박스 둘, 벤치, 월볼, 타이어, 덤벨 둘은 CC0 원본을 스크립트로 가공한 `public/models/box-gear.glb` 한 개(약 190 KB)다. 박스 장면(`box.glb`)의 자식으로 붙어 같이 보이고 숨는다(`src/main.js` 의 `load()`). 모양은 원본 그대로이고 색과 자리와 크기만 정했다.

## 출처

| 소품                                 | 원본 이름                      | 만든 사람    | 주소                                               | 라이선스 | 확인일     |
| ------------------------------------ | ------------------------------ | ------------ | -------------------------------------------------- | -------- | ---------- |
| 스쿼트 랙, 플라이오 박스, 벤치, 월볼 | Polytoon Gym(`Squat_Station`, `Plyo Box`, `Bench`, `Ball`) | comphonia | https://comphonia.itch.io/unity-asset-polytoon-gym | CC0      | 2026-12-03 |
| 타이어                               | Tires                          | Quaternius   | https://poly.pizza/m/mmq7GmG1AK                    | CC0 1.0  | 2026-12-03 |
| 덤벨                                 | Dumbbell                       | CreativeTrio | https://poly.pizza/m/PW9q10xh5g                    | CC0 1.0  | 2026-12-03 |

- Polytoon 은 itch 페이지에 "NOW FREE UNDER CC0" 라고 적혀 있다. 내려받으려면 이름 값 0 으로 받는다(다운로드 키가 필요하다).
- Poly Pizza 는 모델 페이지의 `Licence` 값이 `CC0 1.0` 이다.
- 원본(FBX, glb, 색표 그림)은 저장소에 넣지 않는다. 저장소 밖 새 폴더에 풀고 그 안의 스크립트는 실행하지 않는다.

## 실행 방법

```bash
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_box_gear.py -- \
  <Polytoon FBX 폴더> <Polytoon 색표 그림 png> <Poly Pizza glb 폴더> public/models/box-gear.glb
```

- Poly Pizza 폴더에는 `mmq7GmG1AK.glb`(타이어)와 `PW9q10xh5g.glb`(덤벨)를 둔다.
- Blender 5.2.2 LTS 에서 확인했다.

## 스크립트가 하는 일

1. 소품마다 원본을 가져와 변환을 굽고, 바닥 가운데를 원점으로 옮긴 뒤 한 축 길이를 맞춘다(스쿼트 랙 높이 2.5 m, 플라이오 박스 높이 0.6 m와 0.5 m, 벤치 길이 1.5 m, 월볼 지름 0.34 m, 타이어 폭 1.1 m, 덤벨 길이 0.4 m).
2. 자리와 방향을 준다. 게임 좌표 위가 -z 라서 Blender 의 y 는 -z 다. 자리를 바꾸면 `src/world/box-place.js` 의 충돌 상자도 같이 옮긴다.
3. Polytoon 은 색을 재질이 아니라 색표 그림의 UV 위치로 고른다. 면마다 그 자리의 밝기를 읽어 어두움, 중간, 밝음 세 칸으로 나누고 우리 재질(`GearRed`, `GearSteel`, `GearYellow`, `GearBlack`, `GearPad`, `GearPly`, `GearBall`)에 짝지었다. 색표 그림은 GLB 에 들어가지 않는다.
4. 타이어와 덤벨은 원본 재질을 그대로 쓴다.
5. GLB 로 내보낸다. 텍스처가 없어서 크기가 작다.

## 한계

- Polytoon 은 삼각형이 적은(30에서 270개) 단순한 모양이라 가까이서 보면 각져 보인다. 박스 장면 카메라는 멀어서 걸리지 않는다.
- 소품은 장식과 충돌 상자만 있고 운동 규칙과는 이어지지 않는다.
