---
name: animate-shot-builder
description: "在 Animate 2020 中用 animate-mcp 把分镜和已有素材搭成短镜头：建文档、导入素材、图层/符号、关键帧/补间、保存发布、抽帧 QA 与修订。"
whenToUse: "当用户要用 Animate 2020 自动搭时间轴或短镜头、把分镜/素材变成动画、批量生成同模板镜头，或需要已验证的 Animate authoring 操作顺序时加载。"
---

# Animate 2020 自动搭镜头（v0.9）

这份技能来自一次真实的 24 帧测试：630×350、24 fps、平面图形角色从画面左侧弹到右侧，含 3 个图层、1 个影片剪辑和 1 段运动补间。操作全部通过 animate-mcp 的工具调用完成，没有手工拖 Animate 界面。它是已经验证的一条路，不是任意动画的万能生成器。

## 开始前

- 用 animate-mcp 的 `get_status` 确认 Animate 2020 正在响应。第一次跑 JSFL 时 Animate 可能弹出“是否运行命令”：选 **Run as command**，勾 **Don't show again**。
- 不碰用户已有文档。新镜头用 `open_document { type: "timeline" }` 新建，然后另存到新的项目路径。不要默认关闭或覆盖别人的打开的文档。
- 每个写操作都显式带 `document`。`capture_frame` 没有 `document` 参数，它抓的是**当前 active document**；抓帧前用 `get_status` 确认 activeDocument 是本任务的文档。结束后只清理自己创建的文档。
- 全用绝对路径。建议 `<shot>/assets/` 放输入，`<shot>/outputs/raw-v1/`、`<shot>/outputs/raw-v2/` 分开存每轮抽帧，旧 QA 不覆盖。
- `import_assets` 直接接受 PNG、JPEG、GIF、WAV、MP3；SVG 不走 `import_assets`，要用 v0.8 的 `svgParts` / JSFL `importFile` 路径导入。本技能不负责凭空画角色或拆分 SVG。

## 已验证的搭法（流程）

1. **新建并定型**
   - `open_document { type: "timeline" }`，记下返回的文档名。
   - `set_document_properties { document, width, height, frameRate, backgroundColor }`。
   - `import_assets { document, paths: [...] }`，返回的 `items` 是素材的 Library 名。
2. **图层**
   - `inspect_timeline { timeline: 0, frame: 1, geometry: true }` 看默认层。
   - `edit_timeline` 的 `renameLayer` 把默认层改名为 `BG`；`addLayer` 添加 `BALL`、`TITLE`（新层默认加在最上面）。
   - 用 `setSpanLength` 先把各层延长到总帧数，再建补间；否则 `edit_tween createTween` 会报 `Frame beyond timeline length`。
3. **放素材**
   - `edit_elements` 的 `{ op:"add", item, layer, frame, x?, y? }`：对**位图**，`x/y` 是实例的**左上角**，不是舞台中心。整幅背景要写 `x:0, y:0`。实测省略坐标的居中默认把一个 630×350 背景放到一半在画外，第一张 contact sheet 立刻能看出来。
   - `convert_to_symbol { frame: 1, elements: [{ layer:"BALL", element:0 }], name:"Clip_Ball", type:"movie clip", registrationPoint:"center" }` 把角色变成可补间符号。转成 center 注册点后，同一个实例的 `x/y` 变成**中心坐标**（例：转换前位图左上 140,170，中心化后 x=230,y=260）。
   - `edit_elements` 用 `set: { name:"ball_mc", x:140, y:170 }` 设实例名和中心位置。**`edit_tween` 的 `instance` 必须填这个实例名**，不填会报参数缺 `instance`。
4. **补间**
   - `edit_tween` 的 `{ op:"createTween", layer:"BALL", instance:"ball_mc", kind:"motion", keyframes:[{frame:1,x:140,y:170},{frame:12,x:315,y:95},{frame:24,x:490,y:170}] }`。这里 `x/y` 传绝对舞台坐标；返回读数里的 `Motion_X/Motion_Y` 是相对起点的偏移。
   - 缓动名是 camelCase：`sineOut`、`sineIn`、`sineInOut` 等（**不是** `sine Out`）。`setEase` 用在“到达的那一帧”：上升段在顶点帧写 `sineOut`，下降段在落地帧写 `sineIn`。`setEase` 只收一个 ease；按轴分开的 ease 对象只能放在 `createTween` 的 keyframe 里。
   - 用 `inspect_timeline` 在起点、中点、终点核对 x/y 和 `tweenType:"motion"`；`interpolated:true` 的中间帧不可靠地给 matrix，不该把它当原值去改。
