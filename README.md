# 뼈대 (bone2d)

2D 캐릭터에 본을 심어 움직이는 도구와, 일러스트 한 장으로 거기까지 자동으로 가는 워크플로우입니다. 설치할 것 없이 Node.js만 있으면 됩니다.

| 폴더 | 내용 |
|---|---|
| [bone-editor](bone-editor) | 본 애니메이션 에디터(브라우저), 명령줄, MCP 서버, Unity 런타임. PSD를 읽고 메시, 가중치, IK, 흔들림, 스킨을 다룹니다 |
| [illust2anim](illust2anim) | 부위별로 나눈 그림 → 본과 애니메이션. AI 에이전트가 따라 하는 지침서 포함 |
| [.agents/skills](.agents/skills) | AI 에이전트용 스킬: 레이어 분할, 전체 작업 순서, Live2D식 애니메이팅 |

## 바로 써 보기

```
node bone-editor/cli.js open
```

브라우저에 에디터가 열립니다. `예제 열기`를 누르면 움직이는 예제가 나옵니다.

부위별로 나눈 그림이 있으면:

```
node illust2anim/i2a.js setup
node illust2anim/i2a.js parts <부위 그림 폴더>
```

여기서 나오는 것은 초벌입니다. 그림에 맞춘 [손질](illust2anim/README.md#쓰기)까지 해야 완성입니다.

Unity용 패키지(`Bone2D.unitypackage`)는 [Releases](../../releases)에 있습니다.

## 검사

```
node bone-editor/test.js
node illust2anim/test.js
```

## 라이선스

MIT. `illust2anim`이 설치할 때 받는 [BEN3](https://huggingface.co/PramaLLC/BEN3)는 이 저장소에 들어 있지 않으며 그쪽 라이선스(MIT)를 따릅니다.
