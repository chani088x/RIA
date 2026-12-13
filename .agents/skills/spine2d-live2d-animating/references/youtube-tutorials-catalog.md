# Spine2D Live2D-Style Illustration YouTube Tutorials Catalog

유튜브(한국어·영어·일본어)에 공개된 **Spine2D로 Live2D 스타일 일러스트 애니메이션(2.5D 고개 돌리기, 눈 깜빡임, 호흡, 머리카락/옷/바스트 물리, 메쉬/웨이트, 커브/오프셋)**을 제작하는 핵심 강의·채널·시리즈를 총정리한 카탈로그다.

---

## 1. 공식 채널: Esoteric Software (Spine 공식)

### A. Spine Tips 시리즈 (핵심 단편 튜토리얼 #1 ~ #11)
| 에피소드 | 주제 | Live2D 일러스트 적용 핵심 기법 |
|---|---|---|
| **Spine Tips #1** | Rigging for Squash and Stretch | 본 스케일(`Scale X/Y`)과 메쉬 웨이트로 볼륨을 유지하며 쫀득하게 늘리고 줄이기 (눈·볼·바스트·호흡) |
| **Spine Tips #2** | Offsetting (Overlapping Action) | **Dopesheet Offset** 기능으로 루프 경계를 깨지 않고 머리카락·꼬리·옷자락에 웨이브 지연(Follow-through) 적용 |
| **Spine Tips #3** | Graph View Basics | 그래프 에디터에서 X/Y 분리, 원호(Arc) 정리, 루프 시작/끝 탄젠트 일치 |
| **Spine Tips #4** | Flour Sack Rig | 무게중심 이동과 몸통 휘어짐(Spine 체인)의 원리 |
| **Spine Tips #5** | IK Constraint Basics | 2본 IK로 발 고정(Foot Planting) 후 골반·상체 무게중심 이동 |
| **Spine Tips #6** | Keying and Easing Techniques | 베지어 핸들 조작으로 가속/감속·예비동작(Anticipation)·오버슈트(Overshoot) 연출 |
| **Spine Tips #7** | Muscle Setup | FK 팔과 IK 제약을 결합해 관절 꺾임 시 볼륨 유지 |
| **Spine Tips #8** | Physics Setup (Spine 4.2+) | 수작업 웨이브 대신 Physics Constraint로 머리카락·천·장식 실시간 물리 시뮬레이션 |
| **Spine Tips #9** | Cutting Your Assets | 관절 겹침(Bleed/Overlap) 및 앞/뒤 파츠 분리 원칙 |
| **Spine Tips #10** | Holding Items | 소품·무기 들기 및 본 계층 정렬 |
| **Spine Tips #11** | Skins for Equipped Items | 스킨을 활용한 의상·표정·소품 교체 및 애니메이션 오버레이 |

### B. Erika Inzitari 공식 Twitch / YouTube 스트림 (2.5D 일러스트 마스터클래스)
- **Blue Hat Girl (2.5D Face Rigging, Depth, Lip-Sync & Physics)**
  - 마티아 랑고니(Mattia Rangoni) 일러스트를 기반으로 한 다부작 심화 리깅.
  - 중앙 얼굴 컨트롤러(조이스틱 본) + **Transform Constraint**로 눈·코·입·얼굴의 2.5D 시차(Parallax) 구현.
  - **Path Constraint**로 입꼬리·미소 곡선 변형, 감은 눈꺼풀 알파 페이드, **Rhubarb Lip-Sync** 연동.
  - Spine 4.2 Physics Constraints로 머리카락·리본·모자 흔들림 적용.
- **Owl (2.5D Head Turn & Negative Mix)**
  - Spine 2.5D 고개 돌리기의 교과서 예제.
  - `head`(전체), `control`(전면 이목구비), `control-back`(후면 외곽/깃털) 3본 구조.
  - `control-back`에 `control`을 타깃으로 **Transform Constraint Translate Mix = `-100%`**(음수 믹스) 적용 → 앞쪽이 오른쪽으로 가면 뒤쪽 외곽이 자동으로 왼쪽으로 이동해 구형(Spherical) 3D 회전 착시 구현.
  - 동심원(Concentric) 메쉬 토폴로지 + Additive 웨이트 페인팅.
- **Snowglobe Spineboy (2.5D Effects Basics)**
  - 평면 2D 이미지와 메쉬·역방향 Transform Constraint로 유리구·입체 오브젝트의 원근 회전 착시 구현.
- **How to rig a character for physics in Spine [face rig, skirt, swing, animations]**
  - 치마·얼굴·그네에 Physics Constraint를 적용하는 구조 설계 및 파라미터 튜닝.