5. **文字/标签（可选）**
   - `edit_text` 的 add 用 `{left,top,right,bottom}` + `style` 加文字；实测 Arial 18、白字、静态文字正常。背景若有深色标题条，文字颜色要对上。
   - 可用 `edit_timeline` 的 `setLabel` 给关键帧加阶段标签（如 `bounce`）。
6. **保存与发布**
   - `save_document { document, path:"<shot>/pilot-shot.fla" }`。第一次路径不存在不用 confirm；之后覆盖自己的工程才传 `confirm:true`。Animate 保存后会返回 `file:///E|/...` 形式的 URI，用文件系统确认真的落在预期位置。
   - `publish { document }` 会在 FLA 旁生成 `.swf` 和 `.html`；成功不代表 AS3 编译器校验完成（`compilerOutput` 可能是 `"unavailable"`）。不要仅凭这个说“已验收”。
7. **抽帧与像素 QA**
   - `capture_frame { range:{ start:1, end:24 }, dir:"<shot>/outputs/raw-v1" }`（每次最多 24 帧，长镜头分批）。用真实返回的 `path`，不要自己造路径。
   - `an_contact_sheet` 挑关键帧（如 1、6、12、18、24）拼图，用图像查看能力检查：背景是否铺满、角色是否完整、标题是否可读、动作轨迹是否合理。
   - `an_compare_frames` 比较修订前/后的同一帧或循环首尾；返回的 `.metrics.json` 里看 `changedPixels`、`changedPercent`、`mae`、`sizeMismatchCount`。数字只是差异证据，仍然要亲自看 sheet。
   - 本 pilot 的一轮真实修订：第一张 sheet 发现**背景从画面中心开始**，因为默认坐标把它居中而不是左上对齐；用 `edit_elements` 把 BG 改成 `x:0,y:0`，并给弹跳补 `sineOut/sineIn`。旧帧留在 `raw/`，新帧放 `raw-v2/`，再用 `an_compare_frames` 生成 before/after（5 帧 changedPercent 80.76%–89.15%），人工看图确认背景铺满后接受。
   - 需要可播放预览时，用 ffmpeg 把 `raw-v2` 的 24 帧按 24 fps 编码成 MP4；实测 630×350、24 帧、1.0 秒。
8. **交付记录**
   - 保存：`source` 素材路径、`.fla`、`.swf/.html`（若 publish）、每轮 raw PNG、contact sheet、before/after sheet 与 metrics、预览 MP4。
   - 汇报时区分：工具调用成功、Animate 抽帧验证、像素差异、美术验收。不要把“没有报错”写成“艺术质量通过”。

## 已踩过的坑

- **EBUSY 不一定是失败**：`edit_timeline`、`edit_tween`、`edit_elements` 有时在动作已经生效后返回 `EBUSY: resource busy or locked, unlink ...jsfl`。先用 `inspect_timeline` 查文档状态，确认没生效再重试；不要盲目重复可能改两次的操作。报错里的 `.jsfl` 路径同目录下的 `.result.json` 可能已经写好，只读结果可以从那里恢复；写操作仍要用回读验证。
- **透明 PNG 直接编码 mp4 会变黑底**：`capture_frame` 的 PNG 带 alpha（即使 FLA 设了背景色也可能是透明）；contact sheet 自动铺白底会掩盖它。编码前必须按 `stage.backgroundColor` 做 alpha 合成再送 ffmpeg，并解码成片第 1/中/末帧核对背景与源帧 MAE（v0.9 修复后检查 =0.646–0.672，阈值 8）。
- `edit_tween createTween` 报 `Frame beyond timeline length`：先用 `setSpanLength` 把层延长到终点帧。
- `edit_tween createTween` 报缺 `instance`：先给影片剪辑实例设唯一名称。
- `setEase` 的 name 不接受空格；用 `sineOut` / `sineIn` 这类 camelCase 预设。
- 位图（`edit_elements add`）的 x/y 是左上角；换成 center 注册点的符号后是中心。混着用会把背景放在半画面外。
- `edit_timeline` 的回报有时带“Export again before apply_scripts”提醒——那是编辑前提，不代表失败；以实际 `applied` / inspect 结果为准。

