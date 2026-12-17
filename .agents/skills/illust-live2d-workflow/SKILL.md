---
name: illust-live2d-workflow
description: >-
  End-to-end workflow skill that turns a single character illustration (or parts folder, PSD,
  or .bones.json project) into a polished Live2D-style animated character in bone2d.
  Orchestrates layer separation (Nanobanana image-generator or GPT Image),
  auto-rigging (i2a parts), mandatory visual inspection, Live2D-quality animation polish
  (via spine2d-live2d-animating), re-verification, and final MP4/GIF/Unity export.
  Use when the user gives an illustration or parts folder and asks to run the full Live2D
  animation pipeline, resume layer splitting, or produce a finished animated character video.
---

# Illustration → Live2D-Style Character Workflow

일러스트 한 장(또는 파츠 폴더·PSD·`.bones.json`)을 받아 **레이어 분할 → 자동 리깅 → 시각 검수 → Live2D급 애니메이팅 고도화 → 최종 영상/게임 내보내기**까지 한 번에 완주하는 통합 워크플로우 스킬이다.

세부 지침은 해당 단계에 진입할 때 열어 본다:
- 레이어 분할 전담 스킬 (필수 연계): [illust-layer-splitting](../illust-layer-splitting/SKILL.md)
- 나노바나나(`image-generator`) 파츠 분할·프롬프트·체크포인트: [nanobanana-parts-guide.md](./references/nanobanana-parts-guide.md)
- `i2a` / `bone-editor` 명령어 및 단계별 검증 게이트: [commands-and-gates.md](./references/commands-and-gates.md)
- Live2D급 2.5D·호흡·눈깜빡임·물리·커브 고도화 (필수 연계): [spine2d-live2d-animating](../spine2d-live2d-animating/SKILL.md)
- 고개와 몸을 돌릴 때 2D를 3D처럼 보이게 하는 깊이, 뒷머리, 아홉 방향 검사: [live2d-angle-depth](../live2d-angle-depth/SKILL.md)
- 기울거나 비스듬히(3/4) 그린 얼굴, 게임용 정점 줄이기: [live2d-asymmetric-game-rigging](../live2d-asymmetric-game-rigging/SKILL.md)

---

## 먼저: 배경과 캐릭터를 나눈다 (Split the Scene)

배경과 캐릭터는 **언제나 따로** 만들고, 캐릭터가 여럿이면 한 명씩 따로 만든다. 다 된 것만 마지막에 하나로 합친다. 한 프로젝트 안에서 배경과 캐릭터를 같이 리깅하지 않는다.

1. 조각마다 `-parts` 폴더를 하나씩 만든다: 배경 하나, 캐릭터마다 하나, 캐릭터 앞을 가리는 물건이 있으면 앞배경 하나. 캔버스 크기와 자리는 원래 그림과 같게 둔다.
2. 조각마다 Stage 1~4를 따로 끝낸다. 하나가 끝난 뒤에 다음으로 넘어간다. `대기`의 길이는 모두 같거나 나누어떨어지게, 깜빡임과 숨의 때는 캐릭터마다 다르게 한다.
3. Stage 5에서 `bone join`으로 합친다.

배경 폴더를 만드는 법과 합친 뒤의 카메라는 `illust2anim/skill/illust2anim/SKILL.md`의 0번과 6번에 있다. 배경이 없고 캐릭터가 한 명이면 폴더 하나로 바로 Stage 0부터 한다.

---

## Stage 0. 입력 판별 및 시작점 라우팅 (Entry Router)

사용자의 입력과 작업 폴더(`resume_plan.md` 등)를 먼저 확인해 적절한 단계로 즉시 진입한다:

| 입력 상태 | 진입 단계 |
|---|---|
| 일러스트 이미지 1장 (`.png`/`.jpg`) | **Stage 1** |
| 미완성 `-parts` 폴더 + `resume_plan.md` | **Stage 1** (미완료 파츠부터 이어서 생성) |
| 완성된 `-parts` 폴더 (모든 부위 + `원본.png`) | **Stage 2** (`i2a parts`) |
| 수동 분리된 `layers.psd` 또는 일반 `.psd` | **Stage 2** (`i2a rig` 또는 `bone import`) |
| 기존 `.bones.json` 프로젝트 | **Stage 3~4** (시각 검수 후 Live2D 고도화) |
| 다 만든 캐릭터에 입 움직임만 더하기 | **Stage 1의 4번**만 하고 **Stage 2** (`i2a parts`). `다듬기.js`의 손질은 이어서 실행되니 다른 동작은 그대로 남는다 |

