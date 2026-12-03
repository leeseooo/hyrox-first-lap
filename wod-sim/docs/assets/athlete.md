# 운동선수 캐릭터 (athlete.glb)

사람 캐릭터는 CC0 리그드 모델 하나를 스크립트로 가공해 쓴다. 결과물은 `public/models/athlete.glb` 한 개이고, 같은 스크립트로 다시 굽는다.

## 출처

| 항목        | 내용                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 이름        | Universal Base Characters, 무료 Standard 판                                                                                                  |
| 만든 사람   | Quaternius                                                                                                                                   |
| 주소        | https://quaternius.com/packs/universalbasecharacters.html                                                                                    |
| 라이선스    | CC0                                                                                                                                          |
| 확인일      | 2026-12-01                                                                                                                                   |
| 사용한 파일 | `Superhero_Male_FullBody.gltf`(Godot - UE 폴더), 같은 폴더의 `.bin`, `T_Superhero_Male_Dark.png`, `T_Superhero_Male_Normal.png`, `T_Superhero_Male_Roughness.png`, `T_Eye_Brown.png` |

원본 팩은 저장소에 넣지 않는다. 내려받아 압축을 푼 폴더 경로를 스크립트 인자로 넘긴다.

## 실행 방법

```bash
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_athlete.py -- <입력 gltf> <출력 glb>
# 예
/opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_athlete.py -- \
  "<압축 푼 폴더>/Base Characters/Godot - UE/Superhero_Male_FullBody.gltf" public/models/athlete.glb
```

- Blender 5.2.2 LTS 에서 확인했다.
- 가져올 때 `Missing image file ... T_Hair_1_Normal_png.png`, `T_Eye_Normal_png.png` 오류 두 줄이 나온다. 원본 gltf 가 가리키는 파일이 팩에 없어서이고, 두 이미지는 어차피 쓰지 않으므로 무시해도 된다.

## 스크립트가 하는 일

1. 장면을 비우고 gltf 를 가져온다.
2. 몸(`SuperHero_Male`)과 눈(`Eyes`)과 아마추어만 남긴다. 눈썹은 머리카락 재질을 써서 뺐고, 가져오기가 만드는 기본 큐브와 뼈 표시용 도형도 지운다. 그래서 캐릭터는 머리카락이 없는 민머리다.
3. 이름을 정한다: 아마추어 `Armature`, 메시 `Body`와 `Eyes`, 재질도 `Body`와 `Eyes`.
4. 팔을 길게 만든다(아래 「팔 길이」). `ARM_LENGTH_SCALE = 1.133`.
5. 몸 텍스처 3장(basecolor, normal, roughness)을 2048에서 1024로 줄인다. 눈은 basecolor 한 장(256)만 쓴다.
6. 몸 재질의 금속성을 0 으로 고정한다. 원본 roughness 텍스처는 B 채널이 전부 255 라서 그대로 쓰면 three.js 에서 피부가 금속으로 보인다.
7. 쓰지 않는 UV 층(TEXCOORD_1 이후)과 꼭짓점 색을 지운다.
8. GLB 로 내보낸다. 이미지는 `export_image_format='WEBP'`(품질 85)라서 `EXT_texture_webp` 가 들어간다. 애니메이션, 카메라, 조명은 넣지 않는다.

## 결과 수치

아래는 출력 GLB 를 다시 읽어 잰 값이다.