## v0.7 扩展：多角色、属性补间、逐帧序列

- **多角色**：plan 的 `actors: [...]` 每个元素有自己的 `layer` / `symbolName` / `instanceName` / `keyframes` / `eases`。`layers` 仍按从底到顶排列；每个 actor 单独 `edit_elements add` → `convert_to_symbol`（center 注册）→ `edit_elements set.name` → `createTween`。顶层 `hero` 旧写法仍兼容。
- **属性补间**：keyframe 可带 `scaleX` / `scaleY`（**倍率**，1 = 100%，不是 100）、`rotation`（度）、`alpha`（0–100）。`edit_elements.set` 的 schema 没有 `alpha`，首帧的 `alpha` 交给 createTween 的第一个 keyframe；在 `set` 里传 `alpha` 会报 `unrecognized_keys`。
- **属性回读**：`inspect_timeline` 的 element.rotation/colorEffect 对补间后的帧可能仍是静态值（例：补间读成 rotation=0、alphaPercent=100，但抽帧实际已旋转/变透明）；不要据此判断属性没生效。看该帧 `motionKeyframes[].values`：`Rotation_Z`、`Alpha_Amount`、`Scale_X`、`Scale_Y`（scale 是 100 倍数值，例如 1.2 ↔ `"120"`）。
- **逐帧序列**：同一图层每帧只有一个元素、不建 tween。最稳的做法：每张帧图先加到临时层 → `convert_to_symbol` 成独立 symbol → 删临时层；正式层放第一帧 symbol，**先 `setSpanLength` 到总帧数**（`insertKeyframe` 只能对现有 span 内的帧调用，span 只有 1 帧时 frame 2 会报 `Frame not found`），再批量 `insertKeyframe` 2..N，再逐帧 `edit_elements set.swapSymbol` 到该帧的 symbol。逐帧回读：每一帧元素数=1 且 libraryItem 等于预期 symbol。
- `import_assets` 的 paths 先去重：两个 actor 若同用同一张图，重复传入同路径会报 `Duplicate Library item name`；但 library 里只需要一个 item。
- 一个 actor set `alpha=0` / 旋转等不一定在首个 element readback 中反映；以 motionKeyframes 与真实抽帧截图交叉验证。

## v0.8 扩展：SVG 拆件角色

- **导入 SVG**：animate-mcp 的 `import_assets` 仍然拒绝 `.svg`。用 `run_jsfl` 里 `fl.getDocumentDOM().importFile(uri, true, false)` 逐个导入；每个 SVG 会成为 Library 中的一个 `graphic`（内部是矢量 shape，可能附带 `<Path>` 资源）。**Animate 会把 viewBox 裁到内容 bbox**，直接放 `x=0,y=0` 会把所有部件堆到左上。必须用原 viewBox 里测得的 bbox min `(x,y)` 作为 `edit_elements add` 的偏移。runner 的 `svgParts: {manifest,bboxes}` 做这件事；bbox 需要另外提供（本次用 Edge `getBBox()` 测）。
- **图层**：manifest 的顺序是底→顶；层名用纯 ASCII 字母数字下划线（`addLayer` 会把 hyphen 等自动改成 `_`，而 `renameLayer` 的默认层不一样）。
- **批量 add 的坑**：一次 `edit_elements` 传 29 个 add op，真实 Animate 只正确落了前 7 个，第 8 个还出现错件/位置错误；改为一层一个 op 后 29/29 正确。涉及多层的写操作务必逐层回读。
- **部件动画**：`partActors: [{layer,symbolName,instanceName,pivot:{x,y},keyframes,eases}]`。先对部件 `convert_to_symbol`（movie clip, center），再选 element 用 JSFL `document.setTransformationPoint({x,y})` 设枢轴。**plan 的 pivot 是舞台坐标，而 2020 的 `setTransformationPoint` 读元件局部坐标**：v0.9.3 起 runner 读 restCenter 后传 `local = stagePivot - restCenter`；直接传舞台坐标会让实际旋转中心 = 中心 + 舞台坐标（v0.8–v0.9.2 的旧轨迹因此作废）。然后用 `edit_tween createTween`。
- **非中心枢轴的验证**：旋转后 `inspect_timeline` 的 element.x/y 会随旋转移动，`transformationPoint` 回读是**局部值**，不能再拿它和 plan 的舞台 pivot 直接比。v0.9.3 的检查：`restCenter + localTransformationPoint ≈ stagePivot`，并用实际 `Rotation_Z` 预测中心后与实际 x/y 比（≤1px）；小角度下反算枢轴要按杠杆臂给容差。自定义 pivot 的每个 keyframe 都显式写 `rotation`，因为 createTween 会继承上一帧的角度；当前 runner 还禁止 pivot+scale。
- 30 帧示例：整组 rotation 在 frame `1/7/13/20/30` 为 `0 → -3.2 → +1.6 → 0 → 0`，帽额外 `0 → -4.2 → +2.2 → 0 → 0`，用 sineInOut 缓动。终帧与静帧完全一致；运动 diff bbox 只在头部（y 71–522）。

