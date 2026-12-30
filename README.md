# dsh-animate-kit

非官方 DeepSeek Harness（DSH）插件包，面向 Animate 2020 工作流：检查并旋转 XFL 骨骼子树、生成带标签的抽帧 contact sheet、逐像素对比参考帧与当前帧。

npm 包：[dsh-animate-kit](https://www.npmjs.com/package/dsh-animate-kit)

> 与 Adobe 无关联，也未获其认可。Animate 是 Adobe 的商标。

## 功能

> v0.10.1：兼容声明更新到 DSH `^0.4.0-rc.1`；工具和技能内容与 v0.10.0 相同。仍在 DSH 0.3 上使用时请选 v0.10.0。详见 [docs/V0101-DSH04-COMPAT.md](docs/V0101-DSH04-COMPAT.md)。

v0.10.1 提供五个面向模型的工具、两个内置技能和一个支持多角色、属性补间、逐帧序列、SVG 拆件角色与嵌套符号群组的自动镜头 runner：

| 工具 | 用途 |
|---|---|
| `an_xfl_inspect` | 只读查看未压缩 XFL 中的 IK pose 层、关节链、绑定的元件实例、旋转约束、State 值和逐帧角度采样。 |
| `an_xfl_rotate_joint` | 把 XFL 复制到新的输出文件夹，并旋转一个 IK 关节的整棵子树。源 XFL 不会被修改。 |
| `an_xfl_animate_bones` | **多关节骨骼动画**：对已有 XFL IK 骨架的多条关节轨道（度或弧度逐采样序列）一次写入，输出一个新的 XFL 动画修订。 |
| `an_contact_sheet` | 把一组抽帧 PNG 拼成带帧标签的 PNG contact sheet，方便快速做视觉检查。 |
| `an_compare_frames` | 逐像素比较参考帧与当前帧，输出 REFERENCE / CURRENT / DIFFERENCE 对比图和 `.metrics.json` 报告。 |

这是一个早期工具集，不是完整的动画制作插件。文档控制和抽帧可搭配 [animate-mcp](https://github.com/gekkyo/animate-mcp) 一类 MCP 服务使用；质检工具处理 `capture_frame` 返回的 PNG 文件。

### 内置技能 `animate-xfl-workflow`

插件加载时会通过 DSH 的 skill 注册表注册一个随包技能（源文件 `skills/animate-xfl-workflow/SKILL.md`）。它告诉模型：先 `an_xfl_inspect` 再选择 `layer`/`node`，旋转必须写到新的 XFL 修订，之后让 Animate 重算并抽帧，再用 contact sheet 与像素对比检查；它还列出了限制、边界和不要夸大的验证说法。

skill 是模型按需加载的说明，不是执行器——真正的操作仍由五个工具完成。模型可自动加载它，也可以用 `/animate-xfl-workflow` 显式调用。若当前部署没有 skills 服务，插件仍会正常注册五个工具，只是这个技能不会被注册。

### 内置技能 `animate-shot-builder`

第二个随包技能（`skills/animate-shot-builder/SKILL.md`）记录已经真实跑通的 Animate authoring 顺序：用 animate-mcp 新建 timeline、导入素材、建图层/符号、加补间、保存与发布、抽帧、视觉 QA 和修订。它来自一个 630×350、24 fps、24 帧的弹跳镜头 —— 全部文档编辑通过工具完成，contact sheet 发现背景位置错误后修正并重新抽帧验证。

自动化目标和 90% 验收口径见 [docs/AUTOMATION.md](docs/AUTOMATION.md)。目前是 pilot-01、batch-02、batch-10、v0.7 双角色/逐帧试点、v0.8 watchmaker SVG 拆件点头与 v0.9 嵌套头部组小幅左右轻摆的有限路线证明，**不等于**通用动画已经达到 90% 自动化。

### 自动镜头 runner（实验）

`scripts/shot-runner.mjs` 把已经验证的 authoring 顺序变成了可重复的 shot plan runner。它直接通过 stdio 调用本地 animate-mcp，零额外 npm 依赖；需要传入 animate-mcp 的 `server/dist/index.js` 路径，以及 MP4 预览用的 ffmpeg（plan 的 `preview.ffmpegPath` 或 `FFMPEG_PATH`）。

```powershell
node scripts/shot-runner.mjs <plan.json> --server <animate-mcp>/server/dist/index.js
```

v0.6 在单符号模板上跑过 10 镜（240/240 检查、252 帧；首次无错 9/10，补上只读 EBUSY 重试后 10/10）。v0.7 增加：

- `actors[]`：多个独立角色层，各自运动补间，按 `layers` 排 z 序
- 属性补间：`scaleX/scaleY`（倍数）、`rotation`（度）、`alpha`（0–100）
- `sequence`：同一层逐帧换 symbol 的逐帧序列路径（每帧一个元素、无 tween）

新结构已真实跑过：DUO 双角色模板 10/10 镜头、740/740 检查、300 帧；SPARK 8 帧逐帧序列 27/27 检查。证据见 [v07 总览](docs/v07-duo-overview.png)、[逐帧抽帧](docs/v07-spark-01-contact-sheet.png) 和 [v07-summary.json](docs/v07-summary.json)。它仍是限定素材模板（背景、平面 PNG、可用的 motion tween/逐帧 symbol），不是任意动画生成器。

v0.8 增加 SVG 拆件角色路径：

- `svgParts`：按 `parts-manifest.json` 的顺序把同 viewBox 的拆件 SVG 导入为 Graphic，按 bbox 偏移摆回 29 个有序图层
- `partActors`：把指定部件转成 Movie Clip，用 `setTransformationPoint` 设共享或自定义枢轴，再做 motion tween

已在 `watchmaker-nod-01` 上跑通：29 件 SVG 导入、12 个头部部件共用以 `(450,480)` 为颈枢轴的补间，30 帧 / 1.25 秒点头回弹微表演；368/368 检查通过。**注意：v0.8 的旋转轨迹受 v0.9.3 修正的枢轴语义 bug 影响，只能作结构/预览历史证据，不能当绕颈点头的证明，需重跑。** 见 [v08 总览](docs/v08-watchmaker-nod-contact-sheet.png)、[对比图](docs/v08-watchmaker-nod-compare.png)、[预览](docs/v08-watchmaker-nod-preview.mp4)、[v08-summary.json](docs/v08-summary.json)。

v0.9 增加 `partGroups`：把多个部件层真正转换成一个父 Movie Clip（`Head_Look_Rig` 内含 11 个 child instance），父 symbol 设共享枢轴后只驱动一个 actor。`watchmaker-look-01` 是第二段 36 帧 / 1.5 秒小幅左右轻摆：169/169 检查通过、36 张抽帧、终帧与初帧 0 像素差；帽子是人工另写关键帧的独立 actor，不是自动次级绑定。**同样：v0.9 旧旋转轨迹受枢轴语义 bug 影响，仍需重跑；169/169 只是旧结构证据。** 见 [v09 总览](docs/v09-watchmaker-look-contact-sheet.png)、[对比图](docs/v09-watchmaker-look-compare.png)、[预览](docs/v09-watchmaker-look-preview.mp4)、[v09-summary.json](docs/v09-summary.json)。

**P0 已修（2026-12-26）**：透明抽帧直接编码为 yuv420p 会让预览变黑底；现在 runner 按 `stage.backgroundColor` 先合成 alpha 再编码，并重新解码 MP4 的第 1/中/末帧与合成源帧比对。v0.8/v0.9 watchmaker 预览已用白底重跑，169/169 与 368/368 包含解码 QA；旧黑色预览归档在 `*-before-p0-fix`。这些“检查通过”指结构回读和文件格式，不是艺术验收；原 90% 验收仍未达成。

**v0.9.2 冷打开验收**：runner 会关闭保存的 FLA，重启 Animate 进程，再从磁盘重新打开，回读关键结构并重新抓全部帧，与关前逐像素比较。v0.9 是 36/36 帧完全一致，v0.8 是 30/30 帧完全一致（tolerance 0，maxMae 0）。成功运行仍有 3 / 2 条 EBUSY warnings；详情与控制情况见 [AUTOMATION.md](docs/AUTOMATION.md) 的冷打开验收一节。ease 曲线、中间帧轨迹、接缝、SWF/HTML 播放仍未自动验证。

**v0.9.3 枢轴语义修正（P0）**：`document.setTransformationPoint` 接的是元件局部坐标，不是 plan 里的舞台坐标。v0.8–v0.9.2 直接传舞台 pivot，使实际旋转中心变成“元件中心 + plan pivot”，所以头是在绕远处画大弧而不是绕颈转。v0.9.3 现在先读 restCenter，传 `local = stagePivot - restCenter`，并新增几何检查：用实际 Rotation_Z 预测中心与 Animate 回读 x/y 比对（≤1px），再反算隐含枢轴。新增 `lib/rig.js` 与 `test/rig.test.mjs`，18/18 测试通过。修正后银丝 2026 四人重测均通过（128/130/126/126 项），秀兰头顶 y 60 帧全部 108px，最大中心预测误差 0.047px。详见 [AUTOMATION.md](docs/AUTOMATION.md) 的 v0.9.3 一节；watchmaker 旧旋转证据尚待重跑。

**v0.9.4 rigHint 契约（P1）**：`partGroups[]` / `partActors[]` 可写 `rigHint: "wholeHead"`，runner 从 manifest 的 `rigHints` 解析层名与 pivot；plan 省略则自动取值，显式给出的 `layers` / `pivot` 不一致则在创建文档前直接失败。`rig-hint-smoke-xiulan` 仅用 rigHint、不写 layers/pivot，实跑 128/128 通过；删一层或改 pivot 的负例被拒。结果记录在 `result.rigContracts`。该契约只保证 plan 与 manifest 一致，不替代后面要做的接缝 QA。

**v0.10.0 多关节骨骼动画（P0）**：新增 `an_xfl_animate_bones`，一次给已有 IK 骨架写多条关节轨道，输出**一个**新 XFL 修订（不是每个关节一个临时文件）。monkey 样例的 `骨架_35` 用 `ikNode_95`（肩）、`ikNode_94`（肘/臂段）、`ikNode_96`（手）三条轨共 10 个采样跑通；Animate 2020 实际打开重算并抽 15 帧：F5 相对原始版改变 2233 像素 / 1.015%，F9 改变 1851 像素 / 0.841%，F1 与 F13 逐像素不变；0 warnings。**前提与边界：骨架 rig 要在 Animate 中用 Bone 工具先搭好；这是多关节正向姿势驱动，不是自动建骨，不是 IK 目标反解。** 验证记录见 [docs/V010-BONE-ANIMATION.md](docs/V010-BONE-ANIMATION.md)。

## 环境要求

- XFL 工具：**未压缩的 Animate 2020 XFL** 文件夹（文件 → 另存为 → 未压缩 XFL）。不直接读取 FLA。
- 质检工具：PNG 抽帧文件，例如 animate-mcp 的 `capture_frame` 返回的路径（每次最多 24 帧；更长镜头可拼接多批）。
- DSH `0.3.0-rc.3` 或兼容的更新版本。
- 在 DSH 外运行测试或安装依赖时需要 Node.js 20+。

## 安装

### 从 npm 安装

在 DSH 插件管理器中安装 npm 上的 bundle `dsh-animate-kit`。发布版本可让 DSH 显示更新，并通过替换本地包版本完成更新。

### 从本地源码安装

```powershell
git clone https://github.com/khex7/dsh-animate-kit.git
cd dsh-animate-kit
pnpm install --ignore-scripts
```

然后在 DSH 桌面端使用 **插件 → 添加插件** 选择克隆下来的文件夹，或把这个目录作为 `target` 调用 bundle 安装器。本地目录安装不会自动更新；要获取新版本，需要重新安装或替换文件夹。安装后新回合可以使用这五个工具。运行时依赖是 `@xmldom/xmldom` 和 `pngjs`。

## XFL 骨骼工作流

1. 在 Animate 2020 中把 FLA 另存为未压缩 XFL 文件夹。
2. 用 XFL 文件夹、其中的 `DOMDocument.xml` 或 `.xfl` 标记文件调用 `an_xfl_inspect`。
3. 用检查结果里的 `layer` 和 `node` 调用 `an_xfl_rotate_joint`。
4. 要做一个多关节动作，用 `an_xfl_animate_bones` 给同一 `layer` 下多个 `node` 各传一条 `rotationDegSeries` / `rotationRadSeries`（同一采样数）。
5. 在 Animate 2020 中打开结果里的 `openPath`。Animate 会重新计算并显示修改后的姿态；如果想保存重新计算后的矩阵，在 Animate 中保存。

### `an_xfl_inspect`

返回 XFL 版本、帧率、时间轴、图层、每个 IK 骨架，以及嵌套关节数据（`boneName`、`referenceID`、绑定的 `libraryItemName`、State 角度、角度采样、旋转约束）。`includeArrays: true` 还会返回原始 `xArray` / `yArray`。XFL 根节点缺少默认宽高时，宽高为 `null`。

### `an_xfl_rotate_joint`

| 参数 | 含义 |
|---|---|
| `source` | 源 XFL 路径。永远不会被修改。 |
| `output` | 新 XFL 文件夹路径。必须不存在，建议带版本号的名称。 |
| `layer` | IK pose 层名，例如 `骨架_35`。 |
| `node` | 关节名，例如 `ikNode_96`。 |
| `rotationRad` | 以弧度计的角度增量，应用到每个 `angleArray` 采样。与 `rotationRadSeries` 二选一。 |
| `rotationRadSeries` | 每个采样一个增量；长度必须等于该关节的 `angleArray` 长度。 |
| `includeInitialPose` | 默认 `true`：把第一个采样的增量也应用到第 1 帧的 `DOMSymbolInstance` 基础矩阵。设为 `false` 可保持首帧姿态不变，或在 series 开头放 `0`。 |

它会修改目标及后代的 `angleArray`，按采样围绕目标枢轴旋转后代的 `xArray` / `yArray`，按 `poseLocations` 更新目标 State 角度，并可选地旋转子树的基础矩阵。写入前会复制源目录树；已存在的输出会被拒绝；复制出来的 `.xfl` 标记会按新文件夹名重命名。

### `an_xfl_animate_bones`（v0.10.0）

| 参数 | 含义 |
|---|---|
| `source` | 已有 XFL IK rig 的源路径。不会被修改。 |
| `output` | 新的 XFL 修订文件夹；必须不存在。多个关节共用这一个修订。 |
| `layer` | 同一个 IK pose 层名（该层恰好一个 IKTree）。 |
| `tracks` | 1–64 条 `{ node, rotationDegSeries | rotationRadSeries, includeInitialPose? }`；每个关节一条，不能重复。 |
| `includeInitialPose` | 所有轨道的默认；默认 `true`，把首采样增量同步到第 1 帧基础矩阵。 |

每个轨道的角度序列长度必须等于该关节 `angleArray` 的采样数；这里是采样索引而不是秒/帧时间轴。可只给度的 `rotationDegSeries`（更易读）或弧度的 `rotationRadSeries`。返回值含 `trackCount`、`sampleCount`、每轨 `deltaDegRange`、`movedJoints`、`warnings`；`openPath` 要在 Animate 2020 打开重算后抽帧验收。

**它可以做的**：给已经在 Animate 里绑好骨骼的符号/形状 rig 编排多关节动作（例如肩、肘、腕同时运动），一条调用出一个完整 XFL，避免人工重复旋转多次。**不能做的**：从零创建骨骼 rig、IK 目标反解、自动把普通拆件图变成骨骼绑定；这些仍属 Animate 原生 Bone 工具或尚未验证的范围。动画是采样序列驱动，不能靠它自动把时长扩展到 10 秒/240 帧。

## 抽帧质检工作流

先调用 `mcp__animate__execute_write` 的 `capture_frame`，再把返回的 `path` 值传给这些工具：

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

- 最多 64 个 PNG 路径；默认列数为 min(4, 数量)，`tileWidth` 默认 320（范围 96–1024）。
- 可选的 `labels` 必须与 `paths` 等长；否则文件名开头的数字会成为 `F5`，再不然回退为 `F1`、`F2`……
- 图片按白色 tile 居中放入深色总览。标签用内置点阵字体绘制（ASCII）；非 ASCII 标签字符显示为 `?`。
- `overwrite` 默认 `false`；输出已存在时报错。

### `an_compare_frames`

- `pairs` 是 `{ reference, current, label? }` 数组（1–48 对）。
- 所有图片会先合成到白底。任一像素的最大 RGB 通道差 **严格大于** `tolerance`（默认 8）时，计为变化像素。
- 每对返回的指标：`mae`（0–255 尺度，按 RGB 通道平均）、`rmse`、`peakChannelDiff`、`changedPixels`、`changedPercent`、`changedBoundingBox`（`{left,top,right,bottom}` 或 `null`）与 `identical`。
- 对比图每对占一行：REFERENCE / CURRENT / DIFFERENCE；DIFFERENCE 用红色标记变化像素，并压暗低于阈值的小差异。
- 报告写在对比图旁边：`<output name>.metrics.json`（例如 `compare.png` 对应 `compare.metrics.json`），汇总含 `allWithinTolerance`、`maxMae`、`maxChangedPercent`、`averageMae`、`sizeMismatchCount`。
- 尺寸不一致的对不会缩放；会以 `error: "dimension-mismatch"` 报告，并在对比图中用占位格表示。`allWithinTolerance` 只表示每对的 changedPixels 都为 0，**不代表**艺术质量合格。
- 对比图与报告都默认不覆盖（`overwrite: false`）。

## 已验证行为

实现基于一个由符号骨骼绑定导出的 Animate 2020 XFL 开发：

- `an_xfl_inspect` 读出了两条骨架链、关节约束、State 值与角度采样。
- 手部子树旋转和逐采样渐变的手部角度曲线都经过了 Animate 2020 的重算与渲染。
- 肩部子树旋转后，整条手臂及其连接的黑点跟着移动。
- 注册后的 `an_xfl_rotate_joint` 生成的修订版在四个抽帧上与先前验证的修订版逐字节一致（PNG SHA-256 相同）。
- v0.2 的质检工具在这批真实抽帧上实际运行过：contact sheet 与参考/当前对比生成了上文的 PNG 图和指标报告。

样例 FLA、抽帧和实验记录**没有**放在本仓库中，因为其再分发权利尚未确认。测试套件使用合成 XFL 与 PNG 夹具。

## 限制（v0.9）

- XFL 工具要求未压缩 XFL；不能直接读取 `.fla`。只处理 `animationType="IK pose"` 的骨架，指定的层中必须恰好有一个 `IKTree`。端到端测试只覆盖一个符号骨骼样例；其他绑定请先检查。
- XFL 编辑直接修改正向角度/位置缓存。它不是公开的 JSFL 骨骼 API，也不解算 IK 目标。旋转约束越界只会产生 `warnings`；越界后的 Animate 行为尚未验证。
- 质检工具不控制 Animate，只读取 PNG 文件。它们是像素指标和并排对比，不代表语义或艺术验收。
- 不会自动开关或保存 Animate；没有 UI 面板、Agent preset、角色设计或平涂工作流。
- runner 仍不覆盖遮罩、shape tween、摄影机、多层递归嵌套、逐帧手绘、音频/口型。v0.9 只验证了 1 个 11 子件 parent group + 1 个独立帽 actor 的 36 帧微表演；父 symbol 内部结构未做多层 rig。
- `svgParts` 需要外部提供逐件 bbox 文件；Animate 导入会裁掉 viewBox 偏移。
- 未验证：反向 IK、弹簧、形状骨架（`ik container`）、更多绑定形态、复杂时序、反复打开/保存的稳定性。

## 测试

```powershell
pnpm install --ignore-scripts
node --test test/*.test.mjs
```

测试套件使用合成 XFL 夹具和测试时生成的 PNG，覆盖 XFL 检查/旋转安全性、质检拼图与指标行为，以及两个内嵌技能的 frontmatter 与注册。

## 发布（维护者）

发布使用 GitHub Actions 的 npm Trusted Publishing（OIDC），不使用 `NPM_TOKEN` secret。工作流在 `.github/workflows/publish.yml`，由 `v*` tag 或手动触发；它会跑测试、校验 tag 与 `package.json` 版本一致，然后执行 `npm publish --access public`。

在 npmjs.com 的包设置里，Trusted Publisher 必须填写 `khex7` / `dsh-animate-kit` / `publish.yml`，并允许 `npm publish`（新建的连接可能默认只允许 stage publish）。之后修改 `version`、提交、创建 `vX.Y.Z` tag 并推送 tag，DSH 就能检测到新版本。

## 目录结构

```text
index.js             DSH Host 插件与工具定义
lib/xfl.js           XFL 解析、检查、子树旋转逻辑
lib/raster.js        PNG contact sheet、参考对比与指标
lib/rig.js           setTransformationPoint 局部坐标换算与旋转几何预测
lib/skill.js         内嵌技能读取与 ctx.skills.register 注册
skills/              animate-xfl-workflow / animate-shot-builder 的 SKILL.md
docs/AUTOMATION.md   90% 自动化验收基线与 pilot-01 证据
docs/pilot-01-*      抽帧总览、修订前后对比、MP4 预览与 FLA
test/xfl.test.mjs    XFL 工具测试
test/qa.test.mjs     质检图像工具测试
test/skill.test.mjs  内置技能测试
test/rig.test.mjs    枢轴语义 / 远枢轴黄金数测试
locale/              插件管理器标题与描述
icon.svg             原创 36×36 图标
cordis.patch.yml     DSH bundle patch
```

## 许可证

[MIT](LICENSE)