- **Mesh Weight Workflows & A Taxonomy of Meshes**
  - 관절·얼굴·천별 최적 메쉬 분할과 부드러운 웨이트 그라데이션(Smooth) 기법.

---

## 2. 한국어 대표 Spine2D 일러스트 유튜브 채널 & 강좌

### A. 김기사 (Spine 2D : Kimgisa / `@kimkunsu2`)
국내외 실무자들 사이에서 가장 유명한 고급 Spine2D 테크닉 채널. 서브컬처 게임 일러스트 리깅의 핵심 기법을 시리즈로 체계화함.
- **Tutorial 02: Hair Control Technique (머리카락 제어)** — 바람의 영향과 웨이브 원리로 머리카락 가닥을 유연하게 제어. 뿌리는 고정하고 끝단으로 갈수록 회전·지연 폭을 증폭.
- **Tutorial 04 & 05: Techniques for Making Waves / Wave Final Sample** — 깃발·물결·긴 머리카락·옷자락에 회전(Rotation)+스케일(Scale)+메쉬를 조합해 웨이브를 만드는 실전 공식 및 인게임/연출 리소스 비교.
- **Tutorial 07: 2.5D Bone + Mesh 1-Bone Control** — 1개의 컨트롤 본만으로 메쉬와 다중 본을 묶어 2.5D 입체 회전을 제어하는 리깅 패턴.
- **Tutorial 09: IK Principles and Application (눈·근육·머리카락·옷)** — IK/FK 원리를 단순 팔다리가 아니라 **눈(Eyes) 세팅, 근육 볼륨, 머리카락, 천**에 응용하는 실무 노하우.
- **Tutorial 10: Expression of a Bouncing Chest (바스트 모핑/탄성 표현)** — 다중 본(루트+팁 또는 좌우 독립 본)과 부드러운 그라데이션 웨이트, 회전+스케일(스쿼시&스트레치), 호흡 대비 2~4프레임 지연(Lag)과 오버슈트로 자연스러운 연체 볼륨 이동 구현.
- **Tutorial 11: 2D to 3D Cube Rotation and Cloth Effect** — 2D 평면 메쉬로 3D 큐브 회전 및 천(Cloth) 휘날림을 구현하는 원근 기법.

### B. 애니마크 (Animark)
5년 차 이상 실무 스파인 애니메이터. 초보자 입문부터 포트폴리오 피드백, 인게임 리소스(Unity 연동)까지 전 과정을 다룸.
- **일러스트 파츠 분리 및 기초 리깅** — PSD 레이어 정리, 관절 겹침(덧그리기), 메쉬/웨이트 기초.
- **걷기·대기 애니메이션 & 포트폴리오 피드백** — 무게중심(골반) 이동, 어색한 로봇 움직임을 자연스럽게 바꾸는 타이밍/커브 교정 포인트.

### C. 홍마루 (hongmarukun)
- **스파인 그래프(Graph) 이해 및 실무 팁** — 베지어 커브로 무게감·탄성·호흡 리듬을 다듬는 디테일 강좌.

### D. 국내 프로 애니메이터 커리큘럼 (유튜브 프리뷰/특강 & 콜로소/피버셀)
- **정세영 애니메이터** (*미소녀 서브컬처 캐릭터 스파인 무빙*)
  - 서브컬처 일러스트 특화 파츠 분리, **2.5D 얼굴/상체 세팅**, 바스트 모핑, 표정 연출, 무기/바디 틴트(Tint) 및 이펙트 조합.
- **한세륜 애니메이터** (*에픽세븐 TA팀 출신 / 피버셀 아카데미*)
  - 파츠 분리 및 포토샵 스크립트(`PhotoshopToSpine`) 자동화, IDLE 호흡·눈깜빡임·응용 동작 빌드업, LD/SD 캐릭터 통합 리깅.
- **서브컬처 팬아트/스피드리깅 채널들 (Pine, NE0N 등)**
  - *Blue Archive(블루아카이브)*, *NIKKE(니케)*, *Destiny Child(데스티니 차일드)*, *Girls' Frontline(소녀전선)* 스타일의 Live2D풍 일러스트를 Spine2D로 파츠 분리 → 2.5D 리깅 → 대기/표정 애니메이션까지 만드는 타임랩스 및 워크플로우 분해 영상.

---

## 3. 영어권 핵심 Spine2D 2.5D/Live2D 유튜브 채널

