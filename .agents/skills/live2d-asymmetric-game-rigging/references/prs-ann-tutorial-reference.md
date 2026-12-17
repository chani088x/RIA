# Reference: Asymmetric Illustration & Game Modeling #1 (Live2D PRS - Ann)

- **Source Tutorial**: [비대칭 일러스트 편하게 리깅하자 ! [ Live2D 게임 모델링 #1 ]](https://www.youtube.com/watch?v=gxCJlPIaj9s)
- **Creator**: Ann ([`@Ann_til`](https://www.youtube.com/@Ann_til)) — Live2D Official PRS (*Pave the Road to Success*) Series
- **Sample Illustration in the video**: MYAO (`@myaodayone`)

The notes below are our own short summary. Watch the video for the full walkthrough. The sample illustration belongs to its artist and is not included here.

---

## 1. Game Modeling vs. VTuber Modeling Matrix

| Aspect | VTuber (Virtual) Model | Game Live2D Model |
| :--- | :--- | :--- |
| **Target Hardware** | Streamer's dedicated high-spec PC | Diverse end-user PCs & low-spec laptops |
| **Concurrent Load** | Tracking app + OBS + game on high-end rig | Game engine, UI, video playback, effects in one client |
| **Clipping & Extra Layers** | Liberal use for max visual polish | Minimized to prevent draw-call / mask & file-size overhead |
| **Auto-Mesh Preset** | Custom high-density preset common | Built-in **`표준` (Standard)** + manual vertex thinning on rigid limbs |
| **Warp `변환의 분할수`** | Often raised (e.g., `40 × 40`) | Kept at **default**; raised selectively only if deformation breaks |
| **Parameters** | Full standardized face-tracking set | Stripped down strictly to required game motions & expressions |
| **Viewport Focus** | Usually bust-up or full-body toggle | Dictated by game UI framing (e.g., upper-body focus vs hidden legs) |

---

## 2. Cubism Editor Korean / English UI Mapping & Shortcuts

| Korean Term (Video) | English Cubism UI Term | Shortcut / Usage Note |
| :--- | :--- | :--- |
| `파일 > 통계` | `File > Statistics` | Check total ArtMesh (layer) count right after PSD import |
| `메쉬 자동 생성 > 표준` | `Auto Mesh > Standard` | `Ctrl + A` all layers first; keeps vertex count game-friendly |
| `메쉬 수동 편집` | `Manual Mesh Edit` | Edit individual ArtMeshes to thin vertices or use stroke division |
| `점 간격` | `Point Spacing` | Inside Manual Mesh Edit's Auto Preset; widen to reduce limb vertices |
| `스트로크에 의한 메쉬 분할` | `Mesh Division by Stroke` | Set width vertices (`메쉬 폭의 정점 수`) = `3` for eyelashes |
| `노란색 원 조절` | Stroke Width Handle | **`Ctrl` + Drag** yellow circle to adjust local stroke thickness |
| `그리드 보이기/끄기` | `Show/Hide Grid` | Toggle canvas grid to align eye-to-eye horizontal level |
| `회전 디포머` | `Rotation Deformer` | Use on head root to temporarily level `각도 Z` tilt |
| `베지어의 기본 형태 변형` | Reshape Base Bezier Cage | **`Ctrl` + Drag** Warp Deformer handles without moving child meshes |
| `베지어의 분할수` | `Bezier Divisions` | Setting 3 vertical lines puts a center control line on the face midline |
| `변환의 분할수` | `Conversion Divisions` | Internal mesh subdivisions of a Warp Deformer; keep default to save size |

---

## 3. Common Pitfalls & Fixes

1. **Artwork squashes while shaping the Warp Deformer to the tilted face**:
   - *Cause*: Dragging Bezier points without holding `Ctrl`.
   - *Fix*: Undo, hold **`Ctrl`**, and drag the Bezier handles/control points so only the deformer cage changes shape.
2. **Rigging `각도 X / Y` at `각도 Z = 0` after making the temporary alignment keyform**:
   - *Cause*: Forgot to keep the parameter slider parked on the temporary `각도 Z` keyform (e.g., `+30`).
   - *Fix*: Always park `각도 Z` on the temporary leveled keyform (`+30`) while building face Warp Deformers and rigging X/Y keys, and remember to clean up/finalize `각도 Z` afterward.
3. **Face centerline looks lumpy around the nose bridge/tip**:
   - *Cause*: Trying to bend a single face skin Warp Deformer around a sharp protruding nose tip.
   - *Fix*: Separate the nose onto its own layer/deformer, and curve the main face Warp Deformer smoothly along the base facial plane connecting glabella → lips → chin.
4. **Front hair looks flat and glued to the forehead during `각도 X / Y` turns**:
   - *Cause*: Putting front hair on the exact same depth plane/deformer curvature as the forehead skin.
   - *Fix*: Give front hair its own Warp Deformer shaped around a slightly more forward floating centerline to create natural air-gap parallax.
