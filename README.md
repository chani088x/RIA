# RIA (Rig Image Anything)

어떤 일러스트든 본을 심어 움직이게 합니다. 캐릭터, 괴물, 사물, 배경을 가리지 않습니다. 본 애니메이션 도구와, 일러스트 한 장으로 거기까지 가는 워크플로우입니다. 자동으로 초벌을 만들고, AI 에이전트가 그림을 보고 고칩니다. 설치할 것 없이 Node.js만 있으면 됩니다.

| 폴더 | 내용 |
|---|---|
| [bone-editor](bone-editor) | 본 애니메이션 에디터(브라우저), 명령줄, MCP 서버, Unity 런타임. PSD를 읽고 메시, 가중치, IK, 흔들림, 스킨을 다룹니다. 얼굴과 머리카락은 Live2D처럼 격자와 파라미터로 휩니다 |
| [illust2anim](illust2anim) | 부위별로 나눈 그림 → 초벌 리깅 → 그림을 보고 고치기. AI 에이전트가 따라 하는 지침서 포함 |
| [.agents/skills](.agents/skills) | AI 에이전트용 스킬: 레이어 분할, 전체 작업 순서, Live2D식 애니메이팅, 기울거나 비스듬한 얼굴 리깅, 각도에 따른 입체감, 돌림 본으로 만드는 2.5D |

## 바로 써 보기

[bone-editor/index.html](bone-editor/index.html)을 Chrome이나 Edge로 열면 에디터가 나옵니다. `예제 열기`를 누르면 움직이는 예제가 나옵니다.

만든 캐릭터를 가지고 놀 때는 [bone-editor/viewer.html](bone-editor/viewer.html)을 열고 `.bones.json` 파일을 끌어다 놓습니다. 캐릭터가 마우스를 따라보고, 끌면 옮겨지고, 고개와 눈과 입을 직접 움직일 수 있습니다.

명령으로도 열 수 있습니다. 이 폴더에서 실행하세요.

```
node bone-editor/cli.js open <프로젝트.bones.json>
node bone-editor/cli.js view <프로젝트.bones.json>
```

부위별로 나눈 그림이 있으면:

```
node illust2anim/i2a.js setup
node illust2anim/i2a.js parts <부위 그림 폴더>
```

여기서 나오는 것은 초벌입니다. 같은 폴더에 생긴 `설계도.json`을 그림에 맞게 [고치고 손질](illust2anim/README.md#쓰기)해야 완성입니다.

Unity용 패키지(`Bone2D.unitypackage`)는 [Releases](../../releases)에 있습니다.

## 검사

```
node bone-editor/test.js
node illust2anim/test.js
```

## 라이선스

MIT. `illust2anim`이 설치할 때 받는 [BEN3](https://huggingface.co/PramaLLC/BEN3)는 이 저장소에 들어 있지 않으며 그쪽 라이선스(MIT)를 따릅니다.
