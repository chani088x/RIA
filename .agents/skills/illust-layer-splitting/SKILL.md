---
name: illust-layer-splitting
description: >-
  Separates a single character illustration into clean, pixel-aligned, overpainted
  Live2D/Spine2D-ready part layers on a transparent background via Nanobanana on the official Gemini site (other sites only when the user asks). Handles part inventory, character-perspective left/right naming,
  explicit Z-order numbering, mandatory per-part visual inspection, resume checkpointing,
  and i2a parts alignment verification. Use when the user asks to split an illustration into
  layers/parts, prepare assets for Live2D/Spine2D/bone2d, or resume Nanobanana layer splitting.
---

# Illustration Layer Splitting Skill (Live2D / Spine2D)

단일 캐릭터 일러스트를 **움직임·2.5D 회전·눈 깜빡임이 가능한 파츠별 레이어**로 분할하고, 위치 어긋남과 누락을 검증하는 전문 스킬이다.

상세 레퍼런스는 필요 시 열어 본다:
- Live2D/Spine2D/CSP/유튜브 프로 파츠 분리 이론 & 출처 (8층 눈, 입 모양, 그림자·클리핑·관절 원형·PSD 규격): [pro-cutting-theory-and-sources.md](./references/pro-cutting-theory-and-sources.md)
- `i2a` 호환 파츠 목록·오버페인팅 기준·나노바나나 영문 프롬프트·예외 케이스: [part-catalog-and-prompts.md](./references/part-catalog-and-prompts.md)

---

## 핵심 원칙 (The 6 Pro Layer-Splitting Rules)

1. **움직일 단위로 분할**: 따로 움직여야 할 부위는 분리하고(눈 = 최소 흰자·눈동자·속눈썹 3분할 / 고품질 8분할, 입 = 조각내지 않고 `입` 한 장 + 다문·조금·크게 벌린 본보기 모양, 앞머리·옆머리·뒷머리 다층 분리, 앞/뒤 후드·망토·치마 분리), 항상 같이 움직이는 요소는 합친다.
2. **가려진 영역 오버페인팅(Bleed / 塗り足し)**: 회전·호흡 시 투명 구멍이 보이지 않도록 턱 뒤 목, 앞머리 아래 이마, 눈꺼풀 뒤 흰자·눈동자, 팔 뒤 몸통, 옷 안쪽 어깨·허벅지를 최소 15~30% 이상 덧그린다. 관절 끝은 **둥근 원형(Ball-and-Socket)**으로 마감한다.
3. **그림자·하이라이트 분리 원칙 (PSD/고급 2.5D)**: 앞머리 그림자·턱 그림자(`Multiply`)와 헤어 엔젤링(`Add`/`Screen`)은 피부·머리카락에 합치지 않고 별도 레이어로 분리해 움직임에 연동시킨다.
4. **픽셀 위치 절대 고정**: 나노바나나 분할 시 모든 파츠는 `원본.png`와 **동일한 캔버스 크기·비율·배율·픽셀 좌표**를 유지해야 한다(가운데 정렬·크롭·확대·회전 금지).
5. **캐릭터 기준 좌우 명명 & PSD 규격**: 캐릭터의 `왼`(Left) = 화면 **오른쪽**, `오른`(Right) = 화면 **왼쪽**. PSD 작업 시 8-bit RGB(sRGB), 레이어 스타일/마스크 래스터화, 중복 레이어명 금지.
6. **우회 금지 원칙**: `image-generator` API 오류(503 과부하, 쿼터 초과 등) 발생 시 임의로 스크립트 크롭·단순 마스킹으로 대체하지 말고, **즉시 중단 → `resume_plan.md` 갱신 → 원인 및 진행률 보고** 후 사용자 승인을 받는다.

---

## 작업 절차 (Step-by-Step)

### Step 1. 작업 폴더 준비 & 기준 이미지(`원본.png`) 확정
1. `<캐릭터명>-parts` 폴더를 준비하고, 이미 진행 중인 `resume_plan.md`가 있으면 먼저 읽어 완료/남은 부위를 파악한다.
2. 배경과 캐릭터는 폴더를 나눠 따로 분할한다. 캐릭터가 여럿이면 한 명에 폴더 하나다. 캐릭터 폴더에는 그 한 명만 남기고 단색 배경으로 정리한 그림을 `원본.png`로 저장한다. 크기와 자리는 원래 그림 그대로 둔다. 배경 폴더에는 빈 배경을 `배경.png`로, 움직일 물건을 하나씩 넣는다.
3. **배경은 투명 PNG**: 나노바나나 3은 투명 PNG를 낸다. 사이트나 도구가 투명을 지우고 주면(두 번까지 다시) 그 캐릭터는 단색으로 뽑는다: 기본은 마젠타 `#FF00FF`, 분홍·보라가 많으면 초록 `#00FF00`, 모든 부위에 같은 색.