### A. Armanimation (Wael Armanious)
- **Spine 2D Tutorial: Face Rig | Turn in 2.5D** & **Extended Tutorial (Simple to Complex)**
  - 가장 체계적인 2.5D 얼굴 리깅 튜토리얼.
  - 얼굴 베이스 메쉬 + 중앙 조이스틱 본 + 레이어별 Transform Constraint 시차(Parallax) 비율 설정 + 4방향 극단 포즈(`head-left/right/up/down`) 블렌딩.
  - 눈동자 추적(Gaze) 및 눈꺼풀 메쉬 깜빡임, 머리카락 체인 FK/물리 연동.
- **Spine 2D 4.2 Physics Constraints Walkthroughs**
  - 4.2 실시간 물리 제약으로 머리카락·천·소용돌이/바람 효과를 애니메 스타일로 튜닝하는 실전 데모.

### B. hitboxanimations
- **How to Simple 2.5D Face Rigging in Spine 2D**
  - 입문자도 바로 따라 할 수 있는 간결한 2.5D 얼굴 본 배치, 메쉬 구성, 회전 애니메이션 단계별 가이드.

### C. Juliano Castro
- **Spine 4.2 Character Rig with Physics Constraints**
  - 멀티 본 체인에 4.2 Physics Constraint를 적용해 머리카락·의상·액세서리를 유기적으로 연결하는 실전 리깅.

---

## 4. 일본어 Spine2D 스탠딩(立ち絵) 자료 & 튜토리얼

- **Spine 2D 立ち絵 2.5D チュートリアル (YouTube / note / Zenn)**
  - **「私がよく使うSpineの目のセットアップの紹介」(note)** — 클리핑 마스크와 상/하 눈꺼풀 메쉬를 결합한 일본 서브컬처풍 눈 깜빡임·시선 데이터 구조.
  - **「Spineを雑に使ってイラストを動かす」(Zenn)** — 최소 파츠 분리로 일러스트에 호흡·눈깜빡임·머리카락 흔들림을 빠르게 넣는 실용 워크플로우.
  - **핵심 포인트**: 호흡 시 상체 수직 이동만이 아니라 어깨·가슴이 카메라 쪽으로 미세하게 다가오는 원근감, 머리카락 엔젤링(하이라이트) 분리 후 가산(Additive/Screen) 블렌드 + 역방향/과장 시차 이동, 앞머리 그림자 레이어 알파·위치 연동.

---

## 5. 모든 강의에서 공통으로 강조하는 "Live2D급 퀄리티" 7대 핵심 공식

1. **파츠 분리 & 오버페인팅**: 움직일 단위로 쪼개되, 가려진 영역(턱 아래 목, 눈 뒤 흰자, 앞머리 뒤 이마, 팔 뒤 몸통, 치마 아래 다리)을 반드시 덧그린다.
2. **메쉬는 본 웨이트가 주도, Deform 키는 미세 보정만**: 팔다리·머리카락·몸통 변형은 본 체인+부드러운 웨이트로 처리하고, FFD(Deform) 키는 숨쉬기·볼·미세 표정 등 국소 부위만 사용해 성능과 유지보수를 지킨다.
3. **2.5D 입체감 = 깊이별 시차(Parallax) + 음수 믹스 + Scale X 원근**: 앞쪽 파츠(앞머리·코)는 100~140%, 중간(눈·눈썹)은 70~85%, 뒤쪽(뒷머리·귀·얼굴 외곽)은 음수(-30%~-100%)로 이동시키고 멀어지는 쪽 눈/귀의 `Scale X`를 줄인다.
4. **호흡이 모든 움직임의 심장(Master Rhythm)**: 60~120프레임(2~4초, 30fps) 루프에서 들이쉬기(약 40~45%)와 내쉬기(약 55~60%)의 비대칭 리듬을 잡고, 골반 → 가슴 → 어깨 → 팔/손 → 목/머리 → 머리카락/옷으로 에너지를 계단식 전달한다.
5. **오프셋(Offset) & 팔로우스루(Follow-through)**: 모든 본이 동시에 도달하면 "인형/로봇"처럼 보인다. 계층이 내려갈수록 2~6프레임씩 지연(Delay)시키고, 루프 경계(0f = 끝f)의 값과 그래프 탄젠트를 일치시킨다.
6. **눈 깜빡임은 빠르고 쫀득하게(Snappy + Jiggle)**: 30fps 기준 총 8~15프레임(감기 2~4f → 닫힘/찌그러짐 1~2f → 열림 오버슈트 3~5f → 안착 2~3f). 닫힐 때 속눈썹 미세 바운스와 눈동자 충격 진동(1~2px)을 추가한다.
7. **트랙 레이어링(Modular Tracks)**: `Track 0` 대기(호흡+체중이동+머리카락), `Track 1` 눈깜빡임(랜덤 주기), `Track 2` 표정/고개돌리기, `Track 3` 립싱크로 분리해야 게임/영상에서 조합·재사용이 가능하다.
