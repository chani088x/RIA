# Commands, Warnings & Stage Verification Gates

이 리포지토리의 `i2a.js`와 `bone-editor/cli.js` 실행 명령과 단계별 통과 기준이다.

## 기본 경로 변수
명령은 리포지토리 맨 위 폴더에서 실행한다.
- `I2A`: `illust2anim/i2a.js`
- `BONE`: `bone-editor/cli.js`
- *(참고: `bone` MCP 서버가 연결돼 있으면 `BONE` CLI 대신 MCP 도구를 사용해도 된다.)*

---

## Stage 1~2: 파츠 조립 및 자동 리깅 명령

### A. 나노바나나 파츠 폴더 → 프로젝트 생성
```powershell
node "illust2anim/i2a.js" parts "<파츠폴더>"
```
- **경고 대응**:
  - `원본 밖으로 나감` / `찌그러집니다` → 해당 부위 이미지가 이동/확대됨 → 나노바나나로 재생성 후 재실행.
  - `어느 부위에도 없습니다` → 원본에 있던 요소가 누락됨 → 누락 부위 추가 생성 후 재실행.
  - `먼저 i2a setup` → `node "<I2A>" setup`을 한 번 실행.

### B. 수동 수정된 PSD 재반영
- 그림만 교체(본/키 유지): `node "<I2A>" rig "<폴더>" --keep`
- 레이어 추가/재분할 후 본부터 재구축: `node "<I2A>" rig "<폴더>"` (`다듬기.js`가 있으면 이어서 실행)
- 일반 PSD 직접 임포트: `node "<BONE>" import "<프로젝트.bones.json>" "<파일.psd>"`

---

## Stage 3: 자동 리깅 시각 검수 게이트 (Mandatory)

생성된 4장의 확인 이미지를 반드시 `read_file`로 열어 확인한다:
1. `확인-본.png` + `node "<BONE>" info "<프로젝트.bones.json>"`
   - 필수 부위 누락/혼입 여부 확인.
   - 본 방향 확인: `몸통(허리→쇄골)`, `목(쇄골→턱)`, `머리(턱→정수리)`, `팔(어깨→손)`, `다리(골반→무릎→발목)`, `머리카락(뿌리→끝단)`.
   - 얼굴 한가운데를 가로지르는 잘못된 머리카락 본이 있으면 제거(`remove`) 후 `bind`.
2. `확인-대기.png`
   - 호흡 시 관절·어깨·목에 찢어짐/구멍이 없는가?
3. `확인-눈.png`
   - 완전 감김 시 흰자/눈동자가 남지 않는가? 속눈썹이 눈 위치에 정확히 내려오는가?
4. `확인-고개.png`
   - 고개 좌우 회전 시 눈·코·입이 얼굴 윤곽 밖으로 튀어나가지 않는가?

---

## Stage 4~5: 손질(Mandatory) & 재검증 & 내보내기

- `아직 초벌입니다` → 손질이 남았다. 파츠 폴더에 `다듬기.js`를 만들고 `node "<I2A>" rig "<폴더>"`로 다시 만든다.
- `다듬기.js를 끝까지 실행하지 못했습니다` → 프로젝트는 초벌 상태다. 바로 위의 오류를 고치고 다시 만든다.
- `움직임 검사에서 걸린 것` → `다듬기.js`에서 고친다. 따로 검사: `node illust2anim/check.js "<프로젝트.bones.json>"`

> PowerShell은 인라인 JSON 큰따옴표를 제거하므로 편집 명령은 항상 **UTF-8 `.json` 파일**로 저장해 전달한다.

```powershell
# 1) 구조/본/제약/애니메이션 일괄 편집 (원자적 실행, .bak 자동 백업)
node "bone-editor/cli.js" edit "<프로젝트.bones.json>" "<편집.json>"

# 2) 핵심 구간 재렌더링 및 시각 검증
node "bone-editor/cli.js" render "<프로젝트.bones.json>" 확인-본.png --bones --grid --overwrite
node "bone-editor/cli.js" render "<프로젝트.bones.json>" 확인-대기.png --anim 대기 --times 0,0.8,1.55,2.5 --size 1400 --overwrite
node "bone-editor/cli.js" render "<프로젝트.bones.json>" 확인-눈.png --anim 눈깜빡임 --times 0,1.36,1.43 --size 1400 --overwrite
node "bone-editor/cli.js" render "<프로젝트.bones.json>" 확인-고개.png --anim 둘러보기 --times 0,1,2,3 --size 1400 --overwrite

# 3) 최종 영상 출력 (트랙 오버레이: 대기 + 눈깜빡임)
node "bone-editor/cli.js" movie "<프로젝트.bones.json>" 결과.mp4 --anim 대기 --layers 눈깜빡임 --size 1080

# 4) (선택) Unity 내보내기 / 에디터 열기
node "bone-editor/cli.js" export "<프로젝트.bones.json>" "<출력폴더>" --scale 0.5
node "bone-editor/cli.js" open "<프로젝트.bones.json>"
```

### 최종 통과 기준 (Final Sign-Off)
- [ ] 손질(`다듬기.js`)을 마쳤고 출력에 `아직 초벌입니다`가 없으며 `움직임 검사 통과`가 나옴
- [ ] 수정한 모든 부위를 재렌더링해 `read_file`로 직접 눈으로 확인함
- [ ] 찢어짐/구멍, 눈 감김 잔존 픽셀, 이목구비 얼굴 이탈 없음
- [ ] 계층 오프셋과 부드러운 커브로 로봇 같은 동시 움직임이 해소됨
- [ ] 루프 시작/끝 프레임이 매끄럽게 연결됨
- [ ] 결과 파일 경로, 고친 내용, 남은 한계(레이어 품질 등)를 사용자에게 명확히 보고함
