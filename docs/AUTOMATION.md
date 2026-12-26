# 自动化目标与 90% 验收基线

目标是让 DeepSeek Harness 用 Animate 2020 自动完成镜头制作：从分镜和已有素材出发，建好 `.fla`、做出可播放预览，并用真实抽帧和像素 QA 决定要不要修订。

“90% 自动”不能只凭感觉。下面先给出可复测的定义，再用 `pilot-01` 记录目前真正做到了哪里；**当前 pilot 还不等于 90% 达成**。

## 建议的 90% 验收口径（v0.1，待用更多镜头校准）

- **范围**：二维平面线稿/平涂素材的短镜头；角色和背景等美术素材已由设计阶段提供。片长、画幅和帧率由镜头单指定。
- **输入**：一份可执行的镜头单（分镜、时长、画幅、帧率、图层/动作要求）加真实 PNG 素材。
- **自动完成的十步**：1 检查工具和文档状态；2 新建文档并设属性；3 导入素材；4 建图层；5 放角色/背景；6 建符号与实例名；7 建关键帧和补间；8 保存并发布；9 抽帧、拼 contact sheet、算像素对比；10 根据 QA 结果修订并重新验证。
- **人工只做**：给分镜与素材、最后的美术/叙事验收、决定是否接受风格。
- **目标线**：在同一模板上连续做 10 个不同镜头，至少 9 个在**不手工改 Animate 时间轴**的情况下完成“出预览 + QA 通过”；其中允许 1 轮自动 QA 修复。另记实际耗时、失败与回退次数，不用它掩盖结果。
- **必须记录**：输入、每步工具结果、使用的修订、原始/修订帧、QA 数字、人工修改次数、已知限制。像素“没报错”或 `changedPixels` 小都不等于艺术验收通过。

## Pilot-01：1 秒弹跳镜头

这是第一条真实跑通的 Animate 2020 authoring 闭环：

| 项目 | 结果 |
|---|---|
| 镜头 | 630×350、24 fps、24 帧（1 秒）；橙色猫脸从画面左侧弹到右侧 |
| 图层 | `TITLE`（静态文字）、`BALL`（运动补间）、`BG`（背景位图） |
| 主要结构 | 1 个 movie clip（`Clip_Ball`，实例 `ball_mc`）、1 段 motion tween、3 个补间关键帧（1 / 12 / 24）、2 张导入 PNG、1 个静态文字对象 |
| 执行方式 | 全部文档编辑、抽帧、QA、保存、发布通过 animate-mcp / DSH 工具调用；**没有手工拖 Animate 界面** |
| 实际用时 | 从启动 Animate 到发布约 5 分钟（记录期间含工具用法试错；不是生产率基准） |
| 发布产物 | `.fla`、`.swf`、`.html`，24 张 Animate 抽帧 PNG，24 fps MP4 预览 |

验收证据（本仓库内）：

- [pilot-01-contact-sheet.png](pilot-01-contact-sheet.png)：F1/F6/F12/F18/F24，最终版。
- [pilot-01-before-after.png](pilot-01-before-after.png)：修复前（v1）与修复后（v2）的同帧对比。
- [pilot-01-preview.mp4](pilot-01-preview.mp4)：从 v2 抽帧编成的 630×350、24 fps、1.0 秒 H.264 预览。

