# Live2D / Spine2D Part Catalog & Nanobanana Prompt Templates

`i2a parts` 및 Spine2D/Live2D 표준에 맞춘 **부위별 파일명, Z-순서, 오버페인팅(덧그리기) 기준, 나노바나나(`image-generator`) 영문 프롬프트 사전**이다.

---

## 1. 공통 프롬프트 템플릿 (`image-generator`)

항상 `원본.png`를 참조 이미지로 첨부하고 `{PART}` / `{DESCRIPTION}`만 치환한다:

```text
Edit this illustration. Output ONLY the character's {PART}: {DESCRIPTION}.
Rules:
- Keep the exact same canvas size, aspect ratio, framing and scale as the input. The part must stay at exactly the same pixel position. Do not center, crop, zoom or rotate it.
- Erase everything that is not this part and leave it fully transparent. Return a real PNG with an alpha channel. Do not paint a checkerboard pattern, a white or colored backdrop, a shadow, an outline glow or any text.
- Where this part was hidden behind something else, paint the hidden area so the part is complete, continuing the original line art, colors and shading.
- Do not redraw or restyle the visible area. Keep the original lines and colors exactly.
```

- 나노바나나 3은 투명 PNG를 낸다. 사이트나 도구가 투명을 지우고 주면(두 번까지 다시) 그 캐릭터는 단색으로 뽑는다: 기본은 마젠타 `#FF00FF`, 분홍·보라가 많으면 초록 `#00FF00`, 모든 부위에 같은 색. 그때는 투명을 말하는 문장을 `fill it with flat pure magenta #FF00FF. No gradient, no shadow, no outline glow, no text.`로 바꾼다.

---

## 2. 표준 파츠 목록 & 부위별 `{DESCRIPTION}` 사전

> **좌우는 캐릭터 기준**: 캐릭터의 `왼`(Left) = 화면 **오른쪽(viewer's right)**, `오른`(Right) = 화면 **왼쪽(viewer's left)**.
> **명시적 Z-순서**: 자동 순서 대신 직접 고정할 때는 **모든 파일** 앞에 `01 `, `02 `... 두 자리 번호를 붙인다(작은 번호가 뒤).

### A. 머리카락 & 머리 장식
| 파일명 | 오버페인팅 & 분할 핵심 | `{DESCRIPTION}` 예시 |
|---|---|---|
| `뒷머리.png` | 머리·목·몸통 뒤에 가려진 영역까지 한 덩어리로 완성. 앞머리·옆머리·묶은 머리는 넣지 않는다. 얼굴이 가리던 자리는 둥근 뒤통수의 안쪽(그늘진 머리, 가닥 끝 없음)이다. 얼굴 모양으로 메우지 않는다: 아래 끝이 턱선을 따라가면 고개를 돌릴 때 머리카락으로 된 턱이 삐져나온다. 목덜미에서 끝나거나 등 뒤로 곧게 내려온다. 가르마, 앞머리, 옆머리의 무늬가 남아 있으면 앞의 것이 움직일 때 같은 그림이 밑에서 드러난다 | `back hair, all the hair falling behind the head, neck and body as one complete continuous shape including the area hidden behind the head and torso; where the face was, paint the inside of the back of the head: a round skull shape with the shaded underside of the hair and no strand tips. Do not include bangs, the hair parting, side locks or tied tails. Do not fill the face-shaped hole: the hair must not end along the jaw or chin line, it ends at the nape or falls straight down behind the neck` |
| `왼묶은머리.png`, `오른묶은머리.png` | 뒤나 옆으로 묶은 머리. 묶은 자리부터 끝까지 한 장, 뒤통수는 뺀다. 고개를 돌리면 뒤통수 뒤로 숨거나 드러난다 | `only the tied ponytail from the hair tie to its tip as one complete piece, without the hair on the back of the head` |
| `앞머리.png` | 이마 앞머리·옆머리·가슴 앞 가닥 포함 (뒷머리 제외) | `front bangs and side hair locks falling in front of the face and shoulders, excluding the back hair` |
| `머리장식.png` (`머리장식 1.png`, `2.png`...) | 후드·헤일로·리본·동물귀 등 앞/뒤가 나뉘면 번호로 분리 | `head accessory ({구체적 묘사}), complete shape including hidden attachment areas` |
| `안경.png` | 있을 때만 분리 | `glasses frames and lenses only` |

