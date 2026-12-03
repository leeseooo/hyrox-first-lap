# WOD Sim 기술 설계

> 상태: 초안, 사람 검토 전. 2026-12-01 작성. 확인한 사실에는 파일 경로를 붙이고, 추측과 미확인은 그렇게 적는다.
> 확인 기준은 개인 레포 `hyrox-first-lap` 의 main(`e174209`)이다. 일부 파일은 main 에 없고 다른 로컬 브랜치에만 있다(asset-plan.md 1절).

## 0. 결론

`wod-sim/` 은 레포 안 독립 폴더이고, Vite 로 번들하는 ES 모듈 + three.js(npm) 구성이다. 규칙과 화면을 나누고, 운동 판정은 상태 기계가 먼저 하고 애니메이션은 그 상태를 따라 그린다. 기존 Hyrox 게임의 WebGL1 렌더러와는 섞지 않는다.

## 1. 기술 스택 결정

| 항목       | 결정                                                        | 근거                                                                                                               |
| ---------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 언어, 번들 | 바닐라 JS ES 모듈 + Vite                                    | 루트 `package.json` 이 Vite 8, ESLint 10, Prettier, Vitest 5 를 쓴다. 프레임워크는 없다                            |
| 위치       | `wod-sim/` 독립 폴더. 자체 `index.html` 과 `vite.config.js` | 루트 `vite.config.js` 의 입력은 `index.html` 과 `privacy.html` 둘뿐이라 wod-sim 은 자동으로 들어가지 않는다        |
| 3D         | three.js 를 npm 의존성으로 새로 추가                        | 이 레포에는 three 가 아직 없다. 기존 Hyrox 게임은 직접 짠 WebGL1(`src/race/arena.js`)이고, 그 코드와 섞지 않는다   |
| 로더       | three 의 GLTFLoader, SkeletonUtils                          | 기존 `src/race/gltf.js` 는 메시당 첫 프리미티브와 베이스 컬러 텍스처 한 장만 읽는 최소 리더라 쓰지 않는다          |
| 물리       | MVP 는 없음. 바벨은 손에 붙는 운동학 오브젝트               | 정해진 동작이라 불필요                                                                                             |
| 렌더 재질  | MeshStandardMaterial(PBR)                                   | 금속, 고무 표현이 목표                                                                                             |
| 압축       | Draco, meshopt, KTX2 안 씀(MVP)                             | 디코더를 따로 넣어야 해서 의존성이 늘어난다                                                                        |
| 저장       | 브라우저 localStorage                                       | 기존 `src/race/record.js` 가 `first-lap-best` 키로 개인 최고를 저장하는 방식을 참고한다. wod-sim 은 키를 따로 쓴다 |
| 번들 크기  | 미확인                                                      | three 를 넣은 뒤 `vite build` 결과로 확인한다                                                                      |

## 2. 폴더 구조

```
wod-sim/
  index.html  package.json  vite.config.js
  src/
    main.js                   # 바깥 틀: rAF, dt 만들기, 개발 훅 노출
    core/                     # 규칙. DOM, 시계, Math.random 을 모른다
      wod/engine.js           # WOD 진행, 완료 조건, 점수
      wod/schedule.js         # 날짜 -> WOD 고르기
      wod/generator.js        # 랜덤 WOD 규칙(후순위)
      timer.js                # WOD 시계
      exercises/{deadlift,burpee,row}.js   # 동작 상태 기계 + 판정
      exercises/registry.js   # 운동 등록표
      stamina.js              # 체력과 피로 모델
      athlete.js              # 선수 능력치, 숙련도
      records.js              # 기록, PR
    data/{wods,exercises,equipment,tune}.js   # 수치는 한곳(TUNE)
    render/                   # three. 상태를 읽기만 한다
      scene.js  gym.js  rig.js  pose.js  ik.js  equipment.js  camera.js  quality.js
    input.js                  # 키보드, 입력 이벤트로 통일
    audio/                    # 소리와 호흡
    ui/                       # HUD, 결과, 화이트보드(DOM)
  public/models/              # 게임이 읽는 최종 GLB
  tests/*.test.js  scripts/(balance.mjs, blender/)  docs/
```

