# dsh-animate-kit

Unofficial DeepSeek Harness (DSH) bundle for Animate 2020 workflows — inspect and rotate XFL bone subtrees, build frame contact sheets, and compare captured frames with references.

Published on npm: [dsh-animate-kit](https://www.npmjs.com/package/dsh-animate-kit)

> Not affiliated with or endorsed by Adobe. Animate is a trademark of Adobe.

## What it does

v0.2.0 provides four model-facing tools to DeepSeek Harness:

| Tool | Purpose |
|---|---|
| `an_xfl_inspect` | Read-only view of IK pose layers, joint chains, bound symbol instances, rotation constraints, State values and per-frame angle samples in an uncompressed XFL. |
| `an_xfl_rotate_joint` | Copy an XFL to a new output folder and rotate one IK joint's whole subtree. The source XFL is never modified. |
| `an_contact_sheet` | Compose a list of captured frame PNGs into a labeled PNG contact sheet for fast visual review. |
| `an_compare_frames` | Compare reference/current PNG pairs pixel-by-pixel; write a REFERENCE / CURRENT / DIFFERENCE sheet and a `.metrics.json` report. |

This is an early toolkit, not a complete animation authoring plugin. It pairs with an MCP server such as [animate-mcp](https://github.com/gekkyo/animate-mcp) for document control and frame capture; the QA tools operate on the PNG files that `capture_frame` returns.

## Requirements

- For XFL tools: an **uncompressed Animate 2020 XFL** folder (File → Save As → uncompressed XFL). FLA files are not read directly.
- For QA tools: PNG frame files, for example the paths returned by animate-mcp's `capture_frame` (up to 24 frames per call; concatenate multiple batches for a longer shot).
- DSH `0.3.0-rc.3` or a compatible newer release.
- Node.js 20+ when running tests or installing dependencies outside DSH.

## Install

### From npm

Ask DSH's plugin manager to install the bundle target `dsh-animate-kit` from the npm registry. Published versions let DSH show update availability here and update by replacing the local package version.

### From a local checkout

```powershell
git clone https://github.com/khex7/dsh-animate-kit.git
cd dsh-animate-kit
pnpm install --ignore-scripts
```

Then use **Plugins → Add plugin** in DSH Desktop and select the cloned folder, or call the bundle installer with this directory as `target`. Local-directory installs are not auto-updated; reinstall or replace the folder to pick up a newer release. The four tools are available to new turns after installation. Runtime dependencies are `@xmldom/xmldom` and `pngjs`.

## XFL bone workflow

1. In Animate 2020, save the FLA as an uncompressed XFL folder.
2. Call `an_xfl_inspect` with the XFL folder, its `DOMDocument.xml`, or its `.xfl` marker file.
3. Call `an_xfl_rotate_joint` with the `layer` and `node` names returned by inspection.
4. Open `openPath` from the result in Animate 2020. Animate recalculates and displays the edited pose; save there if you want the recalculated matrices written back.

### `an_xfl_inspect`

Returns XFL version/frame rate/timeline/layers, each IK armature, and nested joint data (`boneName`, `referenceID`, bound `libraryItemName`, State angles, angle samples, rotation constraints). `includeArrays: true` also returns raw `xArray` / `yArray`. Width/height are `null` when the XFL root omits the defaults.

### `an_xfl_rotate_joint`

| Parameter | Meaning |
|---|---|
| `source` | Source XFL path. Never modified. |
| `output` | New XFL folder path. Must not exist. A versioned name is recommended. |
| `layer` | IK pose layer name, e.g. `骨架_35`. |
| `node` | Joint name, e.g. `ikNode_96`. |
| `rotationRad` | Constant delta in radians applied to every `angleArray` sample. Use this or `rotationRadSeries`. |
| `rotationRadSeries` | One delta per sample; length must equal the joint's `angleArray` length. |
| `includeInitialPose` | Default `true`: also apply the first sample's delta to frame-1 `DOMSymbolInstance` base matrices. Set `false` to leave the first pose untouched, or put `0` first in a series. |

It edits the target and descendant `angleArray`, rotates descendant `xArray`/`yArray` about the target pivot per sample, updates the target's State angles by `poseLocations`, and optionally rotates the subtree's base matrices. The source tree is copied before writing; existing output is refused; the `.xfl` marker in the copy is renamed to match its folder.

## Frame QA workflow

Call `mcp__animate__execute_write` with `capture_frame` first, then pass the returned `path` values to these tools:

```text
an_contact_sheet({ paths: [frame1.png, frame5.png, ...], output: ".../sheet.png", columns: 4, tileWidth: 320 })

an_compare_frames({
  pairs: [
    { reference: ".../ref/5.png", current: ".../current/5.png", label: "F5" }
  ],
  output: ".../compare.png",
  tolerance: 8
})
```

### `an_contact_sheet`

- Up to 64 PNG paths; default columns = min(4, count), `tileWidth` = 320 (96–1024).
- Optional `labels` must match `paths`; otherwise a leading filename number becomes `F5` or the fallback is `F1`, `F2`, …
- Images are letterboxed in white tiles on a dark sheet. Labels are rendered with a built-in pixel font (ASCII); non-ASCII label characters appear as `?`.
- `overwrite` defaults to `false`; an existing output causes an error.

### `an_compare_frames`

- `pairs` is an array of `{ reference, current, label? }` (1–48 pairs).
- All images are first flattened onto white. A pixel is counted as changed when its largest RGB channel difference is **strictly greater than** `tolerance` (default 8).
- Returned metrics per pair: `mae` (0–255 scale, averaged over RGB channels), `rmse`, `peakChannelDiff`, `changedPixels`, `changedPercent`, `changedBoundingBox` (`{left,top,right,bottom}` or `null`), and `identical`.
- The sheet is laid out as REFERENCE / CURRENT / DIFFERENCE for each pair; the diff tile marks changed pixels red and dims sub-tolerance differences.
- A report is written beside the sheet as `<output name>.metrics.json` (for `compare.png`, `compare.metrics.json`) with summary `allWithinTolerance`, `maxMae`, `maxChangedPercent`, `averageMae` and `sizeMismatchCount`.
- Dimension-mismatched pairs are not resized; they are reported with `error: "dimension-mismatch"` and included in the sheet as placeholders. `allWithinTolerance` means every pair had zero changed pixels; it is **not** proof of artistic quality.
- `overwrite` defaults to `false` for both the sheet and its report.

## Verified behaviour

The implementation was developed against an Animate 2020 XFL exported from a symbol-bone rig:

- `an_xfl_inspect` read two armature chains, joint constraints, State values and angle samples.
- A hand-subtree rotation and a graded per-sample hand angle curve were recalculated and rendered by Animate 2020.
- A shoulder-subtree rotation made the whole arm and its attached dot follow.
- A revision produced by the registered `an_xfl_rotate_joint` tool matched the earlier validated revision on four captured frames (PNG SHA-256 identical), shown in Animate 2020.
- v0.2 QA was exercised on those real captured frames: contact-sheet composition and reference-vs-current comparison produced the PNG sheets and metrics report described above.

The sample FLA, extracted frames and experiment notes are **not** in this repository because their redistribution rights were not established. The test suite builds synthetic XFL/PNG fixtures.

## Limits (v0.2)

- XFL tools require uncompressed XFL; `.fla` is not read directly. Only `animationType="IK pose"` armatures are handled, and the named layer must contain exactly one `IKTree`. End-to-end testing covers one symbol-bone sample; inspect first for other rigs.
- XFL editing directly changes forward angle/position caches. It is not a public JSFL bone API and does not solve IK targets. Rotation-constraint violations only produce `warnings`; Animate behaviour out of range is untested.
- QA tools do not control Animate; they consume PNG files. They are pixel metrics and side-by-side sheets, not semantic or artistic acceptance.
- No automatic Animate open/save, no UI panel, no agent preset, no character design or coloring workflow.
- Not verified: reverse IK, springs, shape armatures (`ik container`), more rig shapes, complex timing, repeated open/save stability.

## Tests

```powershell
pnpm install --ignore-scripts
node --test test/*.test.mjs
```

The suite uses a synthetic XFL fixture and PNGs generated at test time; it covers XFL inspection/rotation safety and QA sheet/metric behaviour.

## Publishing (maintainers)

Releases use npm Trusted Publishing through GitHub Actions (OIDC), not an `NPM_TOKEN` secret. The workflow is `.github/workflows/publish.yml`; it runs on `v*` tags or manual dispatch, runs the test suite, checks the tag matches `package.json`, and runs `npm publish --access public`.

On npmjs.com, the package's Settings → Trusted Publisher must name `khex7` / `dsh-animate-kit` / `publish.yml` and allow `npm publish` (new connections may default to stage-publish only). After that, bump `version`, commit, create a `vX.Y.Z` tag, and push the tag. DSH can then detect the new registry version.

## Layout

```text
index.js             DSH Host plugin and tool definitions
lib/xfl.js           XFL parsing, inspection, subtree-rotation logic
lib/raster.js        PNG contact sheets, reference comparison and metrics
test/xfl.test.mjs    XFL tools tests
test/qa.test.mjs     QA image tools tests
locale/              Plugin Manager title and description
icon.svg             Original 36×36 icon
cordis.patch.yml     DSH bundle patch
```

## License

[MIT](LICENSE)