### B. 얼굴 & 이목구비 (2.5D·눈깜빡임 핵심)
| 파일명 | 오버페인팅 & 분할 핵심 | `{DESCRIPTION}` 예시 |
|---|---|---|
| `얼굴.png` | 귀 제외. 눈·눈썹·코·입을 지우고 피부색으로 메움. 앞머리 아래 이마·정수리까지 연장 | `head skin without ears; completely remove the eyes, eyebrows, nose and mouth and fill them cleanly with matching skin tone (keep blush); extend the forehead and top of the head hidden under the bangs` |
| `왼흰자.png` | 캐릭터 왼쪽 눈(화면 오른쪽) 흰자만. 홍채 제거 후 흰색 채움, 속눈썹 아래까지 연장 | `the white sclera of the character's left eye (viewer's right) only, with the iris and pupil removed and filled clean white, slightly extended under the eyelashes` |
| `오른흰자.png` | 캐릭터 오른쪽 눈(화면 왼쪽) 흰자만 | `the white sclera of the character's right eye (viewer's left) only, with the iris and pupil removed and filled clean white, slightly extended under the eyelashes` |
| `왼눈동자.png` | 캐릭터 왼쪽(화면 오른쪽) 홍채·동공·하이라이트와 자신의 테두리선. 눈꺼풀에 잘린 위아래까지 완전한 원형 | `the iris, pupil, eye highlights and the iris's own outline of the character's left eye (viewer's right) as a complete round shape, extending the top and bottom parts cut off by the eyelids` |
| `오른눈동자.png` | 캐릭터 오른쪽(화면 왼쪽) 홍채·동공·하이라이트와 자신의 테두리선 | `the iris, pupil, eye highlights and the iris's own outline of the character's right eye (viewer's left) as a complete round shape, extending the top and bottom parts cut off by the eyelids` |
| `왼눈동자-빛.png` / `오른눈동자-빛.png` | 하얀 반사광이 따로 있을 때만. 눈동자와 함께 눈 모양 안에서만 보인다 | `only the white catchlight of the character's left/right eye (viewer's right/left)` |
| `왼속눈썹.png` | 캐릭터 왼쪽(화면 오른쪽) **위 속눈썹 덩어리만**. 눈동자 테두리선, 눈 둘레의 가는 선, 쌍꺼풀 선은 뺀다 | `only the thick upper eyelash mass of the character's left eye (viewer's right), including the pointed outer corner; exclude the iris outline, thin eye contour lines, eyelid crease, lower lashes and eyebrow` |
| `왼아래속눈썹.png` | 캐릭터 왼쪽(화면 오른쪽) 아래 속눈썹만. 깜빡일 때 위로 올라온다 | `only the lower eyelash line of the character's left eye (viewer's right); exclude the upper eyelashes, iris outline and eyelid crease` |
| `오른속눈썹.png` | 캐릭터 오른쪽(화면 왼쪽) **위 속눈썹 덩어리만**. 눈동자 테두리선, 눈 둘레의 가는 선, 쌍꺼풀 선은 뺀다 | `only the thick upper eyelash mass of the character's right eye (viewer's left), including the pointed outer corner; exclude the iris outline, thin eye contour lines, eyelid crease, lower lashes and eyebrow` |
| `오른아래속눈썹.png` | 캐릭터 오른쪽(화면 왼쪽) 아래 속눈썹만. 깜빡일 때 위로 올라온다 | `only the lower eyelash line of the character's right eye (viewer's left); exclude the upper eyelashes, iris outline and eyelid crease` |
| `왼눈썹.png` / `오른눈썹.png` | 앞머리에 가린 끝부분까지 완성 | `the character's left/right eyebrow (viewer's right/left) only, completing any part hidden under bangs` |
| `코.png` | 코 선/점/그림자만 | `the nose line and subtle nose shadow only` |
| `입.png` | 입 선·입술·입안 | `the mouth only, keeping exact expression and position` |
| `입-다문.png` / `입-조금.png` / `입-크게.png` | 입이 여닫힐 때의 본보기 모양. `i2a`가 윤곽을 재서 벌린 입 그림을 메시로 변형한다. 원본이 벌린 입이면 다문(필수)·조금, 다문 입이면 크게(필수)·조금 | 얼굴만 자른 그림으로 새 대화에서 뽑는다. 지시문은 `illust2anim/나노바나나-레이어분할.md`의 입 모양 표 |
| `왼귀.png` / `오른귀.png` | 머리카락에 가린 부분까지 완성 | `the character's left/right ear (viewer's right/left), completing hidden areas behind hair` |
| `귀걸이.png` | 있을 때만 분리 (좌우 분리 권장) | `the character's earring(s) only` |