- 개인 레포의 기존 테스트는 `tests/*.test.js`(JavaScript)다. wod-sim 도 같은 형식을 쓴다. TypeScript 는 쓰지 않는다.
- 루트 `npm run lint` 는 `eslint .`, `npm test` 는 `vitest run` 이라 wod-sim 파일도 잡힐 가능성이 크다(추측, S0 에서 확인). 루트 설정을 공유할지 wod-sim 안에 따로 둘지는 사용자 몫이다.

## 3. 시스템 분리 표

시스템 14개를 아래 파일에 둔다.

| 시스템                 | 위치                            | 비고                                                               |
| ---------------------- | ------------------------------- | ------------------------------------------------------------------ |
| Game Loop              | `main.js`                       | 고정 스텝 루프를 직접 짠다. 시험 때는 `advance(초)` 만 시간이 간다 |
| WOD Scheduler          | `core/wod/schedule.js`          | 순수 함수. 날짜 키와 시드                                          |
| WOD Engine             | `core/wod/engine.js`            | `kind` 별 완료 조건과 점수 함수                                    |
| Exercise Controller    | `core/exercises/*.js`           | 운동 하나 = 상태 기계 하나                                         |
| Rep Validator          | 각 운동 파일 안의 `judge()`     | 반복 횟수와 No Rep 를 규칙이 결정                                  |
| Animation Controller   | `render/pose.js`                | 상태의 단계와 진행률(phase 0 to 1)을 포즈로 바꾼다                 |
| Equipment Controller   | `render/equipment.js` + `ik.js` | 손과 장비 접점 유지                                                |
| Stamina and Fatigue    | `core/stamina.js`               | 6절                                                                |
| Input System           | `input.js`                      | 키 -> 입력 이벤트. 봇과 시험이 같은 길을 쓴다                      |
| Timer System           | `core/timer.js`                 | 4절                                                                |
| Camera Controller      | `render/camera.js`              | 운동별 시점 정의를 데이터로                                        |
| Audio System           | `audio/`                        | 피로를 받아 호흡 소리 변화                                         |
| Asset Manager          | `render/assets.js`              | GLB 병렬 로드(`loadAsync`), 로딩이 끝나면 시작 화면을 연다         |
| Record and Leaderboard | `core/records.js`               | 9절                                                                |

새 운동을 더할 때 고치는 곳: `core/exercises/<운동>.js` 하나, `data/exercises.js` 한 줄, `render/pose.js` 의 포즈 표 한 벌, 장비가 있으면 `data/equipment.js`. 엔진은 안 고친다.

## 4. 타이머 정책

- 코어는 `(state, 입력, dt)` 만 받는다. 벽시계(`Date.now`, `setTimeout`)를 쓰지 않는다.
- `main.js` 가 `dt` 를 만든다. 시험이나 개발 훅이 켜진 때는 `advance` 로만 흐른다.
- 경쟁 모드: `performance.now()` 로 경과를 재고, 한 프레임이 길면 고정 스텝(1/60)으로 쪼개 코어를 여러 번 부른다. 스텝 수가 많으면 렌더를 건너뛴다. **코어의 시계 합은 실제 경과와 같다.** 프레임이 떨어져도 시계가 느려지지 않는다.
- 탭 숨김, 창 가림: 경쟁 모드는 시계가 계속 간다. 돌아오면 캐릭터는 쉰 상태로 이어진다.
- 연습 모드: 일시정지 화면을 직접 만든다. 기록은 남기지 않는다.
- Time Cap 은 정확히 `timeCapSec` 에서 입력을 끊는다. 진행 중이던 반복은 판정 단계까지 가지 않았으면 세지 않는다.

## 5. 운동 상태 기계와 판정

```
idle -> setup -> (phase_1 -> phase_2 -> ... -> phase_n) -> judge -> next_rep | rest
```

