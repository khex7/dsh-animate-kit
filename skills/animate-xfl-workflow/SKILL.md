---
name: animate-xfl-workflow
description: "Animate 2020 的 XFL 骨骼检查、多关节骨骼动画、修订安全旋转、抽帧总览与参考帧对比工作流；与 dsh-animate-kit 的五个工具配合使用。"
whenToUse: "当用户要检查 Animate 2020 的未压缩 XFL、调整 IK pose 关节或生成新修订，或需要对 Animate 抽帧做 contact sheet 和参考帧对比时加载。"
---

# Animate 2020 XFL 骨骼与抽帧质检

先确认真实素材，再谈改动。没有看到工具结果、Animate 抽帧或 PNG 文件时，不要声称已经验证。

## 先判断能不能用

- XFL 必须是 Animate 2020 另存出的**未压缩 XFL 文件夹**，里面应有 `DOMDocument.xml`。`.fla` 不能直接用这个工具集读取；让用户先在 Animate 中另存为未压缩 XFL。
- 骨骼工具只处理 `animationType="IK pose"` 的 armature；`an_xfl_rotate_joint` 一次指定一个 `layer` 和一个 `node`，`an_xfl_animate_bones` 在同一 `layer` 写多条关节轨道；该层必须恰好有一个 `IKTree`。
- 质检工具需要真实 PNG 文件；可以用 Animate MCP 的 `capture_frame` 获取。缺文件就说明缺素材，不编造。

## 流程 A：检查骨骼并试一个新姿势

1. 先调用 `an_xfl_inspect`，不要凭文件名猜 `layer` / `node`。
2. 核对返回结果：
   - 传 `node` 用 joint 的 `name`（例如 `ikNode_96`），不是 `boneName`；
   - 读 `angleArray` 的采样数、当前角度（弧度）和 `State` 值；
   - 读旋转约束，必要时用 `includeArrays: true` 看 `xArray` / `yArray`。
3. 告诉用户准备旋转哪个关节、增量多少，以及会带动哪些后代。若用户给的是**目标角度**而不是增量，先从 inspect 的采样角度算出 `delta = target - current`；采样对应关系不清时先问，不要猜。
4. 调用 `an_xfl_rotate_joint`：
   - `source` 不动；`output` 必须是新的、尚不存在的文件夹（建议带 revision，如 `...-v002`）。
   - 常量改动用 `rotationRad`；逐采样改动用 `rotationRadSeries`，长度必须等于该关节 `angleArray` 的长度。
   - `includeInitialPose` 默认 `true`；不想动首帧时设 `false`，或让 series 第一项为 `0`。
5. 成功后把 `openPath` 在 Animate 2020 中打开，让 Animate 重新计算并渲染。**只看 XFL 写入成功不等于已验证画面**；在打开并检查之前，把它称为待验证修订。
6. 若有 `warnings`（例如角度越出约束），如实报告。工具不会阻止越界旋转，也不保证越界后在 Animate 中的表现。

## 流程 B：多关节骨骼动画

1. 先用 `an_xfl_inspect` 确认已有 IK 骨架的 layer、各 joint 的 name、采样数（`angleArray` 项数）与约束。它必须是 Animate 原生 Bone 工具搭好的 XFL rig；插件不会从零建骨。
2. 调用 `an_xfl_animate_bones({ source, output, layer, tracks:[{ node:"...", rotationDegSeries:[...] }, ...] })`。
   - 每条轨道必须且只能给 `rotationDegSeries`（度）或 `rotationRadSeries`（弧度），长度等于该关节的 angleArray 采样数；同一关节不能重复。
   - 角度是**增量**，不是绝对目标；每个 joint 用 inspect 的 `sampleAnglesDeg` 校对。通常第一条和最后一条放 0，让首尾回到原姿态（也可用 `includeInitialPose` 调整）。
   - 所有轨道写进一个 output；源不改，output 必须不存在。返回值含 `trackCount` / `sampleCount` / per-track delta 范围与 warnings。
3. 在 Animate 2020 打开 `openPath` 重算，实际抽帧后看 contact sheet / before-after；只看 XFL 写入成功不算完成。采样索引不是秒数，手动搭好的短 rig 不会因此自动变成 10 秒。
4. 汇报：用了哪些 joints、每轨 delta 范围、warnings、抽帧变化结论，并说明前提是“已有 XFL IK rig”。

## 流程 C：抽帧质检

1. 获取真实抽帧路径。若用 animate-mcp 的 `capture_frame`，保留原路径和帧号，不要把其他图冒充抽帧。
2. 总览：`an_contact_sheet({ paths, output, columns?, tileWidth?, labels? })`。
   - `paths` 按播放顺序给；省略标签时文件名开头的数字会变成 `F5` 这样的帧标签。
3. 对比：`an_compare_frames({ pairs: [{ reference, current, label? }], output, tolerance?, tileWidth? })`。
   - 参考帧与当前帧按同一帧号配对，可用于比较两个修订，或原版与旋转后版本。
   - 默认 `tolerance: 8`；最大 RGB 通道差**严格大于**阈值才算变化像素。比较前会合成到白底。
   - 读返回的 `output` 与 `reportPath`；报告包含 `mae`、`rmse`、`changedPixels`、`changedPercent`、包围盒、`allWithinTolerance`、`sizeMismatchCount` 等。
   - 尺寸不一致的对不会被缩放，只标 `error: "dimension-mismatch"`；应修正抽帧设置，不要改参考图来凑。
4. 用图像查看能力亲自看对比图，再下结论。像素指标只能说明差异；**不是美术质量、解剖正确性或叙事验收**。`changedPixels: 0` 也不自动说明动作正确。
5. 输出默认不覆盖；要覆盖必须显式传 `overwrite: true`。文件已存在时优先换新文件名，不覆盖旧 QA 结果。

## 结果怎么汇报

- XFL：`source`、`openPath`、`layer` / `node`、旋转方式与弧度、`warnings`。
- 质检：每帧的 `changedPixels` / `changedPercent` / `mae`（需要时）、尺寸不一致、contact sheet 和指标报告的路径，以及从图上看到的具体问题。
- 只在拿到真实文件或工具结果后说“完成/通过”。缺少 Animate 渲染或 PNG 就明确列出缺口。

## 边界

- 不是 IK 求解器：不能给手腕目标点就自动解算。它直接修改 XFL 中的正向角度/位置缓存。
- 不生成角色设计、平涂或补间；不直接操作或保存 Animate 界面。
- 目前只在有限符号骨骼样例上做过端到端验证；遇到其他绑定先 inspect，保持保守。