| 항목             | 값                                                                           |
| ---------------- | ---------------------------------------------------------------------------- |
| 파일 크기        | 668,376 바이트(약 653 KB). 목표 1.5 MB 이하                                  |
| 삼각형           | 13,334(Body 12,566, Eyes 768)                                                |
| 꼭짓점           | 7,839(Body 7,283, Eyes 556)                                                  |
| 뼈               | 65개(스킨 하나, joints 65)                                                   |
| 재질             | 2개(Body, Eyes)                                                              |
| 텍스처           | WebP 4장. Body basecolor 1024x1024 약 23 KB, normal 1024x1024 약 61 KB, roughness 1024x1024 약 67 KB, Eyes basecolor 256x256 약 2 KB |
| 정점 속성        | POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0                            |
| 확장             | `EXT_texture_webp`(extensionsUsed 와 extensionsRequired 둘 다)               |
| 신장             | 몸 메시 y 범위 -0.0095 에서 1.8101, 약 1.82 m                                |
| 팔 길이          | 어깨(`upperarm`)에서 손목(`hand`)까지 0.560 m(위팔 0.2845, 아래팔 0.276). 손목에서 가운뎃손가락 끝까지 0.214 m. 양팔을 벌린 몸 메시 폭은 x -0.995 에서 0.995 |
| 단위, 방향       | 미터, Y 위, 캐릭터는 +Z 를 본다. 캐릭터의 왼쪽이 +X                         |
| 기본 자세        | 팔을 양옆으로 벌린 T포즈. 발바닥이 y=0 보다 약 1 cm 아래로 나온다           |

- 머티리얼의 metallicRoughnessTexture 는 G 채널이 roughness, B 채널이 0(metallic)이다. AO 는 넣지 않았다.
- Eyes 재질은 roughness 0.345 상수, 텍스처는 basecolor 뿐이다.
- 3장 규격(ORM)으로 합치는 일은 하지 않았다. 원본이 가진 텍스처만 줄여서 썼다.

## 팔 길이

원본은 어깨에서 손목까지 0.4945 m 였다. 키 1.82 m 에 비해 짧아 바벨과 범퍼 플레이트를 잡는 자세에서 상체가 지나치게 눕는다. 그래서 위팔과 아래팔을 1.133배(약 13%)로 늘려 0.560 m 로 만들었다.

- 늘리는 법: Blender 포즈 모드에서 `upperarm_l/r`, `lowerarm_l/r` 의 Y 스케일만 1.133 으로 준다. `lowerarm`과 `hand` 는 스케일 상속을 꺼서 손과 손가락이 같이 늘어나지 않게 한다.
- 늘어난 모양을 메시에 굽고(Armature 모디파이어 적용), 포즈를 휴식 포즈로 적용한 뒤(`pose.armature_apply`), 모디파이어를 다시 단다.
- 굵기(X, Z)는 그대로다. 손은 그대로 0.214 m 이고 손가락 뼈 크기도 같다.
- 바뀐 것: `lowerarm_*`, `hand_*` 노드의 translation 길이(0.2511 에서 0.2845, 0.2436 에서 0.2760). 이름, 계층, 65개 뼈, 모든 뼈의 휴식 회전(차이 1e-6 이하), 노드 scale(1)은 그대로이고, 아래 축 규약도 그대로다.
- 눈으로 확인: 어깨 이음부, 팔꿈치, 손목에서 찢어지거나 뭉개진 곳이 없다(휴식 자세 정면과 위에서 본 팔, 팔을 앞과 위로 들고 팔꿈치를 접은 자세). 팔을 머리 위로 올린 자세의 어깨 변형은 원본과 같은 정도다.
- 배율을 바꾸려면 `scripts/blender/prep_athlete.py` 의 `ARM_LENGTH_SCALE` 을 고치고 다시 굽는다.

## 노드 구조

```
Armature            (변환 없음, 단위 행렬)
  Body              (스킨)
  Eyes              (스킨)
  root              (회전 x축 -90도)
    pelvis
      spine_01 > spine_02 > spine_03
        neck_01 > Head
        clavicle_l > upperarm_l > lowerarm_l > hand_l > 손가락
        clavicle_r > ... (오른쪽도 같다)
      thigh_l > calf_l > foot_l > ball_l > ball_leaf_l
      thigh_r > ... (오른쪽도 같다)
```

## 뼈 이름 규약

언리얼 마네킹 계열 이름이다. 뼈는 65개이고 대소문자를 지켜야 한다(`Head`만 대문자 H).