本地可复用的源文件在 `E:\dsh-work\animate-automation-pilot\`：`pilot-shot.fla`、`assets/bg.png`、`assets/ball.png`、两轮 `outputs/raw*/` 抽帧及各报告。

### 这一轮实际做了什么

1. 用 `open_document type: timeline` 新建文档，设 630×350、24 fps；导入 `bg.png` 和 `ball.png`。
2. 改名/新增三层，放背景，放猫脸并 `convert_to_symbol` 成 `Clip_Ball`，给实例命名 `ball_mc`。
3. 用 `edit_tween createTween` 建 1→12→24 帧 motion tween：从 (140,170) 弹到 (315,95) 再到 (490,170)。
4. 保存 `.fla`，抽 1–24 帧，拼了第一张 contact sheet。
5. **QA 发现缺陷**：背景从画面中心开始，只覆盖右下四分之一——位图 `edit_elements add` 的 x/y 是左上角，省略坐标的居中默认不等于“对齐舞台”。第一张 sheet 能直接看到。
6. 修订：用 `edit_elements` 把 BG 的 x/y 改为 0,0；再给上升段 `sineOut`、下降段 `sineIn`。保存后重新抽帧到新的 `raw-v2/` 目录。
7. 再拼 contact sheet，看图确认背景铺满、标题可读、猫脸弹跳；对 v1/v2 同 5 帧跑 `an_compare_frames`，`changedPercent` 80.76%–89.15%，`sizeMismatchCount` 0（差异主要是背景修复造成的整幅画面变化）。生成 before/after 和 `.metrics.json`。
8. `publish` 输出 SWF/HTML；再用 ffmpeg 将 v2 的 24 张 PNG 按 24 fps 编成 MP4，ffprobe 验证 630×350、24 帧、1.0 秒。

### 本次证明了什么

- animate-mcp 的 authoring 操作可以在 Animate 2020 里真实完成“新建→素材→图层/符号→补间→保存→抽帧→发布”的整条链。
- contact sheet 能发现自动操作的实际构图错误；一次自动修订后，抽帧重新验证通过。
- `animate-shot-builder` 技能记录了这条已验证的调用顺序和坑。

### 这次还没证明什么

- **没有达到 90% 的通用自动化**：后续 batch-10 的 10 个变体仍全部在同一模板内（同一个猫脸角色、同一种弹跳）。
- 未验证复杂路径：多符号嵌套、逐帧手绘、遮罩、shape tween、摄影机、音频/口型、真实平涂角色的绑骨与逐帧表演。
- `.swf`/HTML 的兼容性未做浏览器验收；MP4 预览是从接触 sheet 同源 PNG 编的，不是直接导出的最终成片。

## Batch-02：可重复 runner 的 3 镜头验证

pilot-01 的操作顺序已经写进 `scripts/shot-runner.mjs`。脚本不依赖额外的 npm 包，直接用 newline-delimited JSON-RPC 连本地 animate-mcp 的 stdio；输入是一份 shot plan JSON。它拒绝写进非空工作目录；关键写操作由 Animate 的 `inspect_timeline` 回读，文件存在/尺寸/帧数由 ffprobe 与解码预览检查复核，最后写 `run-result.json`。这些是结构回读，不是导演/美术验收。

命令：

```powershell
node scripts/shot-runner.mjs <plan.json> --server <animate-mcp>/server/dist/index.js
```

runner 做的固定步骤：新建 timeline → 设宽高/fps/背景 → 导入素材 → 建层 → 放背景与角色 → `convert_to_symbol` → 设实例名 → 加标题文字 → 各层延长 → motion tween + ease → 回读关键帧坐标 → 保存 → publish → 按 24 帧分块 `capture_frame` → `an_contact_sheet` → 可选 ffmpeg MP4（ffprobe 复核）→ 关闭自己建的文档。

| 镜头 | 帧数 | MP4 时长 | 自动回读检查 | 耗时（含抽帧/编码） | 结果 |
|---|---:|---:|---:|---:|---|
| shot-01 | 24 | 1.000 s | 24/24 通过 | 25.5 s | 通过 |
| shot-02 | 18 | 0.750 s | 24/24 通过 | 24.6 s | 通过 |
| shot-03 | 30（分两批抽帧） | 1.250 s | 24/24 通过 | 27.5 s | 通过 |

合计：3/3 镜头、72/72 自动检查通过，约 77.6 秒；三份 contact sheet 经图像审查，背景铺满、标题正确、起止和顶点位置符合各自 plan。没有人工在 Animate 时间轴里编辑。`docs/batch-02-summary.json` 与 `docs/batch-02-shot-0*-contact-sheet.png`、`batch-02-shot-0*-preview.mp4` 是这批证据。

**失败记录**：第一次跑 shot-01 在 `edit_text` 收到 animate-mcp 的 `EBUSY` 而中止（操作很可能已生效，但 runner 当时把它当失败）；修 runner 为「遇到 EBUSY 不盲目重试，继续做回读检查，若缺则检查失败」，随后重跑 3/3 通过。之后每个镜头仍会看到 3–4 次 EBUSY 警告，但 72 个 read-back 检查全部通过。因此这是**一次工具鲁棒性修订后的 3/3**，不是“首次就 100% 干净”。首次失败现场保留在 `animate-automation-batch/shots/shot-01-attempt1-ebusy/`。

这轮证明了可以**脱离逐次模型决策**，用同一 runner 和三个 plan 批量出镜头；仍只覆盖同一模板（同一套 PNG、单符号、单个 motion tween），不能当成通用 90% 自动化。下一轮应把同模板镜头扩到 10 个、加入不同素材/节奏并记录首轮通过率和人工介入，再决定扩哪些结构。

## Batch-10：同模板 10 个变体（2026-12-26）

沿用同一个 runner，把同模板扩展到 10 份 plan：12–36 帧、3 套主角颜色与 3 套背景、正向/反向/近垂直跳、不同顶点时刻与 ease（sine / quad / cubic / quint / quart），并带 252 帧真实 Animate 抽帧。三份不同颜色的素材是 pilot 素材的 hue shift 版本；仍是同一个平面猫脸、单符号、三层、motion tween 模板。

| 镜头 | 帧数 | 自动检查 | 耗时 | 结果 |
|---|---:|---:|---:|---|
| shot-01 | 24 | 24/24 | 27.2 s | 通过（重跑） |
| shot-02 | 18 | 24/24 | 24.5 s | 通过 |
| shot-03 | 30 | 24/24 | 27.8 s | 通过 |
| shot-04 反向 | 24 | 24/24 | 26.3 s | 通过 |
| shot-05 | 36 | 24/24 | 29.3 s | 通过 |
| shot-06 晚顶点 | 24 | 24/24 | 26.5 s | 通过 |
| shot-07 近垂直 | 18 | 24/24 | 25.2 s | 通过 |
| shot-08 快镜 | 12 | 24/24 | 23.7 s | 通过 |
| shot-09 | 30 | 24/24 | 28.6 s | 通过 |
| shot-10 反向长镜 | 36 | 24/24 | 30.2 s | 通过 |

合计 **10/10 镜头、240/240 回读检查、252 帧、269.5 秒**，没有手工时间轴编辑；每帧尺寸与预览帧数（24 fps，时长 0.5–1.5 秒）都由 ffprobe 复核。总览图见 [batch-10-overview.png](batch-10-overview.png)，机器可读明细见 [batch-10-summary.json](batch-10-summary.json)。总览图经图像审查：颜色/背景组合、方向、起点终点和 peak 位置均符合 plan。

**失败与修复**：本轮第一次 shot-01 在 `inspect_timeline` 的读取上收到 EBUSY，runner 把它当空值，随后报 `Cannot read properties of undefined (reading 'layers')`；该失败现场保留在 `animate-automation-batch10/shots/shot-01-attempt1-read-ebusy/`。给只读操作加最多 3 次 EBUSY 重试后重跑 shot-01 通过，其余 9 个镜头一次通过。因此**严格首次无错是 9/10；修好 runner 后是 10/10**。这只能记为“固定模板、修补 runner 并重跑后的 smoke 结构通过”，**不能宣布原 v0.1 的 90% 验收达成**：原口径要求把像素对比纳入自动 QA 并包含一轮自动修订；本轮失败是 EBUSY 读重试，不是自动 QA 修复，视觉判断也仍靠人看图。

### v0.6 之后的计划（部分已在 v0.7 完成）

1. 把更多结构（多符号、逐层补间、逐帧）先做小规模真实试点，保留失败记录再决定是否进 runner。
2. 做第二个真正不同的模板（例如双角色/分段节奏/嘴型），另算通过率，不把它和 batch-10 的总分混在一起。
3. 继续压低 EBUSY 观察噪声：写入仍以回读为唯一判据，只读现在会重试；不要用“都完成了”遮盖首次失败。

## v0.7：多角色、属性动画与逐帧序列

runner 保留原 `hero` 单角色 plan 兼容，并增加两种结构：

- **多角色**：`actors: [{ layer, item, symbolName, instanceName, keyframes, eases }, ...]`。每个 actor 有自己的补间；图层顺序仍由 `layers`（从底到顶）决定。
- **属性动画**：motion keyframe 除了 `x/y` 还可用 `scaleX/scaleY`（**倍数**，1 = 100%）、`rotation`（度）和 `alpha`（0–100）。`edit_elements.set` 不接受 `alpha`，由 tween 首帧的颜色效果接管。`inspect_timeline` 的普通 element 字段不保证反映补间后的 rotation/alpha，验证必须看该帧的 `motionKeyframes[].values`：`Rotation_Z`、`Alpha_Amount`、`Scale_X/Y`。
- **逐帧序列**：`sequence: { layer, x, y, instanceName, frames: [{item, symbolName}, ...] }`。每张 PNG 先放进临时层并 `convert_to_symbol`，删临时层；正式层放第一帧 symbol，**先把 span 延到总帧数**（`insertKeyframe` 要求目标帧已在 span 内），再插 2..N 关键帧，逐帧 `edit_elements set.swapSymbol`。每帧只有一个元素，没有 tween。

### DUO 双角色 + 属性动画：第二个模板

同一固定尺寸 630×350、24 fps、双层猫脸、3 个背景、每镜 2 个独立 actor；每镜 5 个关键帧，使用挤压/拉伸 scale、±8–10° 旋转、淡入 alpha 和多组 ease（sine/quad/cubic/quart/quint/expo）。10 份 plan 各自有单独的 workDir/FLA/抽帧/预览：

- 修素材和 runner 并**重跑后 10/10 镜头通过、740/740 自动结构检查通过、300 帧、合计 421.8 秒**；没有手工时间轴编辑。**首轮不是这样：duo-01 早期因 EBUSY 重跑；之后 9 个方案首轮只有 5 个通过、4 个失败（见下）。不能把重跑后的 10/10 当首轮通过率。**
- 每个镜头 74 项检查：两个 actor 的每个关键帧位置 + scaleX/scaleY/rotation/alpha 的 motionKeyframes 读数、图层顺序、回读 span、符号实例、capture 帧数/尺寸/非冻结帧、contact sheet、ffmpeg/ffprobe 预览帧数等。
- 总览：[v07-duo-overview.png](v07-duo-overview.png)；机器可读明细：[v07-summary.json](v07-summary.json) 的 `duoBatch`。总览已看图：双角色位置/配色、压缩伸展、旋转和 alpha 淡入与 plan 一致。
- 本轮中 10 个 duo 并非一路无错：首次批量 5 成功、4 失败（两张 bg-mint 缺素材拷贝；duo-06 两个 actor 共用同一文件导致 import_assets 报重复；duo-10 一次只读超时）。修 assets、import 路径去重、只读超时重试后 4 个都重跑成功。此前 duo-01 也因 EBUSY 丢结果重跑，最后改成从 `.animate-mcp/runs` 的 `.result.json` 恢复只读结果。

### SPARK 逐帧序列：第三类结构

`spark-01`：8 个独立 PNG（五角/十角星形爆开再收缩，每帧一个固定 symbol），24 fps，0.333 秒。全部 8 帧的 `inspect_timeline` 回读均为**一个元素、libraryItem 等于对应 `FX_Frame_0N`**；没有 tween。检查 27/27 通过，8 张真实抽帧，MP4 8 帧。总览：[v07-spark-01-contact-sheet.png](v07-spark-01-contact-sheet.png)。

这里只跑了 1 个逐帧镜头（结构验证，不是 10 镜批量）；它证明序列路径和逐帧回读能工作，不代表任意逐帧手绘/任意帧数都已验证。v0.7 的“10/10”是修素材/runner 后重跑的结果，不是无错首轮，也不能把旧 batch-10 或 SPARK 混进同一个 90% 统计。

## v0.8：SVG 拆件角色（watchmaker 29 件）

> **2026-12-26 更正（v0.9.3）**：下文 v0.8/v0.9.1/v0.9.2 的旋转轨迹是在“把舞台枢轴当局部坐标传给 `setTransformationPoint`”的旧 bug 下产生的，实际旋转中心在画布外。这里的点名/轻摆不能当作绕颈运动证据，相关证据需在修复后重跑（见文末 v0.9.3）。

runner 新增 `svgParts` 和 `partActors`，专门处理“同一 viewBox 的拆件 SVG + manifest 枢轴”：

- `svgParts: { manifest, bboxes, layerPrefix }`：读 manifest 的 `parts` 顺序；用 `document.importFile(uri,true,false)` 逐张导入 SVG 为 Graphic；按 bbox 的 viewBox 坐标放在对应层。Animate 的 SVG 导入会裁到内容包围盒，直接放 `x=0,y=0` 不能还原原画。`bboxes` 是本次用 Edge `getBBox()` 测出的 `{ x, y }`，不是自动推导。
- `partActors: [{ layer, symbolName, instanceName, pivot:{x,y}, keyframes, eases }]`：对指定部件 `convert_to_symbol`（movie clip, center）→ 用 JSFL `document.setTransformationPoint` 设共享/自定义枢轴 → 用现有 motion tween 驱动 x/y、rotation 等。若 keyframe 未给 x/y，runner 从转换后的 Animate 回读取中心坐标。设了自定义枢轴的补间，Animate 报告的 element.x/y 会随旋转移动；验收应看 `transformationPoint` 是否固定 + `motionKeyframes[].values.Rotation_Z`，不能把 element.x/y 与静帧中心直接比。
- 29 个部件的 `edit_elements` 一次传 29 个 add op 在真实 Animate 中只正确落了 7 个后停住/错位；runner 改成一层一个 add op。这个问题说明写操作必须逐层回读。
- SVG import_assets 仍只准 PNG/JPEG/GIF/WAV/MP3；`svgParts` 分支走 animate-mcp 的 `run_jsfl`，所以需要 animate-mcp 可用。

### watchmaker-nod-01：30 帧 / 1.25 秒微表演

29 件 SVG 全部导入并摆回原位置（29/29 部件回读通过），保持 P01→P29 底到顶顺序。取头部 12 个部件（P13–P24：耳、脸底、眉、眼、鼻、眼镜、左右胡须、嘴须、放大镜、鬓、帽）转成 12 个 movie clip，设**同一个颈枢轴 (450,480)**。关键帧 1/7/13/20/30：

- 头部组 rotation：`0° → -3.2° → +1.6° → 0° → 0°`
- 帽 extra：`0° → -4.2° → +2.2° → 0° → 0°`
- ease：sineInOut ×3，尾声 linear

结果：**368/368 自动结构回读检查通过、30 张真实抽帧、30 帧 H.264 900×1200 @24fps / 1.25s**。检查含 29 个部件 libraryItem、29 层 span、12 个 pivot、60 个 rotation 关键帧值、60 个 motion offset、位置/rest 回读、layer order、capture/contact/preview，以及 3 张解码 MP4 帧与合成源帧的 MAE ≤8（实测 0.649–0.652）和 corner RGB=255,255,255，另含 30/30 帧冷打开重开逐像素一致。没有手工时间轴编辑；一次 runner 调用（含 EBUSY 只读恢复与冷打开重启）约 204.3 秒，并有 2 条 EBUSY warning。图看：F7 头组轻倾、F13 回弹、F20/F30 回到原站姿；diff 包围盒只在头部区域（F7 bbox `x=267–606, y=71–522`），F20/F30 对 F1 为 0 像素变化。F1 对拆件合成参考 PNG 的 MAE=2.109 / 3.91%（阈值 8），与上一轮 29 件重组一致。

证据：[v08-watchmaker-nod-contact-sheet.png](v08-watchmaker-nod-contact-sheet.png)、[v08-watchmaker-nod-compare.png](v08-watchmaker-nod-compare.png)、[v08-watchmaker-nod-preview.mp4](v08-watchmaker-nod-preview.mp4)、[v08-summary.json](v08-summary.json)、[v08-watchmaker-nod-qa.metrics.json](v08-watchmaker-nod-qa.metrics.json)。第一次 nod 验证失败：旧 validation 把旋转后的 element.x/y 当静帧中心比较（非中心枢轴时它会随旋转移动）；改成验 `transformationPoint` + motionKeyframes 后重跑全过。仍是单角色、单个 30 帧点头微表演；不等于任意动画的 90%。

## v0.9：partGroups 真嵌套符号 + watchmaker-look-01

> **2026-12-26 更正（v0.9.3）**：下文的头组旋转同样绕了远枢轴，`450,480` 只是被当作局部偏移传入的数值；真实中心 = 元件中心 + 该偏移。修复见文末 v0.9.3，旧旋转证据不再作为正确颈枢轴的证明。

`partGroups: [{ name, instanceName, layers, pivot, keyframes, eases }]`：把一个 `partGroup` 里各层的顶层元素用 JSFL 全部选中，`document.convertToSymbol("movie clip", name, "center")`。真实 Animate 2020 的行为：

- 新父 movie clip 落在被选层里**最上面**那层（本轮 11 个头部层 P13–P23 → `P23_sideburns` 是 host）；其余 10 个原层变空但层位保留，总层数仍是 29，顺序不变。
- 父 symbol `Head_Look_Rig` 的内部回读现在写入 `run-result.json` 的 `partGroupInternals` 并作为检查项：type=movie clip、内部 1 层、1 帧、**11 个 child instance**，顺序 `13-ears.svg … 23-sideburns.svg`。这不再是 v0.8 的“12 个顶层部件同枢轴同步”，而是真正的 Symbol 嵌套：父 symbol 一个 instance 就带着 11 个子件走。
- 随后对 host 的 single element `setTransformationPoint(450,480)` 并建单一 motion tween。`partActors` 仍可独立控制其他顶层部件（本轮 `P24_cap` 是独立 actor，帽的额外 1.1° 是人工另写的同步关键帧，不是自动父子跟随）。
- `run_jsfl` 也可能在找临时 `.jsfl` 卸载时抛 EBUSY；runner 现在按错误里的路径去读同 stem 的 `.result.json`（本轮真实恢复过 `groups=1; missing=`）而不是重跑整个 convertToSymbol（重跑会再造 symbol）。

### watchmaker-look-01：第二段 36 帧微表演

900×1200 @24fps，36 帧 / 1.5 秒，36 张抽帧；**169/169 自动结构回读检查通过**，约 166.6 秒（含冷打开重启），并有 3 条 EBUSY warning。`partGroups[0]=Head_Look_Rig`（11 层、颈枢轴 450,480）；`partActors=[P24_cap → look_cap_mc]`（同枢轴）：

- 头组 rotation @ frame 1/9/18/27/36：`0 → -3.4° → +3.0° → -1.2° → 0`，sineInOut ×3 + 尾 linear
- 帽子 rotation：`0 → -4.5° → +4.0° → -1.7° → 0`

QA：F1 对原始拆件合成图 MAE=2.109 / changed=3.91%（同 v0.8 baseline；参考图已入库为 [watchmaker-parts-reassembled-reference.png](watchmaker-parts-reassembled-reference.png)）；F9 changed=7.31%，F18=7.13%，F27=4.69%，diff bbox 仅头部；F36 对 F1 为 **0 像素差**（回到静帧）。预览 900×1200 H.264 24fps 36 帧 1.500 秒。证据：[v09-watchmaker-look-contact-sheet.png](v09-watchmaker-look-contact-sheet.png)、[v09-watchmaker-look-compare.png](v09-watchmaker-look-compare.png)、[v09-watchmaker-look-preview.mp4](v09-watchmaker-look-preview.mp4)、[v09-summary.json](v09-summary.json)、[v09-watchmaker-look-qa.metrics.json](v09-watchmaker-look-qa.metrics.json)。

第一次运行在 `partGroups` 的 `run_jsfl` 被 EBUSY 中断（结果文件里 `groups=1; missing=` 已写好）；补上 result-file 恢复后重跑全部通过。边界：仅 1 个 parent group + 1 个独立 cap actor；不是递归多级层级、不是任意 90% 自动化；空掉的 10 个层位仍保留为占位。

## 审查后修订：P0 透明预览黑底（2026-12-26）

独立只读审查抓到真实成片缺陷：Animate 的 `capture_frame` PNG 带 alpha，旧 runner 把透明 PNG 直接交给 ffmpeg 的 `yuv420p`，**v0.8/v0.9 的 watchmaker MP4 实际是黑底**，而 contact sheet/像素对比先用白底 flatten，掩盖了问题。已复核：旧 MP4 解码首/中帧的多个背景采样点都是 RGB(0,0,0)，与 QA 的白底不一致。

修复：`scripts/shot-runner.mjs` 在编码前用 `flattenOnColor(readPng(...), stage.backgroundColor)` 合成每张预览帧；watchmaker plan 的 stage 背景改为 `#FFFFFF` 以匹配原参考；ffmpeg 后用 ffmpeg 重新解码 MP4 的第 1、中、末帧，和合成源帧算 MAE，并检查无 `plan.background` 时左上角 RGB=预期背景。v0.9 的 169 项检查里，decoded 三项 MAE=0.646/0.668/0.672、corner=255,255,255，全部通过；v0.8 的 368 项重跑也通过（MAE 0.649–0.652）。旧的黑色预览证据已由新重跑覆盖，原失败现场保留在 `animate-automation-v0*/shots/*-before-p0-fix/`。

