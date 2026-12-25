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

- **没有达到 90% 的通用自动化**：这里只有 1 个由人造素材搭的 1 秒镜头；不能推出任意动画都能自动做。
- 还没有脱离逐次模型决策的批处理 runner：skill 会指导模型调工具，但“一口气批量拍 10 个镜头”的调度尚未实现。
- 未验证复杂路径：多符号嵌套、逐帧手绘、遮罩、shape tween、摄影机、音频/口型、真实平涂角色的绑骨与逐帧表演。
- `.swf`/HTML 的兼容性未做浏览器验收；MP4 预览是从接触 sheet 同源 PNG 编的，不是直接导出的最终成片。

### 下一轮优先项

1. 把 pilot-01 的调用顺序做成可重复的 shot plan 与自动 runner（不靠每次手写参数）。
2. 在相同模板上换 3 个时长/位移/素材，统计一次通过率和人工介入次数；再决定是否扩到 10 个镜头。
3. 补多符号和逐帧结构前，先真实制作一次并保留失败/回退记录。