---

## Stage 1. 레이어 분할 (Layer Separation)

레이어는 나노바나나(`image-generator`)나 GPT Image로만 나눈다. [nanobanana-parts-guide.md](./references/nanobanana-parts-guide.md)를 그대로 따른다:
1. `<이름>-parts` 폴더에 `원본.png`를 준비하고 크로마키 배경색(`#FF00FF` 또는 분홍·보라가 많으면 `#00FF00`)을 통일 결정한다.
2. 원본에 실제로 존재하는 부위만 추려 `resume_plan.md`에 체크리스트를 기록한다.
3. 부위마다 `image-generator`에 `원본.png`를 첨부해 생성하고, **받는 즉시 `read_file`로 원본과 비교 검수**한다(실패 시 최대 3회 재생성).
4. **입 모양을 더 뽑는다**(입이 보이는 그림이면 기본으로 한다): 원본이 벌린 입이면 `입-다문`(필수)과 `입-조금`, 다문 입이면 `입-크게`(필수)와 `입-조금`. `입.png`가 통과한 뒤, 전신이 아니라 **얼굴만 크게 자른 그림**을 새 대화에 첨부한다. 지시문은 `illust2anim/나노바나나-레이어분할.md`의 입 모양 표.
5. **중단 원칙**: API 503/쿼터 초과 등 오류 발생 시 임의로 크롭 스크립트 등으로 우회하지 말고 즉시 중단하여 `resume_plan.md`를 갱신한 뒤 사용자에게 보고한다.

---

## Stage 2. 파츠 조립 및 자동 리깅 (Auto-Rig)

[commands-and-gates.md](./references/commands-and-gates.md)의 명령으로 `.bones.json`과 확인 이미지를 생성한다:
- 나노바나나 파츠: `node "<I2A>" parts "<파츠폴더>"`
- 수정된 PSD: `node "<I2A>" rig "<폴더>"` (그림만 교체 시 `--keep`)

**게이트**: 출력에 `원본 밖으로 나감`, `어느 부위에도 없습니다`, `찌그러집니다` 경고가 뜨면 해당 부위를 재생성/보완한 뒤 다시 실행한다. `다문 입과 벌린 입이 다 있어야 입이 움직입니다`가 뜨면 Stage 1의 4번에서 빠진 모양을 뽑는다. `…의 윤곽을 이어서 여닫습니다`가 나오면 된 것이다.

---

## Stage 3. 필수 시각 검수 (Mandatory Rig Audit)

자동 리깅 직후 생성된 확인 이미지(`확인-*.png`)를 빠짐없이 **반드시 `read_file`로 열어 눈으로 확인**한다(건너뛰기 금지):
- `확인-본.png` (+ `bone info`): 부위 누락/혼입, 본 방향(몸통·목·머리·팔·다리·머리카락), 잘못된 관통 본 확인.
- `확인-대기.png`, `확인-눈.png`, `확인-고개.png`: 찢어짐/구멍, 눈 감김 시 흰자/동공 잔존, 고개 회전 시 이목구비 이탈, 코·입·턱이 눈과 함께 가는지, 얼굴이 함몰돼 보이지 않는지 확인.
- `확인-입.png`(입 모양을 뽑았을 때): 다문 입에서 크게 벌린 입까지 칸마다 조금씩만 달라지는지, 입술 선 끊김·번짐, 입꼬리 구멍 확인.

> 레이어 그림 자체가 잘못 나뉜 경우(부위 혼입, 가려진 영역 파손)에는 본으로 억지 보정하지 말고 해당 파츠를 다시 만들거나 사용자에게 PSD 수정을 요청한다.

---

## Stage 4. 손질: Live2D급 애니메이팅 고도화 (Mandatory Polish)

**건너뛰기 금지.** Stage 2의 결과는 초벌이다. 손질하지 않은 것을 완성이라고 보고하거나 최종 영상으로 내보내지 않는다.
**먼저 설계도를 고친다.** `확인-본.png`를 직접 보고 파츠 폴더의 `설계도.json`에서 틀린 줄(붙은 곳, 축, 움직임)만 고친 뒤 `검토`에 까닭을 적고 `i2a rig`로 다시 만든다. 방법은 `illust2anim/skill/illust2anim/SKILL.md`의 3번. 캐릭터, 괴물, 사물, 배경이 모두 같다.
설계도로 안 되는 것은 `다듬기.js`에 적는다(`i2a parts`와 `i2a rig`가 매번 이어서 실행한다). 그림마다 볼 것의 목록과 파일의 틀은 같은 문서의 4번, 끝까지 손질한 보기는 같은 폴더의 `다듬기-예시.js`에 있다.