同时修了审查报告里的校验缺口：partGroup 与 actors/sequence 层冲突、group.layers 必须连续、host 必须是最上层被选层、父 symbol 内部项数与顺序回读、自定义枢轴 actor 每个 keyframe 必须显式 rotation/不支持 scale；新增 motion offset 检查，枢轴容差改为 1px，EBUSY 恢复兼容 `.result.json` 的 unlink 路径。并纠正了文案：只有“固定模板修补后 smoke 结构通过”，不是原 90% 验收达成；“左右张望”改为“小幅左右轻摆”；自动检查指结构回读，视觉判断仍人工看图。参考图 `watchmaker-parts-reassembled-reference.png` 已入库（SHA-256 `a84b691529c029562a63bfccfaccb888374af686b19eaf633322db8d1e32807e`）。

仍未验证（不要从 169/368 项通过外推）：ease 是否产生预期速度曲线、全部中间帧的轨迹/加速度、头颈接缝和遮挡/穿帮、SWF/HTML 实际播放；`publish` 的 `compilerOutput` 仍可能是 unavailable。像素 QA 仍是独立步骤，不是 runner 自动触发；参考图选择与视觉判断仍由人或审查模型完成。当前唯一多级证据仍是手工设计固定的 1 层 group；v0.10 不应急着做任意深度递归。

