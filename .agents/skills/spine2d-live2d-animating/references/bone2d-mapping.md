# Spine2D Techniques → `bone2d` (`bone-editor`) Mapping

이 리포지토리의 `bone-editor/cli.js`(아래의 `<BONE>`) 또는 `bone` MCP 서버에서 Spine2D Live2D-style 기법을 직접 구현할 때 사용하는 정확한 명령 매핑과 JSON 레시피다.

> PowerShell은 JSON 큰따옴표를 벗겨내므로 `node "<BONE>" edit <프로젝트.bones.json> <작업.json>`처럼 **UTF-8 JSON 파일**로 전달한다.

---

## 1. Spine2D 개념 ↔ `bone-editor` `ops` 1:1 매핑

| Spine2D 기능 | `bone-editor` op | 핵심 파라미터 |
|---|---|---|
| Bone 생성 / 위치 교정(그림 고정) | `bone`, `moveBone`, `setBone`, `reparent`, `mirrorBones` | `from:[x,y]`, `to:[x,y]`, `noRot`, `noScale`, `shx`, `shy` |
| Slot 바인딩 / 블렌드 / 알파 / 이미지 교체 | `slotBone`, `setSlot`, `attach`, `gather` | `blend: "normal"\|"add"\|"multiply"\|"screen"\|"overlay"`, `color:[r,g,b,a]`, `att` |
| Draw Order 변경 (셋업 / 타임라인) | `order`, `keys` (`order`) | `above`, `below` |
| Mesh & 격자 Mesh & 자동 웨이트 | `mesh`, `grid`, `bind`, `unbind` | `gap`(정점 간격 px), `cols`, `rows`, `bones` |
| Weights 붓 (한 곳만 본에 더 붙이기/떼기) | `weight` | `{ "op":"weight", "slots":"하의", "bone":"골반", "at":[x,y], "to":[x,y], "r":80, "value":1 }` (허리처럼 몸에 붙은 자리를 붙잡거나, 늘어진 곳만 흔들 때) |
| **2-Bone IK (발 고정 / 팔꿈치)** | `ik` | `{ "op":"ik", "bone":"왼다리2", "count":2 }` → 타깃 본 자동 생성 |
| **Transform Constraint (2.5D 시차/음수 믹스)** | `follow`, `setCon` | `{ "op":"follow", "bone":"뒷머리", "target":"얼굴컨트롤", "mix":[0, -0.5, 0] }` (`[회전, 이동, 크기]`) |
| **Spine 4.2 Physics Constraint** | `physics`, `setCon` | `{ "op":"physics", "bone":"앞머리1", "inertia":0.65, "strength":45, "damping":0.12, "gravity":0.2, "wind":0.05 }` |
| **Path Constraint (리본/긴머리/입)** | `path`, `setCon` | `{ "op":"path", "bone":"리본1" }` |
| **Clipping Mask (눈동자/입 클리핑)** | `clip` | `{ "op":"clip", "slot":"왼흰자", "points":[[x,y],...], "end":"왼눈동자" }` |
| **Keyframe & Graph Curves** | `keys` | `rotate`, `translate`, `scale`, `shear`, `color`, `att`, `order`, `curve`: `"선형"\|"부드럽게"\|"가속"\|"감속"\|"튕김"\|"계단"` |
| **Soft Mesh Deform (고개·몸통 돌리기/볼)** | `deform` | `{ "op":"deform", "anim":"대기", "slots":"상의", "t":1.3, "at":[x,y], "r":120, "move":[0,6], "scale":1.02, "curve":"부드럽게" }` (복귀 시 `r:0`) |

---

## 2. 실전 JSON 템플릿

### A. 2.5D 고개 돌리기 시차 세팅 (`follow` 활용)
```json
[
  { "op": "bone", "name": "얼굴컨트롤", "parent": "머리", "from": [0, 880] },
  { "op": "follow", "bone": "코", "target": "얼굴컨트롤", "mix": [0, 1.15, 0] },
  { "op": "follow", "bone": "왼눈", "target": "얼굴컨트롤", "mix": [0, 0.80, 0] },
  { "op": "follow", "bone": "오른눈", "target": "얼굴컨트롤", "mix": [0, 0.80, 0] },
  { "op": "follow", "bone": "앞머리루트", "target": "얼굴컨트롤", "mix": [0, 1.25, 0] },
  { "op": "follow", "bone": "뒷머리루트", "target": "얼굴컨트롤", "mix": [0, -0.50, 0] },
  { "op": "follow", "bone": "왼귀", "target": "얼굴컨트롤", "mix": [0, -0.60, 0] },
  { "op": "follow", "bone": "오른귀", "target": "얼굴컨트롤", "mix": [0, -0.60, 0] }
]
```