### C. 목 · 상체 · 팔 · 하체 · 소품
| 파일명 | 오버페인팅 & 분할 핵심 | `{DESCRIPTION}` 예시 |
|---|---|---|
| `목.png` | **턱 위로, 옷깃 안쪽으로 길게** 연장 (고개 돌릴 때 구멍 방지) | `neck and upper collarbone skin, extended generously upward behind the chin and downward inside the collar` |
| `상의.png` | 몸통 윗옷(팔·소매·머리카락 제외). 가려진 어깨·가슴 영역 완성 | `upper torso clothing and torso skin only (excluding sleeves/arms, hair and accessories), painting in areas hidden behind arms and hair` |
| `목장식.png` | 리본·넥타이·스카프·목걸이 등 | `neck ribbon/collar accessory only, completing hidden knot area` |
| `왼팔.png` / `오른팔.png` | 어깨~손끝(소매·장갑 포함). 어깨는 옷 안쪽까지 둥글게(Ball-and-Socket) 연장 | `the character's left/right arm (viewer's right/left) from shoulder to fingertips including sleeve and hand, extending the rounded shoulder joint under the torso` |
| `하의.png` | 치마·바지. 상의·팔에 가린 허리 상단까지 연장 | `skirt/pants only, extending the waist area hidden under the top and arms` |
| `왼다리.png` / `오른다리.png` | 다리 하나씩(양말 포함). 하의 안쪽과 겹친 부분 연장 | `the character's left/right leg (viewer's right/left) including socks/barefoot, extending upper thigh inside the pants/skirt` |
| `하의-안감.png` | 밑단 안쪽으로 보이는 치마 뒷면(있을 때만). 다리 뒤에 놓인다 | `only the inner back side of the skirt visible below the front hem, continued behind the legs` |
| `왼신발.png` / `오른신발.png` | 발목 입구부터 밑창까지 전체. 입구 안은 어둡게 | `the character's left/right shoe (viewer's right/left), complete from the cuff to the sole, with the leg removed and the inside of the opening painted as a dark shadow` |
| `왼신발-앞.png` / `오른신발-앞.png` | **부츠면 필수.** 원본이 아니라 받은 `신발.png`를 첨부해서 입구 안쪽과 뒤 테두리만 지운다. 순서가 `신발 → 다리 → 신발-앞`이 되어 다리가 속으로 들어간다 | 지시문 전체는 `illust2anim/나노바나나-레이어분할.md`에 있다 |
| `상의-옷깃.png`, `하의-뒤자락.png` 등 | 늘어진 천. 이름에 깃·리본·넥타이·스카프·망토·자락·프릴·레이스가 들어가면 천처럼 흔들린다. 밑옷에서는 지우고 이어 그린다 | `only the shirt collar / the loose back flap of the skirt, completing hidden areas` |
| `왼다리-고리.png`, `상의-지퍼고리.png` 등 | 매달린 단단한 것. 이름에 고리·방울·펜던트·열쇠·지퍼가 들어가면 휘지 않고 추처럼 흔들린다 | `only the thin strap and metal clip, extending the top end a little upward` |
| `꼬리.png` / `날개.png` / `소품.png` | 있을 때만. 연결부 연장 | `the character's tail/wings/held prop ({구체적 묘사}) only, completing hidden areas` |

---

## 3. 까다로운 케이스 분할 전략 (Edge Cases)

1. **후드(Hood) / 망토 / 감싸는 의상**:
   - 반드시 **뒤쪽 안감(얼굴 뒤)**과 **앞쪽 테두리(얼굴 앞)** 2장으로 분리한다(예: `03 머리장식 2.png` 어두운 후드 안쪽 + `18 머리장식 3.png` 얼굴 구멍이 뚫린 바깥 후드).
2. **두 손으로 잡은 소품(주사위·무기·인형)**:
   - `소품.png`를 별도 레이어로 빼고, 소품 뒤로 가린 손바닥/상의를 덧그린다. 소품 위에 올라간 손가락은 팔 레이어에 포함시켜 소품보다 앞 Z-순서에 둔다.
3. **겹친 다리 / 앉은 자세**:
   - `다리.png` 한 장으로 두지 말고 반드시 `왼다리.png`, `오른다리.png`로 분리하며, 뒤쪽 다리의 가려진 영역을 덧그린다.
4. **엔젤링(헤어 하이라이트) / 앞머리 그림자 (고급 2.5D용, 선택)**:
   - Live2D급 조명 시차를 원하면 앞머리에서 하이라이트와 이마 그림자를 별도 레이어로 분리할 수 있다(단, `i2a parts` 자동 인식 대신 `bone-editor` 슬롯으로 추가).