## 复核后补：冷打开验收（v0.9.2）

复核指出冷打开 FLA、实际播放和 ease 曲线等仍未验证，且成功运行仍有 EBUSY warnings。对最优先的冷打开项，runner 新增 `plan.coldOpen: { dir, tolerance, restartAnimate, animateExe }`：在保存、发布、预览之后关闭文档，**杀掉并重启 Animate.exe**（实测 Animate 2020 在同进程 `close_document` 后仍锁住原 FLA 路径，同一进程连续 `open_document` 4 次都失败；而重启后原路径可打开），再 `open_document` 从磁盘重开同一个已保存 FLA。打开后检查 active document、文件名、layer order，以及首帧 `inspect_timeline.layers` 与关前完全相同；随后重新抓全部帧，用 tolerance=0 对每帧的 RGBA 四通道逐像素比对。

结果：v0.9 **169/169 通过**（包括 36/36 帧完全一致，maxMae=0、mismatched=0）；v0.8 **368/368 通过**（30/30 帧完全一致，maxMae=0）。v0.9 重新打开后的抽帧、结构回读与本轮结果一致。运行仍有 **3 条 EBUSY warning**（v0.9：edit_elements、inspect_timeline:result-recovered、close_document）与 **2 条**（v0.8：edit_elements、close_document），**没有包装成零警告干净首轮**。其中一次 edit_elements EBUSY 导致部件缺失，runner 读回缺少后自动重加修复（v0.9 日志：P03_trouser_right 第一次失败，重试后补齐），然后继续完成；冷打开阶段也需要 kill/restart Animate 才能释放路径锁。这一轮是在真实试错与重试后通过，不是一次成。