| 부위     | 이름                                                                                      |
| -------- | ----------------------------------------------------------------------------------------- |
| 중심     | `root`, `pelvis`                                                                          |
| 척추     | `spine_01`, `spine_02`, `spine_03`                                                        |
| 목, 머리 | `neck_01`, `Head`                                                                         |
| 어깨     | `clavicle_l`, `clavicle_r`                                                                |
| 팔       | `upperarm_l`, `lowerarm_l`, `hand_l` (오른쪽은 `_r`)                                      |
| 손가락   | `thumb`, `index`, `middle`, `ring`, `pinky` 각각 `_01`, `_02`, `_03`, `_04_leaf` 에 `_l` 또는 `_r` (예: `index_02_l`, `thumb_04_leaf_r`) |
| 다리     | `thigh_l`, `calf_l`, `foot_l`, `ball_l`, `ball_leaf_l` (오른쪽은 `_r`)                    |

- 개수: 중심 7개(`root`, `pelvis`, `spine_01~03`, `neck_01`, `Head`)와 한쪽 29개(어깨와 팔 4개, 손가락 20개, 다리 5개)를 양쪽에 더해 65개다.
- `_leaf` 뼈(손가락 끝 5개, 발끝 1개, 양쪽 합쳐 12개)는 끝 표시용이라 메시에 영향이 거의 없고 돌릴 일이 없다.

## 기본 자세의 로컬 축 방향

다음 작업자가 three.js 코드로 포즈를 줄 때 쓰는 값이다. 아래 방향은 모두 GLB 노드 좌표(Y 위, 캐릭터가 +Z 를 봄, 캐릭터의 왼쪽이 +X)에서 잰 것이다. 확인은 두 가지로 했다.

- 뼈 하나를 로컬 축으로 +60도 돌리고 자식 뼈 위치가 월드에서 어디로 움직이는지 계산했다(GLB 의 노드 JSON 에서 직접).
- 같은 회전을 Blender 포즈 모드에서 뼈에 적용해 렌더하고 눈으로 방향을 봤다(위팔 올리기, 팔꿈치와 무릎 굽히기, 고관절 굽히기, 척추 숙이기).

### 공통 규칙

- 모든 뼈의 로컬 Y 축이 뼈의 길이 방향(부모에서 자식으로)이다. Y 축 회전은 뼈를 축으로 한 비틀기다.
- 포즈는 휴식 회전에 곱해서 만든다: `bone.quaternion = restQuaternion * delta`(로컬 축 기준, 오른쪽에 곱한다). `restQuaternion` 은 로드 직후 값을 복사해 둔다.
- 각도는 오른손 법칙, 양수가 반시계 방향(그 축의 +끝에서 원점을 볼 때)이다.
- `root` 뼈는 x축으로 -90도 돌아 있다. 그래서 `root` 의 로컬 좌표는 월드와 다르다. 월드의 위가 로컬 +Z, 월드의 뒤(-Z)가 로컬 +Y 다. 골반을 움직일 때는 `pelvis.position`(휴식값 `(0, 0.043, 0.949)`)을 쓴다: 위로 d 올리려면 `z += d`, 뒤로 d 빼려면 `y += d`, 좌우는 `x` 가 월드 X 와 같다.
- 오른쪽 팔다리는 왼쪽과 로컬 축 방향이 좌우 반전돼 있다. 같은 동작이라도 X 축 회전은 부호가 같고, Z 축 회전은 부호가 반대인 경우가 있다(아래 표).

### 동작과 축 (양수 각도 기준)