**`spine2d-live2d-animating` 스킬**([SKILL.md](../spine2d-live2d-animating/SKILL.md) 및 [bone2d-mapping.md](../spine2d-live2d-animating/references/bone2d-mapping.md))을 적용해 자동 리깅의 뻣뻣한 움직임을 Live2D 수준으로 끌어올린다:
1. **본·제약 교정**: 어긋난 관절 `moveBone` 보정, 발 고정 2본 `ik`, 2.5D 시차 `follow`(전경 `+110~130%`, 눈 `+75~85%`, 뒷머리/귀 `-40~-100%`), 재질별 `physics` 프리셋(앞머리/긴머리/치마/귀걸이/장식).
2. **`대기` (Track 0, 3~4초 루프)**: 비대칭 호흡(들이쉬기 ~43% / 내쉬기 ~57%) + 계층별 2~6프레임 순차 오프셋(`골반 → 가슴 → 어깨 → 팔/손 → 머리 → 머리카락/옷`) + 부드러운 커브(`부드럽게`) + 루프 시작/끝 값·기울기 일치.
3. **`눈깜빡임` (Track 1, 오버레이)**: 대기 클립과 분리, 빠른 감김 → 1~2f 닫힘 스쿼시 → 열림 오버슈트 → 안착 + 눈동자 미세 반동.
4. **`둘러보기` / 표정 (Track 2)**: 시선 선행(3~5f) → 고개 후행. 얼굴 메시와 눈·코·입이 원래 모양을 지킨 채 함께 돈다. 값은 그림마다 보고 맞추고 `references/commands-and-gates.md`의 "고개 돌리기 검토"를 거친다. 기울임은 `±1~2°`.
5. **`입움직임` / `말하기` (Track 3)**: 입은 그림을 바꿔 끼우지 않고 메시로 변형한다. 파라미터 `입벌리기`(0이 다문 입, 1이 크게 벌린 입)의 값을 넣고, 너비는 `입 본`의 `scale`로 준다. `입움직임`은 이 그림의 숨에 맞춰 내쉴 때 다물고, 길이는 `대기`와 같게 한다.

한두 곳을 시험할 때는 UTF-8 `.json` 파일로 저장해 `node "<BONE>" edit "<프로젝트>" "<편집.json>"`으로 적용하고, 맞으면 `다듬기.js`로 옮긴다. 프로젝트만 고치면 다음 `i2a rig`에서 사라진다.

---

## Stage 5. 재검증 루프 & 최종 내보내기 (Verify & Export)

1. 고친 부위와 극단 프레임(호흡 정점, 눈 완전 감김, 고개 최대 회전, 입이 거의 다물린 때와 크게 벌린 때)을 `bone render`로 다시 그려 **`read_file`로 직접 확인**한다. 결함이 남으면 Stage 4로 돌아가 수정한다.
2. 배경이 있거나 캐릭터가 여럿이면 통과한 조각들을 아래에 깔 것부터 합친다: `node "<BONE>" join 장면.bones.json <배경> <캐릭터> <캐릭터> --overwrite`. 합친 것을 `check.js`로 검사하고 겹치는 곳을 그려서 본다. 잘못은 그 조각에서 고치고 다시 합친다.
3. 모든 품질 게이트를 통과하면 최종 산출물을 생성한다:
   - 영상: `node "<BONE>" movie "<프로젝트>" 결과.mp4 --anim 대기 --layers 눈깜빡임,둘러보기,입움직임 --size 1080` (요청 시 `.gif`/`.webm`)
   - 말하는 영상(입 모양을 뽑았을 때): `--layers 눈깜빡임,말하기 --fps 60`. 입은 빨라서 30fps로 뽑으면 끊겨 보인다. 입 모양이 없는 캐릭터는 `--layers`에서 `입움직임`을 뺀다
   - Unity(요청 시): `node "<BONE>" export "<프로젝트>" "<출력폴더>" --scale 0.5`
4. 사용자에게 **결과 폴더, 최종 영상 경로, 보정한 항목, 남은 한계(레이어 품질 등), 에디터 열기 명령(`bone open`)**을 간결히 보고한다.