仍未验证：ease 实际速度曲线、全部中间帧轨迹/加速度、接缝与穿帮、SWF/HTML 实际播放、像素 QA 的自动闭环。冷打开只关闭并重启 Animate，不代表已测试其它机器/其它版本。

## v0.9.3：修正 `setTransformationPoint` 局部坐标语义（P0）

2026-12-26 的独立复核（Minimax）指出：plan 写的是**舞台坐标**的期望关节，而 Animate 2020 的 `document.setTransformationPoint` 按**元件局部坐标**解释。旧 runner 原样传 stage pivot，实际旋转中心 = 元件静止中心 + 该值。已用 v1 银丝 motion-test 的原始回读精确复核：

- 秀兰头组 restCenter `(467.45,211.05)`，plan 目标 `(450,286)` → 实际中心 `(917.45,497.05)`；按远枢轴预测 -2.8° = `(454.02,233.37)`，Animate 回读 `(454,233.4)`；按正确颈枢轴应为 `(463.77,210.29)`。
- 秀兰围巾垂带 restCenter `(412,429.25)` + `(450,300)` → 实际中心 `(862,729.25)`，回读与远枢轴预测同样吻合。
- 因此 v0.8 / v0.9.1 / v0.9.2 的旋转轨迹不能当作“绕颈点头/左右轻摆”的验收证据；需要修复后重跑。

