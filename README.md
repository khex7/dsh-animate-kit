# dsh-animate-kit

Unofficial DeepSeek Harness (DSH) bundle for Animate 2020 XFL bone workflows — inspect IK chains and create a new XFL revision by rotating a joint subtree.

> Not affiliated with or endorsed by Adobe. Animate is a trademark of Adobe.

## What it does

v0.1 adds two model-facing tools to DeepSeek Harness:

| Tool | Purpose |
|---|---|
| `an_xfl_inspect` | Read-only view of IK pose layers, joint chains, bound symbol instances, rotation constraints, State values and per-frame angle samples in an uncompressed XFL. |
| `an_xfl_rotate_joint` | Copy an XFL to a new output folder and rotate one IK joint's whole subtree. The source XFL is never modified. |

This is the first slice of a wider Animate collaboration toolkit. It covers XFL bone inspection and revision-safe joint editing only; it is not a general Animate authoring plugin, a character-design tool, or an IK solver.

## Requirements

- An uncompressed **Animate 2020 XFL** folder. In Animate: File → Save As → uncompressed XFL. FLA files are not read directly.
- DSH `0.3.0-rc.3` or a compatible newer release.
- Node.js 20+ when running the tests or installing dependencies outside DSH.

## Install

1. Clone this repository and install its one runtime dependency:

   ```powershell
   git clone https://github.com/khex7/dsh-animate-kit.git
   cd dsh-animate-kit
   pnpm install --ignore-scripts
   ```

2. In DSH Desktop, use **Plugins → Add plugin** and point it at the cloned folder, or call the bundle installer with this directory as `target`.
3. After installation the tools `an_xfl_inspect` and `an_xfl_rotate_joint` are available to new turns.

## Typical flow

1. In Animate 2020, save the FLA as an uncompressed XFL.
2. Call `an_xfl_inspect` with the XFL folder path (or its `DOMDocument.xml` / `.xfl` marker file).
3. Call `an_xfl_rotate_joint` with the `layer` and `node` names returned by inspection.
4. Open `openPath` from the result in Animate 2020. Animate recalculates and displays the edited pose. Save there if you want the recalculated matrices written back.

### `an_xfl_inspect`

Returns:

- XFL version, frame rate, timeline, layer list and frame counts;
- each IK armature's layer, tree name, pose locations, duration and joint count;
- nested joint data: `boneName`, `referenceID`, bound `libraryItemName`, State angles, angle samples and rotation constraints.

Optional `includeArrays: true` also returns raw `xArray` / `yArray`. If the XFL root omits default width/height, those fields are `null`.

### `an_xfl_rotate_joint`

| Parameter | Meaning |
|---|---|
| `source` | Source XFL path. Never modified. |
| `output` | New XFL folder path. Must not exist. A versioned name is recommended. |
| `layer` | IK pose layer name, for example `骨架_35`. |
| `node` | Joint name, for example `ikNode_96`. |
| `rotationRad` | Constant delta in radians, applied to every `angleArray` sample. Use either this or `rotationRadSeries`. |
| `rotationRadSeries` | One delta per sample; length must equal the joint's `angleArray` length. |
| `includeInitialPose` | Default `true`: also apply the first sample's delta to frame-1 `DOMSymbolInstance` base matrices. Set `false` to leave the first pose untouched, or put `0` first in a series. |

What it edits:

- target `angleArray` and the `angleArray` of every descendant;
- descendant `xArray` / `yArray`, rotated about the target joint's pivot per sample;
- target `State.angle` values, using the frame's `poseLocations`;
- when `includeInitialPose` applies, the subtree's frame-1 `DOMSymbolInstance` base `matrix`.

The source tree is copied to a new folder before writing. Existing output is refused. The `.xfl` marker in the copy is renamed to match the new folder name.

## Verified behaviour

The implementation was developed against an Animate 2020 XFL exported from a symbol-bone rig:

- `an_xfl_inspect` read two armature chains, joint constraints, State values and angle samples.
- A hand-subtree rotation and a graded per-sample hand angle curve were both recalculated and rendered by Animate 2020.
- A shoulder-subtree rotation made the whole arm and its attached dot follow.
- A revision produced by the registered `an_xfl_rotate_joint` tool matched the earlier validated revision on four captured frames (PNG SHA-256 identical), shown in Animate 2020.

The sample FLA, extracted frames and experiment notes are **not** in this repository because their redistribution rights were not established. Development evidence stays in the author's local workspace.

## Limits (v0.1)

- Requires uncompressed XFL; `.fla` is not read directly.
- Only `animationType="IK pose"` armatures are handled, and the named layer must contain exactly one `IKTree`.
- Tested end-to-end on only one symbol-bone sample. Other rigs may use different structures; inspect first.
- This directly edits forward angle/position caches in XFL. It is not a public JSFL bone API and does not solve IK targets. You cannot give it a wrist target and expect automatic IK.
- Rotation-constraint violations produce `warnings` but are not blocked; Animate's behaviour out of range is untested.
- No automatic Animate open/save, no rendered-frame QA, no UI panel, no agent preset, no character design or coloring workflow.
- Not verified: reverse IK, springs, shape armatures (`ik container`), more rig shapes, complex timing, repeated open/save stability.

## Tests

```powershell
pnpm install --ignore-scripts
node --test test/xfl.test.mjs
```

The suite builds its own small synthetic XFL fixture and does not require any sample from this machine. It covers inspection, constant and per-sample rotation, source file immutability, base-matrix updates, output collision refusal and constraint warnings.

## Layout

```text
index.js          DSH Host plugin and tool definitions
lib/xfl.js        XFL parsing, inspection, subtree-rotation logic
test/xfl.test.mjs Node test suite (synthetic fixture)
locale/           Plugin Manager title and description
icon.svg          Original 36×36 icon
cordis.patch.yml  DSH bundle patch
```

## License

[MIT](LICENSE)
