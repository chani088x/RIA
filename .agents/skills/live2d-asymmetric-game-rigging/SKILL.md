---
name: live2d-asymmetric-game-rigging
description: >-
  Guides Live2D Cubism game modeling optimization and asymmetric/tilted illustration rigging
  based on the Live2D PRS workflow (Ann). Use when the user asks how to rig asymmetric,
  non-symmetrical, 3/4-view, or tilted-head illustrations in Live2D; optimize Live2D models
  for games (file size, ArtMesh vertex reduction, stroke mesh division, deformer conversion
  divisions, parameter pruning vs VTuber models); align tilted face Z-axes with temporary
  keyforms and reshape Warp Deformer base Bezier cages using Ctrl; or audit PSD layers and
  Live2D parameter sets (.cdi3.json / .model3.json) for game production.
---

# Live2D Asymmetric Illustration & Game Modeling Workflow

Follow this workflow when guiding, reviewing, or auditing Live2D Cubism rigging for **asymmetric (non-symmetrical / tilted / 3/4 angle) illustrations** and **game-ready Live2D models**.

For the game vs. VTuber comparison, Korean/English Cubism UI mappings, common pitfalls, and the source video, read [prs-ann-tutorial-reference.md](./references/prs-ann-tutorial-reference.md).

In this repository the same steps run without Cubism. Read [bone2d-mapping.md](./references/bone2d-mapping.md) for what each step maps to (`설계도.json` `얼굴` cross-lines, `각도X` / `각도Y`, stroke eyelash mesh, vertex statistics).

---

## 1. Core Principles: Game Modeling vs. VTuber Modeling

Before creating meshes or deformers, establish two project constraints:

1. **File Size & Runtime Budget First**:
   - Unlike VTuber models (which run on a single streamer's high-spec PC), game models must run smoothly without lag on low-spec user laptops alongside game UI, video, audio, and engine logic.
   - Every extra ArtMesh vertex, clipping mask, extra layer, and Warp Deformer **Conversion Division (`변환의 분할수`)** directly increases file size and runtime vertex cost.
2. **Player Gaze & Screen Exposure (`시선 집중 영역`)**:
   - Identify which part of the character is actually visible on screen (e.g., dialogue/rhythm games that mainly frame the **face and upper body**).
   - Concentrate rigging clarity and vertex budget on high-visibility zones; avoid heavy mesh density or complex deformers on off-screen or low-visibility parts (such as lower body/legs).

---

## 2. Step-by-Step Workflow

### Phase 1: ArtMesh Base Setup & Vertex Optimization

1. **Inspect Layer Count**:
   - Upon importing the PSD, check `파일(File) > 통계(Statistics)` and review the **ArtMesh count** (layer count) to gauge baseline model complexity.
2. **Batch Auto-Mesh with `표준` (Standard) Preset**:
   - Select all layers (`Ctrl + A`) -> click **메쉬 자동 생성 (Auto Mesh Generation)**.
   - Choose Cubism's built-in **`표준` (Standard)** preset rather than dense VTuber presets to keep initial vertex counts lean.
3. **Reduce Vertices on Non-Twisting Parts**:
   - Classify parts by **twisting/physics deformation**, NOT by simple joint rotation:
     - **Reduce vertices**: Torso, arms, legs (parts driven mainly by joint **Rotation Deformers** without internal twisting). Enter **메쉬 수동 편집 (Manual Mesh Edit)** -> open **오토 처리 프리셋 (Auto Preset)** -> **widen 점 간격 (Point Spacing)**.
     - **Keep vertices**: Hair strands, ribbons, skirts, accessories that bend/wave via **Physics (`물리 연산`)**.
4. **Rebuild Precision Curves with `스트로크에 의한 메쉬 분할` (Eyes / Eyelines)**:
   - For eyelashes/eyelines requiring clean curvature and 3D deformation:
     1. Enter **메쉬 수동 편집** -> erase auto-generated vertices with the **지우개 (Eraser)** tool.
     2. Select **스트로크에 의한 메쉬 분할 (Mesh Division by Stroke)** and draw along the eyelash centerline.
     3. Set **메쉬 폭의 정점 수 (Vertices across mesh width) = `3`**.
     4. Drag **green points (`초록색 점`)** to refine curve tilt and flow.
     5. Tune **메쉬 폭 (Mesh Width)** and **반복 간격 (Repeat Interval)** for smooth bending without over-inflating vertex count.
     6. Hold **`Ctrl` + drag yellow circles (`노란색 원`)** to taper local thickness where the eyeline narrows (e.g., inner eye corner).

---

### Phase 2: Prune VTuber-Specific Default Parameters

Cubism's default parameter list targets face-tracking VTuber rigs. Audit against the game's motion spec and delete unused parameters early:

- **Common Candidates to Delete**:
  - `수줍음` (`ParamCheek` / Blush) if unused.
  - Default `머리카락 흔들림 앞 / 옆 / 뒤` (`ParamHairFront/Side/Back`) when custom per-part physics parameters will be created separately.
  - Unused brow axes such as `눈썹 좌우` (Brow L/R X) and `눈썹 각도` (Brow Angle), keeping only `눈썹 위아래` (Brow Y) and `눈썹 변형` (Brow Form) for emotion expressions.
  - `입 변형` (`ParamMouthForm`) and `입 여닫기` (`ParamMouthOpenY`) **if** the game has no live lip-sync and instead switches mouth expression layers via opacity On/Off during special motions.
- **Common Candidates to Keep**:
  - `각도 X / Y / Z` (`ParamAngleX/Y/Z`)
  - `눈 깜빡임 좌 / 우` & `눈동자 X / Y` (keep Left/Right separated if special motions include **winks**)
  - `눈썹 위아래 / 변형 좌 / 우` (keep Left/Right separated if expressions include **one-sided brow twists**)
  - `몸 회전 X / Y / Z` (`ParamBodyAngleX/Y/Z`) and `호흡` (`ParamBreath`)

> **Programmatic Audit Tip**: When the user provides an exported `.cdi3.json` or `.model3.json` in a workspace, inspect its `Parameters` array against the rules above to flag unused default VTuber parameters.

---

### Phase 3: Analyze 3D Facial Volume (`얼굴 십자선` & Layer Depth)

Before shaping deformers on a 3/4 or asymmetric face, map three 3D structural elements:

1. **Facial Cross-Lines (`얼굴 십자선`)**:
   - **Horizontal line (`가로선`)**: Straight line connecting both eyes (eye corner to eye corner).
   - **Vertical centerline (`세로선`)**: Curved 3D axis connecting **Glabella (`미간`) → Nose (`코`) → Lips (`입술`) → Chin (`턱`)**.
   - **Nose-Lip-Chin Plane Tip**: Imagine placing an index finger straight from nose tip to chin tip—the lips sit right along that inclined connecting plane.
2. **Front Hair Floating Volume (`앞머리 공간감`)**:
   - Front hair is rarely glued flat to the forehead in 2D art; it floats slightly in front of the forehead with an air gap.
   - Treat the front hair's vertical centerline as a **separate, more forward curved plane** than the skin's facial centerline to produce convincing 3D parallax.
3. **Nose Layer Separation (`코 레이어 분리`)**:
   - Ensure the nose is separated onto its own layer from the base face skin. This allows the main face Warp Deformer to follow the smooth underlying sphere (glabella → philtrum/lips → chin) while the nose generates independent protruding depth.

---

### Phase 4: Asymmetric Face Rigging (`임시 각도 Z 정렬` + `Ctrl` Base Bezier Shaping)

When an illustration is drawn without a symmetry ruler and the head is naturally tilted:

1. **Align Head Z-Tilt Using a Temporary `각도 Z` Keyform**:
   - Create a head **회전 디포머 (Rotation Deformer)** (hold `Ctrl` to place its pivot/angle cleanly).
   - Turn ON **그리드 보이기/끄기 (Show/Hide Grid)** in the canvas toolbar.
   - Add a **temporary keyform on `각도 Z`** (e.g., at **`+30`**). *Remember this keyform is temporary for alignment!*
   - At `각도 Z = +30`, rotate the head Rotation Deformer until **the line connecting the corners of both eyes is parallel to the horizontal grid lines**.
2. **Stay on the Aligned Keyform (`각도 Z = +30`)**:
   - Keep the parameter cursor parked on `각도 Z = +30` (the horizontally leveled state) throughout Warp Deformer creation and `각도 X / Y` face rigging.
3. **Reshape Warp Deformer Base Bezier Cages with `Ctrl`**:
   - Group major head Warp Deformers cleanly: **눈 전체 (All Eyes) / 앞머리 (Front Hair) / 얼굴 (Face) / 뒷머리 (Back Hair)**.
   - **Keep `변환의 분할수` (Conversion Divisions) at default**: Do NOT raise to `40 × 40` upfront. Only increase selectively later if an actual deformation creases or stutters.
   - *(Optional preference)* Set **베지어의 분할수 (Bezier Divisions)** so there are **3 vertical lines** (a central vertical control line plus left/right edges), making it easy to align the middle vertical line to the facial centerline.
   - **Hold `Ctrl` while dragging Bezier handles/points**:
     - Dragging *without* `Ctrl` distorts the child ArtMeshes inside.
     - Dragging **with `Ctrl` held down** reshapes **only the outer Warp Deformer's base Bezier cage** to match the 3D facial cross-lines and tilt while leaving the internal artwork untouched.
4. **Rig `각도 X / Y` Naturally**:
   - With `각도 Z = +30` active and the base Bezier cages already conformed to the character's 3D cross-lines, rig `각도 X` and `각도 Y` just like a standard symmetrical model—no guesswork or skewed axes.
   - Once face X/Y rigging is complete, clean up or finalize the actual `각도 Z` rotation keyforms.

---

## 3. Verification Checklist

Use this checklist to validate a rig plan, PSD specification, or completed `.cmo3` / exported model:

- [ ] **Mesh Budget**: `표준` preset used as baseline; rotation-only parts (arms/torso/legs) have widened point spacing; physics parts (hair/ribbons) retain sufficient vertices.
- [ ] **Eye Stroke Mesh**: Eyelashes rebuilt via `스트로크에 의한 메쉬 분할` with width vertices = `3` and tapered corners (`Ctrl` + yellow circle).
- [ ] **Parameter Hygiene**: Unused VTuber tracking defaults (`수줍음`, default hair physics placeholders, unused brow/mouth axes) removed according to game motion spec; L/R eye & brow separation preserved if winks/asymmetric emotes are planned.
- [ ] **Deformer Overhead**: Warp Deformer `변환의 분할수` left at default unless a specific deformer exhibited distortion.
- [ ] **Asymmetric Alignment**: Head Z-tilt leveled against canvas Grid on a temporary `각도 Z` keyform (eye-line parallel to horizontal grid) before shaping child Warp Deformers.
- [ ] **3D Base Bezier Fit**: Warp Deformer cages shaped using **`Ctrl` + drag** (zero artwork distortion at rest) to match the eye horizontal line, glabella-nose-lip-chin centerline, separated nose depth, and floating front-hair plane.