P0 实现：

- 新增 `lib/rig.js`：`localTransformationPoint(stagePivot, restCenter)`、`predictedCenterAfterRotation`、`impliedRotationPivot` 等纯函数。
- `shot-runner.mjs` 在 set 之前读 restCenter，传 `local = stagePivot - restCenter`；记录 `pivotMappings`；回读 `transformationPoint` 与局部值比对，并用 `restCenter + 回读局部值` 反算舞台枢轴。
- 每个旋转关键帧新增 **rotated center** 几何检查：用实际 Rotation_Z 预测中心并与 Animate 回读 x/y 比，容差 1px；同时反算隐含 pivot（小角度对回读四舍五入敏感，反算仅作角度自适应容差的辅助诊断）。错误用旧的远枢轴语义会被该检查抓住。
- 新增 `test/rig.test.mjs`（黄金数来自本次真实回读），整套 **18/18 tests** 通过。

修复后重跑银丝 2026 四人（`motion-test/`，每人 60 帧 @24fps，头组不含 neck，幅度约 ±1.8–2.0°）：秀兰 128/128、小禾 130/130、国强 126/126、老周 126/126 通过；所有旋转关键帧中心预测误差最大 0.047px，反算枢轴回到目标附近。秀兰头顶 y 在全部 60 帧恒为 108（修复前 108→131→89→118），小禾恒 105，国强 102–104，老周 103–104。四段重合成的 10 秒视频已重做；第一版坏证据保留在 `E:\dsh-work\银丝_人物SVG\motion-test-v1-neckbug`。