- 각 단계는 `{ id, minDur, window, enter, update, exit }`. `minDur` 는 무게와 피로로 늘어나는 최소 시간이다.
- `update` 가 입력과 체력을 받아 `progress` 를 올린다. `progress` 가 렌더의 포즈 입력이다.
- 판정은 단계 종료 시점의 자세 점수(0 to 1)로 한다. 기준 아래면 `noRep` 사건을 낸다.
- 규칙은 사건(`rep`, `noRep`, `phaseEnter`, `fail`)을 돌려주고, 렌더와 소리와 HUD 가 그것을 듣는다.

## 6. 체력과 피로 모델 (시작안)

실제 생리학을 흉내 낸 단순 모델이다. 수치는 시작값이고 봇 시뮬이 정한다.

- 전신 저장량 `W`(0에서 Wmax). 출력 `p` 가 한계 출력 `CP` 를 넘으면 `W -= (p - CP) * dt`, 아래면 `W += (CP - p) * dt * (1 - W / Wmax)`(임계 파워와 W' 균형 모델을 단순화).
- 부위 피로 `f_i`(0에서 1, 하체, 등, 악력, 어깨). 반복마다 `f_i += L[ex][i] * rel^k`, 쉴 때 천천히 회복. `rel` 은 선택 중량 대 그 부위 능력.
- 영향: 부위 최대 힘 `F_i = F0 * (1 - a * f_i)`, 판정 창 폭, 단계 최소 시간, 호흡 소리 높이, 애니메이션 속도 배율.
- `W` 가 바닥나면 출력이 `CP` 로 떨어진다. 그때 억지로 눌러도 속도가 안 나온다.
- 숙련도는 운동별 `skill`(0에서 1)이 판정 창을 약간 넓힌다. 장기 성장은 판정 창 수치를 직접 바꾸지 않는 선에서만 둔다.

## 7. 렌더와 품질

- 규칙과 렌더를 가른다. 렌더는 `state` 를 읽기만 한다.
- 프레임이 밀리면 단계적으로 품질을 내린다(그림자 해상도, 그림자 끄기, 픽셀 비율 순). 자동화 브라우저(`navigator.webdriver`)에서는 처음부터 최저 품질로 시작한다.
- 조명: 반구광 1 + 그림자 방향광 1 + 천장 조명은 구워 둔 AO 와 가짜 스포트. 그림자 맵은 2048 시작.
- 예산 시작값(데스크톱 중급 GPU 에서 60fps 가 목표, 측정으로 조정): 화면 삼각형 30만 이하, 드로우콜 150 이하, 텍스처 메모리 128MB 이하. 자산별 예산은 asset-plan.md.

## 8. 개발 훅과 시험

| 층          | 무엇을                                                     | 도구                                                                                                                    |
| ----------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 규칙 Vitest | 시계, 완료 조건, 점수, 반복 판정, 체력 모델, 스케줄 결정성 | `tests/*.test.js`, 루트 `npm test`(Vitest 5)                                                                            |
| 봇 시뮬     | 페이스 봇과 연타 봇의 점수 비교, WOD 예상 시간             | `node scripts/balance.mjs`                                                                                              |
| 화면 확인   | 실제 브라우저 상태와 스크린샷                              | 기존 `scripts/screenshots.js` 가 `playwright-core` 로 헤드리스 Chrome 을 띄우는 방식을 참고. wod-sim 용으로 새로 만든다 |
| e2e         | 입장, WOD, 결과까지 한 판                                  | 미확인. 이 레포에는 e2e 시험 러너가 없고 `playwright-core` 만 있다. 필요하면 Phase 5 에서 정한다                        |

- 개발 훅 `window.__wodSim`: `state()`, `advance(sec)`, `start(wodId, opts)`, `press(action)`, 치트 `setStamina`, `skipTo`. Vite 개발 서버(`import.meta.env.DEV`)에서만 건다. 주소의 쿼리로 켜지 않는다.
- 판정이 들어간 핵심 로직은 전부 Vitest 로 직접 import 해 검사한다.
- 루트 CI(`.github/workflows/ci.yml`)는 `format:check`, `lint`, `test`, `build` 를 돌린다. wod-sim 이 이 흐름에 들어가는지는 S0 에서 확인한다.

## 9. 기록과 리더보드

서버 없이 개인 기록(localStorage)만 한다. 서버 순위는 이번 범위 밖이다.

| 점수 종류         | 비교 값                                | 함께 저장              |
| ----------------- | -------------------------------------- | ---------------------- |
| AMRAP             | `라운드 * 10000 + 부분 반복 점수` 정수 | 운동별 시간, No Rep 수 |
| For Time          | 완료 시간(ms). 짧을수록 좋다           | 운동별 시간            |
| Cap 걸린 For Time | 센 반복 수                             | 미완료 표시            |

- 기록 키는 WOD 와 중량 단계별로 나눈다(예: `wod-20261201-rx`).
- **한계(사람이 알아야 함)**: 기록이 브라우저 저장소에 있어서 사용자가 직접 고칠 수 있다. 개인 기록용이라 문제 삼지 않는다. 서버 순위를 붙이게 되면 서버가 재생을 검증하지 못하는 한 조작을 막을 수 없다. 완화책은 단계 최소 시간 검사 정도다.
- 브라우저 저장소가 막혀 있을 수 있으므로 읽기와 쓰기는 예외를 잡고, 저장이 안 돼도 게임은 돈다.

## 10. 배포

- 기존 배포는 Cloudflare Pages 이고, `npm run deploy` 는 `vite build && wrangler pages deploy dist`, GitHub Actions 의 `deploy.yml` 이 main 병합과 PR 마다 올린다(`package.json`, `.github/workflows/deploy.yml`).
- 루트 빌드의 입력에 wod-sim 이 없으므로 같은 사이트에 올리려면 입력을 더하거나, wod-sim 용 빌드와 Pages 프로젝트를 따로 둬야 한다. **어느 쪽으로 할지는 미확인이고 사용자가 정한다.** 스파이크 단계에서는 로컬 `vite` 개발 서버만 쓴다.
- `public/_headers` 의 보안 헤더(`default-src 'self'` 기반 콘텐츠 보안 정책 등)는 루트 사이트 기준이다. three 를 번들하면 외부 스크립트가 필요 없지만, 같은 사이트에 올릴 때 이 헤더가 wod-sim 에 맞는지 확인해야 한다(미확인).

## 11. 기술적 난관

| 난관                                       | 크기    | 설명                            |
| ------------------------------------------ | ------- | ------------------------------- |
| 사람 캐릭터의 무게감 있는 포즈             | 매우 큼 | animation-plan.md               |
| 손과 바벨 접점                             | 큼      | 투본 IK 와 손잡이 점 정의       |
| 판정 상태 기계와 포즈를 같은 진행률에 묶기 | 중간    | 판정이 먼저, 렌더가 따름        |
| 체력 모델 밸런스                           | 큼      | 봇 시뮬 필수                    |
| 모델 용량과 레포 크기                      | 중간    | 최종본만 커밋, 원본은 레포 밖   |
| 로딩                                       | 중간    | GLB 병렬 로드, 로딩 끝나면 시작 |

## 12. 품질 저하 요인

- 포즈가 부자연스러운데 판정은 맞는 상태. 손맛도 몰입도 깨진다.
- 피로 모델이 너무 후하거나 가혹해서 전략이 사라지는 것.
- 12분 동안 같은 카메라와 같은 동작으로 인한 지루함.
- 낮은 사양 GPU 에서 PBR + 그림자 비용.

## 13. 현실적인 대안

| 계획                  | 안 되면                                          |
| --------------------- | ------------------------------------------------ |
| PBR + 그림자          | Lambert + 구운 그림자, 품질 단계로 내림          |
| 직접 IK 포즈          | 구운 클립 + 손 위치만 IK 보정                    |
| 12분 실시간           | 6분판을 기본 연습 모드로 병행                    |
| 사람 캐릭터 풀 모델링 | CC0 리그드 베이스 메시를 쓴다(animation-plan.md) |
