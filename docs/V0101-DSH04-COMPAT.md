# v0.10.1 — DSH 0.4.0-rc.1 兼容性更新

## 问题

- 更新后的 DSH 运行版本：`0.4.0-rc.1`
- 更新前插件：`dsh-animate-kit@0.10.0`
- 旧声明：`engines.dsh = "^0.3.0-rc.3"`
- DSH 插件加载器返回 `incompatible-version`，因此该 bundle 的行未加载，五个 `an_*` 工具和两个内置技能不可用。

## 修改

- `package.json` 版本：`0.10.0` → `0.10.1`
- `engines.dsh`：`^0.3.0-rc.3` → `^0.4.0-rc.1`
- 工具、技能、runner 和 XFL/raster 代码未改。
- 本修订是本地源码修订，没有上传 npm；npm 上的 `latest` 仍是较旧的 0.9.4。

## 验证

- 升级前基线：20 个既有测试全部通过。
- 重装：从 `E:\dsh-work\dsh-animate-kit` 安装为 `dsh-animate-kit@0.10.1`；list_bundles 显示 `enabled: true`、`source: link:E:\dsh-work\dsh-animate-kit`，无 `incompatible-version`。
- 运行中工具清单出现 `an_xfl_inspect`、`an_xfl_rotate_joint`、`an_xfl_animate_bones`、`an_contact_sheet`、`an_compare_frames`，以及 `animate-xfl-workflow`、`animate-shot-builder` 两个技能。
- 真实只读调用：`an_xfl_inspect` 读取 `猴子走跑10秒_制作工作区/\v2_source_xfl` 成功，返回 7 层 / 4 个 armature / 14 个关节。
- 升级后重新运行既有测试：见安装后测试输出（20/20）。

## 限制

- 这次只改了插件版本和引擎范围；除了上面的只读工具真实调用，未逐一重跑需要 Animate 的写工具/runner。若运行中遇到 0.4 API 行为差异，应另开能力验证修代码，不用版本豁免掩盖问题。
- 当前 Desktop 安装包里没有带 `docs/upgrade-guide/`，无法核对官方 0.4 迁移条目；依据的是运行中的 DSH 版本、list_bundles 兼容结果、源码依赖面和 20 项测试。