### Step 2. 부위 목록 설계 & Z-순서 확정
1. `원본.png`를 `read_file`로 직접 보고, [part-catalog-and-prompts.md](./references/part-catalog-and-prompts.md)를 참고해 **실제로 그림에 있는 부위만** 추린다. 입이 보이면 입 모양(원본이 벌린 입이면 `입-다문`·`입-조금`, 다문 입이면 `입-크게`·`입-조금`)도 목록에 넣는다.
2. 후드·망토·소품 등 앞뒤 겹침이 복잡하면 **모든 파일명 앞에 두 자리 번호**(`01 뒷머리.png`, `02 ...`; 작은 번호가 뒤)를 붙여 Z-순서를 명시한다.
3. 전체 계획(작업 폴더, 배경색, 캔버스 크기, 부위 목록)을 `resume_plan.md`에 기록한다.

### Step 3. 파츠 생성
레이어는 나노바나나(`image-generator`)로만 나눈다. 기본은 Gemini 공식 사이트이고, GPT Image나 드리미나 같은 다른 곳은 사용자가 쓰라고 했을 때만 쓴다. 이미지 도구가 없으면 [나노바나나-레이어분할.md](../../../illust2anim/나노바나나-레이어분할.md)대로 웹에서 뽑는다.
- 부위마다 `원본.png`를 첨부하고 [part-catalog-and-prompts.md](./references/part-catalog-and-prompts.md)의 프롬프트 템플릿으로 한 장씩 생성한다.
- 입 모양만 다르다: `입.png`가 통과한 뒤 얼굴만 크게 자른 그림을 새 대화에 첨부하고, [나노바나나-레이어분할.md](../../../illust2anim/나노바나나-레이어분할.md)의 입 모양 지시문을 쓴다.

### Step 4. 받자마자 즉시 시각 검수 (Per-Part Gate)
생성된 모든 파츠는 저장 직후 **`read_file`로 열어 `원본.png`와 비교**한다. 하나라도 실패하면 재생성한다(**부위당 최대 3회**):
- [ ] **크기·비율·위치 일치**: 캔버스 크기/비율이 같고, 원본과 겹쳤을 때 픽셀이 어긋나지 않는가?
- [ ] **다른 부위 혼입 없음**: 팔에 옷자락, 얼굴에 눈 잔존, 앞머리에 뒷머리, 뒷머리에 앞머리·옆머리·묶은 머리 혼입이 없는가? 뒷머리 아래 끝이 얼굴의 턱선을 따라가지 않는가(얼굴 모양으로 메운 뒷머리)? 재킷에 소매, 팔에 손처럼 다른 레이어로 뽑을 것이 한 번 더 그려져 있지 않은가?
- [ ] **배경 투명**: 파일에 진짜 알파가 있는가(바둑판 무늬나 흰 바탕을 그려 넣지 않았는가)? 단색으로 뽑았으면 한 가지 색이며 그림자·그라데이션·외곽선 글로우가 없는가?
- [ ] **가려진 영역 완성 & 화풍 유지**: 덧그린 영역이 자연스럽고 원래 보이던 영역의 선화·색이 변하지 않았는가?

통과한 파츠는 즉시 `resume_plan.md`에서 완료 처리한다. (눈·눈썹·입 등 극소 부위가 3회 시도 후에도 어긋나면 건너뛰고 사용자에게 보고한다.)

### Step 5. 전체 정합성 검증 (`i2a parts`)
모든 파츠가 완성되면 아래 명령으로 배경 제거·정렬·누락을 검증한다:
```powershell
node "illust2anim/i2a.js" parts "<파츠폴더>"
```
- `원본 밖으로 나감` / `찌그러집니다` 경고 → 해당 부위 재생성 후 재실행.
- `어느 부위에도 없습니다` 경고 → 누락 부위 추가 생성 후 재실행.
- `겹친 그림` 경고 → 밑의 부위를 그 그림 없이 재생성하거나(뒷머리) 솔기를 따라 한쪽에서 지운 뒤(소매, 손목) 재실행. 원본과 겹쳐 봐서는 안 보이고 움직여야 드러난다.

### Step 6. 완료 보고
생성된 파츠 목록, 저장 폴더, `i2a parts` 검증 결과, 건너뛴/주의할 부위를 요약 보고한다. 이어서 리깅·애니메이팅까지 원하면 `illust-live2d-workflow` 또는 `spine2d-live2d-animating` 스킬로 연계한다.