### B. 자연스러운 비대칭 호흡 + 계층 오프셋 대기 (3.6초 루프)
```json
[
  { "op": "keys", "anim": "대기", "bone": "골반", "translate": [[0,0,0],[1.5,0,-3],[3.6,0,0]], "curve": "부드럽게" },
  { "op": "keys", "anim": "대기", "bone": "몸통", "translate": [[0,0,0],[1.55,0,6],[3.6,0,0]], "curve": "부드럽게" },
  { "op": "keys", "anim": "대기", "bone": "왼팔1", "rotate": [[0,0],[0.15,-0.5],[1.7,2.2],[3.6,0]], "curve": "부드럽게" },
  { "op": "keys", "anim": "대기", "bone": "오른팔1", "rotate": [[0,0],[0.15,0.5],[1.7,-2.2],[3.6,0]], "curve": "부드럽게" },
  { "op": "keys", "anim": "대기", "bone": "머리", "rotate": [[0,0],[0.2,-0.6],[1.75,1.8],[3.6,0]], "curve": "부드럽게" }
]
```

### C. 쫀득한 눈 깜빡임 (Track 1 오버레이용, 3.6초 중 1회 + 오버슈트)
```json
[
  { "op": "keys", "anim": "눈깜빡임", "bone": "왼눈", "scale": [[0,1,1],[2.0,1,1],[2.17,1,0.03],[2.25,1,0.03],[2.40,1,1.04],[2.52,1,1],[3.6,1,1]], "curve": "부드럽게" },
  { "op": "keys", "anim": "눈깜빡임", "bone": "오른눈", "scale": [[0,1,1],[2.0,1,1],[2.17,1,0.03],[2.25,1,0.03],[2.40,1,1.04],[2.52,1,1],[3.6,1,1]], "curve": "부드럽게" },
  { "op": "keys", "anim": "눈깜빡임", "bone": "왼속눈썹", "translate": [[0,0,0],[2.0,0,0],[2.17,0,-22],[2.23,0,-24],[2.40,0,2],[2.52,0,0],[3.6,0,0]], "curve": "부드럽게" },
  { "op": "keys", "anim": "눈깜빡임", "bone": "오른속눈썹", "translate": [[0,0,0],[2.0,0,0],[2.17,0,-22],[2.23,0,-24],[2.40,0,2],[2.52,0,0],[3.6,0,0]], "curve": "부드럽게" }
]
```

### D. 머리카락 / 치마 / 액세서리 물리 프리셋 (`physics`)
> **`damping`은 Spine과 뜻이 반대다.** `bone2d`는 1/60초마다 속도를 없애는 비율, Spine은 남기는 비율이다. Spine 값은 1에서 빼서 넣는다(0.88 → 0.12). 그대로 넣으면 굳어서 제자리로 오는 데 10초 넘게 걸리고, 반복되는 지점에서 튄다.

```json
[
  { "op": "physics", "bone": "앞머리1", "inertia": 0.62, "strength": 45, "damping": 0.12, "gravity": 0.15, "wind": 0.02 },
  { "op": "physics", "bone": "뒷머리1", "inertia": 0.72, "strength": 30, "damping": 0.16, "gravity": 0.25, "wind": 0.06 },
  { "op": "physics", "bone": "귀걸이L", "inertia": 0.78, "strength": 55, "damping": 0.20, "gravity": 0.50, "wind": 0.04 }
]
```

---

## 3. 시각적 검증 (반드시 눈으로 확인)

수정 후 완료를 선언하기 전에 반드시 핵심 시점을 렌더링해 이미지로 확인한다:

```powershell
# 1) 본·메쉬 구조 확인
node "<BONE>" render "<프로젝트>" 확인-본.png --bones --grid --overwrite

# 2) 호흡 극단(0s, 정점, 중간) 비교
node "<BONE>" render "<프로젝트>" 확인-대기.png --anim 대기 --times 0,0.8,1.55,2.5 --size 1400 --overwrite

# 3) 눈 깜빡임(뜸, 감는중, 완전감김, 열림오버슈트) 클로즈업 확인
node "<BONE>" render "<프로젝트>" 확인-눈.png --anim 눈깜빡임 --times 2.0,2.10,2.17,2.40 --size 1400 --overwrite

# 4) 최종 오버레이 영상 생성
node "<BONE>" movie "<프로젝트>" 결과.mp4 --anim 대기 --layers 눈깜빡임 --size 1080
```