## v0.9 扩展：partGroups 嵌套符号群组

- **真群组**：`partGroups: [{name, instanceName, layers, pivot, keyframes, eases}]`。runner 用 JSFL 把 group.layers 每层 frame1 的元素组成 selection，`document.convertToSymbol("movie clip", name, "center")`。实测 Animate 把新父 Movie Clip 放在这些被选层中**最上面**那层（可叫 host layer），其余原层变空但保留层位；总层数和顺序不变。随后对 host 的单个 symbol `setTransformationPoint`，只用一个 actor 驱动整个 parent symbol。
- **rigHint 契约**：`partGroups[]` / `partActors[]` 可写 `rigHint: "wholeHead"`。v0.9.4 起 runner 从 manifest `rigHints` 把部件 id 映射成层名并读取 pivot；plan 省略 `layers`/`pivot` 会自动补，显式给出但和 hint 不一致时在创建文档前失败。结果记 `rigContracts`。它验证一致，不验证 hint 本身解剖正确（不要把 neck 写进 head hint）。
- **验证嵌套**：`convertToSymbol` 后，host 层的 libraryItem 应等于 group.name；其余层 elements=0；父 symbol 内部用 JSFL 查 `item.timeline.layers[0].frames[0].elements.length` 应是子件数（watchmaker `Head_Look_Rig`=11）。只看根层不够。
- `run_jsfl` 也可能 EBUSY（本次在 `convertToSymbol` 群组调用）；报错里的 `.jsfl` 同 stem 的 `.result.json` 若已有值（如 `groups=1; missing=`）就从磁盘恢复结果；**不要重跑 convertToSymbol**，否则会再造 symbol。
- 真 group 后统一旋转即可；若某个部件要额外次级运动，把它留在 group 外成为独立 partActor（本轮 `P24_cap` 留外，头组 11 件在 `Head_Look_Rig` 里）。
- `watchmaker-look-01` 的旧 169/169、16→+3.0 等旋转数值是在 v0.9.2 及以前的“舞台坐标当局部坐标”错误下得到的；它们只保留了结构/冷打开/预览 QA，**不能作为绕颈运动证据**，需要在 v0.9.3 后重跑。银丝 2026 四人的修正版已重跑（秀兰 128/128、小禾 130/130、国强 126/126、老周 126/126），中心预测误差 ≤0.047px，头顶 y 稳定（0/0/2/1px）。成功运行仍有 8–9 条 EBUSY warning，不能称零警告首轮。

## 不要在此版本假设

- 还不能把任意文字分镜自动变成美术设计；需要设计阶段提供角色/背景 PNG 或已有素材。
- 未验证：任意形状绘制、遮罩、shape tween、嵌套符号内部动画、逐帧手绘（只有“每帧换一张 symbol”的序列路径）、摄影机、音频/口型、复杂骨骼角色在本流程里的自动生成。
- v0.9 只验证了 1 个 11 子件 parent group + 1 个独立帽 actor 的 36 帧微表演，未做多层递归 rig；**不能据此宣称整体 90% 自动化**。推广前要按 `docs/AUTOMATION.md` 的验收基线批量复测。