还没完成：v0.8/v0.9 watchmaker 的重跑与旧文档数值替换；接缝 QA、动作曲线与 2.5D 转头。P1 的 manifest `rigHints` 强制读取已在 v0.9.4 完成（见下）。当前只完成了此报告的 P0/P1 与银丝重测，不把旧 watchmaker 数据当修复后证据。

## v0.9.4：`rigHint` 强制契约（P1）

`partGroups[]` / `partActors[]` 现在可写 `rigHint: "wholeHead"`，runner 从 manifest 的 `rigHints` 解析：

- manifest `rigHints.<name>.layers` 里的**部件 id**，按 manifest 顺序映射成 runner 层名 `P##_id`；
- 如果 plan 省略 `layers` / `pivot`，自动从 hint 取值；
- 如果 plan 显式给出 `layers` / `pivot`，必须与 hint 完全一致，否则在创建文档之前失败并列出两边的差异；
- `partActors[].rigHint` 只允许解析出单个 layer，并可提供 pivot；结果记录在 `result.rigContracts`。

实测：`rig-hint-smoke-xiulan` plan 的头组只写 `rigHint: "wholeHead"`、不写 layers/pivot，真实 Animate 运行 **128/128** 通过，`result.rigContracts` 记录到 11 层与 pivot `(450,286)`。两个负例（删一层、把 pivot.x 改成 451）都在进入 Animate 前以明确错误拒绝。`test/rig.test.mjs` 新增解析测试，整套 **18/18 tests** 通过。

注意：这个契约保证 plan 与 manifest 一致，不保证 manifest 的 hint 在解剖上正确；若 hint 自己把 neck 塞进 wholeHead，仍会被如实执行。接缝 / 遮挡 QA 仍是下一步。
