# 머리카락 (hair.glb)

머리카락은 선수 캐릭터와 같은 팩에서 가져온 CC0 머리 메시를 Blender 로 가공해 쓴다. 결과물은 `public/models/hair.glb` 한 개(약 660 KB)이고, 같은 스크립트로 다시 굽는다. 코드로 머리를 만들지 않는다.

## 출처

| 항목        | 내용                                                                                                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 이름        | Universal Base Characters, 무료 Standard 판 (선수 캐릭터와 같은 팩)                                                                                                                                                           |
| 만든 사람   | Quaternius                                                                                                                                                                                                                    |
| 주소        | https://quaternius.com/packs/universalbasecharacters.html (itch.io 무료 내려받기)                                                                                                                                             |
| 라이선스    | CC0 (팩의 `License_Standard.txt`)                                                                                                                                                                                             |
| 확인일      | 2026-12-03                                                                                                                                                                                                                    |
| 사용한 파일 | `Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)` 폴더의 `Hair_Buzzed`, `Hair_SimpleParted`, `Hair_Long`, `Hair_Buns`, `Eyebrows_Regular`(각 `.gltf`와 `.bin`), 텍스처 `T_Hair_1_BaseColor.png`, `T_Hair_2_BaseColor.png` |

원본 팩은 저장소에 넣지 않는다. 내려받아 압축을 푼 폴더 경로를 스크립트 인자로 넘긴다.

## 실행 방법

```bash
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_hair.py -- \
  "<압축 푼 폴더>/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)" public/models/hair.glb
```

Blender 5.2.2 에서 확인했다.

## 머리 모양과 원본

| 머리 모양 | 원본 메시           | 텍스처 재질 | 손본 것                                                          |
| --------- | ------------------- | ----------- | ---------------------------------------------------------------- |
| `buzz`    | `Hair_Buzzed`       | Hair1       | 없음                                                             |
| `short`   | `Hair_SimpleParted` | Hair1       | 없음                                                             |
| `bob`     | `Hair_Long`         | Hair2       | 위로 옮김(FEMALE_FIT), 턱 높이(월드 y 1.62 m)에서 아래를 잘라 냄 |
| `long`    | `Hair_Long`         | Hair2       | 위로 옮김                                                        |
| `buns`    | `Hair_Buns`         | Hair2       | 위로 옮김                                                        |
| `none`    | 없음                | Hair1       | 눈썹만 남김                                                      |

- 노드 이름은 `Hair_<머리 모양>` 이다. 코드의 `HAIR_STYLES`(`src/render/player/look.js`)와 같아야 하고, `hair-asset.test.js` 가 이를 확인한다.
- `Long`, `Buns` 는 여자 머리 높이에 맞춰져 있다. 선수는 남자 몸 하나로 쓰므로 `Buzzed` 와 `BuzzedFemale` 의 높이 차이에서 잰 0.043 m 를 위로 올린다(`FEMALE_FIT`).
- 단발은 원본에 없어서 `Long` 을 평면으로 잘라 만든다. 자른 단면은 양면 재질이라 속이 비어 보이지 않는다. 끝이 뭉툭한 것이 한계다.
- 모든 머리 모양에 `Eyebrows_Regular` 를 합친다. 그래서 머리 모양 하나가 메시 하나, 재질 하나(드로우콜 하나)다.

## 스크립트가 하는 일

1. 장면을 비운다.
2. 원본 gltf 를 하나씩 가져온다. 가져온 메시는 몸이 묶이는 자세(T 포즈)의 월드 위치에 있다. 아마추어는 버리고 그 위치를 메시 꼭짓점에 굽는다(스키닝이 없는 단단한 메시가 된다).
3. 위 표대로 옮기고 자르고, 눈썹과 합친다.
4. 텍스처를 회색 줄기 무늬로 바꾼다. 머리색은 코드가 재질 색(`material.color`)을 곱해 낸다. 어두워지지 않게 평균 밝기를 0.88 로 끌어올리고, 파랗게 치우친 색은 회색으로 만든다(`TEX_MEAN`). 1024x1024 로 줄이고 노멀 맵은 쓰지 않는다.
5. 쓰지 않는 UV 층과 꼭짓점 색을 지운다.
6. GLB 로 내보낸다. 이미지는 `WEBP`(품질 85)라서 `EXT_texture_webp` 가 들어간다. 스킨, 애니메이션, 카메라, 조명은 넣지 않는다.

## 코드에서 붙이는 방법

`src/render/player/index.js` 가 `hair.glb` 를 한 번 읽어 둔다(`loadPlayerBase`).

1. 꼭짓점은 몸이 묶이는 자세의 월드 좌표다. 머리 뼈의 `boneInverses`(선수 몸의 스켈레톤)를 곱해 머리 뼈 로컬로 옮긴다. 위치에는 행렬 전체를, 법선에는 회전 부분만 쓴다.
2. 머리 모양마다 한 번만 변환해 지오메트리를 캐시한다.
3. 선수를 만들 때 `Hair_<style>` 지오메트리로 메시를 만들어 `player.bones.Head` 의 자식으로 붙인다. 머리 뼈를 따라 움직이므로 어떤 자세에서도 머리에서 떨어지지 않는다.
4. 재질은 선수마다 따로 만든다(`MeshStandardMaterial`, 양면). 텍스처는 같은 것을 공유하고 `color` 만 바꿔 머리색을 낸다.

## 한계

- 회색 텍스처에 색을 곱하는 방식이라 아주 밝은 금발은 줄기 결이 흐릿해진다.
- 곱슬머리, 포니테일, 수염은 없다.
- 단발은 자른 면이 뭉툭하다.
