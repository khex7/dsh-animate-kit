# v0.10.0 — 多关节骨骼动画 `an_xfl_animate_bones`

**2026-12-26 / 能力验证**

## 结论

`dsh-animate-kit` 现在能在**已经由 Animate 的 Bone 工具绑好的 XFL IK 骨架**上，一次写入多条关节轨道，输出一个新的骨骼动画 XFL 修订，并已在 Animate 2020 打开重算、实际抽帧。

它是插件已有单关节 `an_xfl_rotate_joint` 的编排层：一个调用 × 多个 joint × 同一个最终修订。不是自动绑骨器，也不是 IK 目标反解。

## 新工具

名称：`an_xfl_animate_bones`（库函数 `animateBones`，`lib/xfl.js`）。

输入要点：

- `source`：已有 XFL IK rig
- `output`：不存在的新文件夹；所有轨道共享这一个输出
- `layer`：IK pose 层，恰好一个 IKTree
- `tracks`：`{ node, rotationDegSeries }` 或 `{ node, rotationRadSeries }` 的数组；每个关节一条，不能重复；序列长度与 `angleArray` 采样数一致
- `includeInitialPose`：顶层默认或按轨道覆盖

输出：`trackCount`、`sampleCount`、每轨 `deltaDegRange` / `movedJoints` / `warnings`、`openPath`。角度是**增量**，不是绝对目标。

## 真实验证

样本：之前保存的 `E:\dsh-work\animate-xfl-bone-test\monkey-test`（Animate 原 Bone 工具骨架，550×400 / 12 fps / 15 帧）。

层 `骨架_35` 同时驱动三条关节轨道，共 10 个 `angleArray` 采样：

| 关节 | 角色 | 旋转增量（度） |
|---|---|---|
| `ikNode_95` | 肩/根骨 | `13 * sin(pi*i/9)` |
| `ikNode_94` | 肘/臂段 | `17 * sin(pi*i/9)` |
| `ikNode_96` | 手 | `8 * sin(pi*i/9)` |

- 调用：`animateBones({ source, output, layer:'骨架_35', tracks })`
- 结果：`ok: true`、`trackCount: 3`、`sampleCount: 10`、**`warnings: []`**
- 输出：`E:\dsh-work\骨骼动态_插件验证_v010\monkey_repair_arm_v1`，并打包成 `monkey_repair_arm_v1.fla`
- 在 Animate 2020 实际打开（550×400 / 12 fps）并 `capture_frame` 抓 1–15 共 15 帧；真实截图存 `captures-v1/all/`
- DSH 重载后的注册工具 `an_xfl_animate_bones` 再实调一次输出 `monkey_repair_arm_live_v1/`；Animate 重算抓 F5 的 SHA-256 与计划运行一致（`394a597e…`）

与原版同帧比较（`an_compare_frames`，tolerance 8）：

| 帧 | changed pixels | 说明 |
|---|---:|---|
| F1 | 0 | 首采样增量为 0，原姿态逐像素一致 |
| F5 | 2233（1.015%） | 三关节都转了，前臂和手转到新的位置 |
| F9 | 1851（0.841%） | 回程中途，仍有明显变化 |
| F13 | 0 | 末采样回到 0，动画落回原姿态 |

有变化区域只在手臂和手上的控制点附近，`骨架_43` 没有被改。证据见项目目录：

- `captures-v1/contact-v1.png`（Animate 实抓 15 帧总览）
- `comparisons/before-after-v1.png`（原版/新版/差异）
- `comparisons/before-after-v1.metrics.json`
- `bone-demo-result.json`

**这不是“从零自动建骨”**：骨骼 rig 仍来自 Animate 原生 Bone 工具。**也不是自动扩展到 10 秒**：这里严格按现成 rig 的 10 个采样驱动 15 帧。用它做完整成片前，需要有一个足够帧数/采样数的 XFL 骨架。

## 测试

`test/xfl.test.mjs` 新增两项：

- 多关节合成结果与依次两次 `rotateJoint` 的参考结果完全相同；源文件不改；输出只有最终目录
- 空 tracks、同时给度/弧度、重复关节、长度不匹配均报错，并且不留下 output

运行：`node --test test/xfl.test.mjs`。