| 동작                         | 뼈                                  | 축과 부호                                            |
| ---------------------------- | ----------------------------------- | ---------------------------------------------------- |
| 팔을 앞으로 들기             | `upperarm_l`, `upperarm_r`          | X 축 +. 왼쪽과 오른쪽 둘 다 같다                     |
| 팔을 옆으로 들어 올리기      | `upperarm_l`                        | Z 축 +(T포즈에서 위로)                               |
|                              | `upperarm_r`                        | Z 축 -(T포즈에서 위로). 왼쪽과 부호가 반대           |
| 팔 비틀기                    | `upperarm_*`, `lowerarm_*`          | Y 축                                                 |
| 팔꿈치 굽히기                | `lowerarm_l`, `lowerarm_r`          | X 축 +. 손이 앞(+Z)으로 온다. 음수는 뒤로 꺾이니 쓰지 않는다 |
| 어깨 으쓱                    | `clavicle_l`, `clavicle_r`          | X 축 +. 어깨가 위로 간다                             |
| 손목                         | `hand_l`                            | Z 축 +가 손등 쪽(위)으로 젖힘. `hand_r` 은 Z 축 -가 같은 동작 |
| 손가락 말기                  | `*_01_l`, `*_02_l`, `*_03_l` 와 오른쪽 | X 축 +. 왼손 오른손 모두 같은 부호                |
| 무릎 굽히기                  | `calf_l`, `calf_r`                  | X 축 +. 발뒤꿈치가 엉덩이 쪽(뒤)으로 간다            |
| 고관절 굽히기(허벅지 앞으로) | `thigh_l`, `thigh_r`                | X 축 -. 반대로 +는 다리를 뒤로 뻗는다                |
| 다리 옆으로 벌리기           | `thigh_l`                           | Z 축 -(무릎이 바깥 +X 로 간다). +는 안쪽으로 모은다  |
|                              | `thigh_r`                           | Z 축 +(무릎이 바깥 -X 로 간다). 왼쪽과 부호가 반대   |
| 발끝 내리기(발등 펴기)       | `foot_l`, `foot_r`                  | X 축 +. 발끝이 아래로 간다. -는 발등 당기기          |
| 상체 앞으로 숙이기           | `pelvis`, `spine_01~03`, `neck_01`  | X 축 +                                               |
| 상체 비틀기                  | `spine_01~03`, `neck_01`            | Y 축 +가 캐릭터 기준 왼쪽으로 돈다(위에서 보면 +Z 에서 +X 쪽) |
| 상체 옆으로 기울이기         | `spine_01~03`                       | Z 축 +가 캐릭터의 오른쪽(-X)으로 기운다              |

### 핵심 세 가지

1. 로컬 Y 는 뼈 길이 방향이고, 굽힘(앞뒤 접기)은 거의 모두 X 축이다. 무릎과 팔꿈치와 척추 숙이기는 `+X`, 고관절 앞으로 굽히기만 `-X` 다.
2. 팔 올리기는 왼쪽 `Z +`, 오른쪽 `Z -` 로 부호가 갈린다. 앞으로 들기(X +)는 양쪽이 같다.
3. 포즈는 `rest * delta` 로 곱하고, 골반 이동은 `root` 가 -90도 돌아 있어서 `pelvis.position` 의 로컬 Z 가 월드 위, 로컬 Y 가 월드 뒤다.

## 확인한 것과 못 한 것

눈으로 확인한 것(Blender 렌더):

- 정면과 측면 렌더에서 몸 피부 텍스처, 눈, 검은 반바지(basecolor 에 구워져 있음)가 정상으로 나온다. 검거나 깨진 곳이 없다.
- 포즈 시험 렌더에서 위 표의 방향대로 팔, 무릎, 고관절, 척추가 움직인다.

숫자로 확인한 것:

- GLB JSON 청크: extensionsUsed 와 extensionsRequired 는 `EXT_texture_webp`, skins 1개, joints 65, 메시 2개, 재질 2개, 이미지 4장(모두 `image/webp`).
- Blender 로 다시 가져와 뼈 65개, 삼각형 13,334, 이미지 4장(1024 3장, 256 1장).

확인하지 못한 것:

- three.js `GLTFLoader` 로 직접 불러 보지 않았다. `EXT_texture_webp` 는 three.js 가 지원하고 브라우저의 WebP 디코더를 쓴다.
- 뼈 길이 축(Y) 회전의 부호(상체 비틀기, 팔 비틀기)는 자식 뼈가 움직이지 않아 위치 변화로 잴 수 없다. 회전 규칙에서 계산한 값이고, 왼쪽 아래팔은 손바닥 방향 변화로 확인했다(Y +가 손바닥을 뒤로 돌린다). 오른쪽은 좌우 대칭으로 추정했다. 코드에서 시험해 뒤집어 보는 것이 안전하다.
- 스키닝 변형이 큰 자세(어깨를 머리 위로, 깊은 스쿼트)에서의 메시 찌그러짐은 보지 않았다.
