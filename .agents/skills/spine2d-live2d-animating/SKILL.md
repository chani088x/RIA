---
name: spine2d-live2d-animating
description: >-
  Guides rigging, meshing, weighting, 2.5D head/body turns, eye blinking, breathing idles,
  hair/cloth/chest physics, and graph-curve polishing for Live2D-style character illustrations
  in Spine2D and bone2d. Use when the user asks to animate an illustration like Live2D,
  improve stiffness/robotic motion, set up 2.5D head turns, eye blinks, breathing loops,
  hair/cloth physics, or apply Spine2D YouTube tutorial techniques to a character project.
---

# Spine2D Live2D-Style Illustration Animating Skill

유튜브의 국내외 핵심 Spine2D Live2D 일러스트 강좌(Esoteric Software 공식 Spine Tips & Erika 2.5D 스트림, 김기사, Armanimation, 애니마크, 홍마루, 정세영, 한세륜, 일본 立ち絵 2.5D 튜토리얼)의 실무 노하우를 통합한 애니메이팅 스킬이다.

상세 레퍼런스는 필요할 때만 열어 본다:
- 강의 전체 카탈로그 및 출처: [youtube-tutorials-catalog.md](./references/youtube-tutorials-catalog.md)
- 파츠 분리·메쉬·웨이트·2.5D 리깅·물리 프리셋: [rigging-and-mesh-guide.md](./references/rigging-and-mesh-guide.md)
- 30fps 프레임 타이밍·커브·오프셋·트랙 레시피: [animation-recipes.md](./references/animation-recipes.md)
- `bone2d` (`bone-editor` CLI/MCP) 실행 매핑 & JSON 템플릿: [bone2d-mapping.md](./references/bone2d-mapping.md)

명령은 리포지토리 맨 위 폴더에서 실행한다. `BONE` = `bone-editor/cli.js`, `I2A` = `illust2anim/i2a.js`. `I2A parts`가 만드는 동작(대기, 눈깜빡임, 둘러보기, 갸웃, 입 모양이 있으면 입모양·입움직임·말하기)의 수치는 `illust2anim/rig.js`에, 설계도로 만드는 부위(팔다리, 꼬리, 소품, 괴물, 사물, 배경)의 수치는 `illust2anim/tree.js`에 있다. 팔다리는 휘지 않게 통째로 움직인다.

---

## 핵심 원칙 (The 7 Rules of Live2D-Quality Motion)

1. **본 웨이트 우선, Deform 최소화**: 움직임의 90%는 본 체인+부드러운 웨이트(`Smooth`)로 만들고, 메쉬 변형(`deform`/FFD)은 고개·몸통 돌리기, 볼·눈꺼풀 미세 곡률 보정, **입 여닫기**에만 제한적으로 쓴다. 얼굴이나 머리카락을 통째로 휠 때는 그림마다 `deform`을 넣지 말고 격자(`lattice`) 하나로 휜다.
2. **호흡이 모든 리듬의 심장**: 90~120프레임(3~4초 @ 30fps) 루프에서 들이쉬기(약 42~45%)와 내쉬기(약 55~58%)의 비대칭 리듬을 먼저 세운다. **숨쉴 때 캐릭터가 커지면 안 된다**: 크기(`scale`)나 가슴 팽창 변형을 쓰지 않고 몸통을 위아래로 옮긴다(`translate`).
3. **계층 오프셋(Offset) & 팔로우스루**: 모든 부위가 동시에 정점에 닿으면 로봇처럼 보인다. `골반(0f) → 가슴(+0~2f) → 어깨(+2~3f) → 팔/손(+4~8f) → 머리(+4~6f) → 머리카락/옷(+5~12f)` 순으로 지연시킨다.
4. **2.5D 입체감 = 깊이별 시차(Parallax) + 음수 믹스**: 중앙 컨트롤러(`head_joystick`) 기준 앞머리/코 `+110~130%`, 눈 `+75~85%`, 뒷머리/귀 `-40~-100%` + 멀어지는 쪽 `Scale X` 축소.
5. **눈 깜빡임은 빠르고 쫀득하게**: 총 12~15프레임(0.4~0.5초). 빠른 감김(가속) → 1~2f 닫힘 스쿼시 → 부드러운 열림 오버슈트(감속) → 안착. 눈동자·하이라이트 1~2px 미세 반동 추가.
6. **모듈러 트랙 분리**: `Track 0` 대기(눈/입 키 제외), `Track 1` 눈깜빡임, `Track 2` 표정/고개돌리기, `Track 3` 립싱크로 분리해 자유롭게 겹쳐 재생한다.
7. **시각적 검증 필수**: 수정 후 반드시 극단 프레임(호흡 정점, 눈 완전 감김, 고개 최대 회전)을 렌더링해 눈으로 확인한다.

---

## 작업 절차 (Step-by-Step Workflow)

### Step 1. 파츠 & 리깅 감사 (Audit)
작업 대상 프로젝트(Spine2D 또는 `.bones.json`)를 확인한다:
- **파츠/오버랩 확인**: 얼굴(이목구비 제거된 베이스), 흰자·눈동자·속눈썹(좌/우), 앞머리/옆머리/뒷머리 분리, 팔·다리 3분할, 앞/뒤 치마·망토 분리가 되어 있는가?
- **본 방향 확인**: `골반 → 몸통 → 목 → 머리`(아래→위), `어깨 → 상박 → 하박 → 손`, `머리카락/치마`는 뿌리→끝단 방향.
- **메쉬/클리핑 확인**: 휘어지는 파츠는 격자/동심원 메쉬+부드러운 웨이트 적용. 클리핑 마스크는 반드시 `End Slot`으로 범위를 최소화.
- 세부 기준은 [rigging-and-mesh-guide.md](./references/rigging-and-mesh-guide.md) 참조.

### Step 2. 2.5D 컨트롤러 & 물리 제약 구성
- **2.5D 고개/상체**: `head_joystick` 본을 두고 부위별 Transform Constraint(`follow`) 시차 비율(양수/음수 믹스) 연결.
- **발 고정 (전신일 때)**: 초벌은 이미 발을 땅에 붙인다(설계도의 `딛기`, 곧은 다리). 다리를 두 장으로 나눈 그림이면 `ik` 2본 제약으로 발 타깃을 `root`에 고정해 호흡·체중이동 시 무릎이 자연스럽게 굽히도록 설정.
- **보조 물리 (Spine 4.2+ / `bone2d` `physics`)**: 앞머리(`inertia 0.62, strength 45, damping 0.12`), 긴 뒷머리(`inertia 0.72, strength 30, damping 0.16`), 치마/망토(`inertia 0.40, strength 80, damping 0.20`), 귀걸이(`inertia 0.78, strength 55, damping 0.20`). 여기 `damping`은 `bone2d` 값(클수록 빨리 멈춤)이다. Spine은 뜻이 반대라 1에서 뺀 값을 넣는다(0.12 → 0.88).
- 수작업 루프 웨이브가 필요하면 **Dopesheet Offset** 방식(자식 본마다 진폭 1.2~1.5배 + 4~6f 지연 + 루프 경계 감싸기) 사용.

### Step 3. 핵심 애니메이션 제작 (트랙별 분리)
구체적인 프레임·수치·커브는 [animation-recipes.md](./references/animation-recipes.md), `bone2d` JSON 명령은 [bone2d-mapping.md](./references/bone2d-mapping.md)를 따라 구현한다:
1. **`idle` / `대기` (Track 0, 3~4초 루프)**: 비대칭 호흡(몸통 위아래 이동) → 골반 미세 하강/스웨이 → 어깨/팔/머리 순차 오프셋 → 바스트/머리카락/옷 연동 → 엔젤링/그림자 미세 연동.
2. **`blink` / `눈깜빡임` (Track 1, 오버레이)**: 빠른 감김 + 닫힘 스쿼시 + 열림 오버슈트 + 눈동자/하이라이트 미세 반동. (대기 클립에 눈 키를 넣지 않는다.)
3. **`look` / `둘러보기` (Track 2)**: 시선(Saccade, 3~5f) 선행 → 고개(3~5f 후행) + `head_joystick` 2.5D 시차 + 미세 고개 기울임(`±3~6°`) + 필요 시 Draw Order 전환.
4. **표정 & 립싱크 (Track 2~3, 요청 시)**: 미소 눈 아치, 눈썹/볼터치. 입은 그림을 갈아 끼우면 끊겨 보이므로 메시로 변형한다: 다문 입 → 크게 벌린 입을 `입모양` 한 줄로 만들어 파라미터(`입벌리기`)로 두고, 동작에는 그 값만 넣는다(오디오 종료 후 2~3f 닫힘 지연).

### Step 4. 커브 그래프 & 루프 마감 (Polish)
- 모든 대기/호흡/웨이브 키를 선형(`Linear`)에서 `Ease In-Out`(`부드럽게`)으로 전환.
- **루프 이음새 검증**: 첫 프레임(0s)과 마지막 프레임의 **값과 그래프 기울기(Tangent)**가 완전히 일치하는지 확인.
- X/Y 축을 분리해 직선 이동을 완만한 원호(Arc)로 보정.

### Step 5. 시각적 검증 게이트 (Quality Gate)
완료 보고 전 아래 항목을 렌더링 이미지(`bone render` 등)로 직접 확인한다:
- [ ] **찢어짐/구멍 없음**: 호흡 정점·고개 최대 회전·팔 움직임에서 배경 투명 구멍이나 덧그리지 않은 단면이 노출되지 않음.
- [ ] **눈 감김 완전성**: 완전 감김 프레임에서 흰자/동공이 속눈썹 밖으로 새지 않음.
- [ ] **이목구비 경계**: 고개 회전 시 눈·코·입이 얼굴 외곽선 밖으로 이탈하지 않음.
- [ ] **입 이어짐**: 여닫는 구간을 한 장씩 펼쳐 봤을 때 모양이 튀는 장, 선이 끊기거나 입꼬리에 구멍이 나는 장이 없음.
- [ ] **로봇 느낌 제거**: 가슴·어깨·머리·팔·머리카락이 동시에 멈추지 않고 자연스럽게 순차 지연됨.
- [ ] **루프 매끄러움**: 영상(`bone movie` 등) 반복 재생 시 시작/끝 프레임에서 튐(Hitch)이 없음.
