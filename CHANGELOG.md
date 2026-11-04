# 更新日志

本文件记录 DrawSpace 的重要版本变化，版本号遵循语义化版本规则。

## [Unreleased]

## [0.1.15] - 2026-11-04

### Fixed

- CI 和 Windows 发布流程改用仓库中的 pnpm 锁文件安装依赖，恢复安装包构建。

## [0.1.14] - 2026-11-04

### Added

- AI 设置支持保存、测试和切换多条命名连接，可接入本地模型服务和兼容 OpenAI Chat Completions 的 API。API Key 加密保存。

### Changed

- 文本和图片共用当前连接的模型。旧配置中的独立视觉模型会保留为一条可切换的连接。

## [0.1.13] - 2026-09-15

### Fixed

- 改用 Electron 原生页面缩放，修复缩放后窗口关闭、设置入口消失，以及 Excalidraw 偶发无法拖动的问题。
- 修复设置页滚动条出现在内容区中间的问题；滚动条现固定在窗口右侧，左侧导航保持可见。
- 修复编辑器顶部“工作区”与画布标签的垂直对齐问题。

### Changed

- 设置页中的“AI 图表”更名为“AI”。

### Changed

- 去掉坚果云作为独立工作区类型的 UI 与入口；当前统一为本地目录工作区（同步盘目录仍可直接选用）。
- 内部标识由 `canvasdesk` 统一为 `drawspace`（协议、数据库、工作区元数据目录、日志等）；此为破坏性变更，不兼容旧路径。
- 项目正式更名为 DrawSpace。
- 补充 GitHub CI、自动 Release 和开源协作文件。

## [0.1.5] - 2026-07-30

### Fixed

- 修复冷启动后打开已有画布会被误判为未保存，并在关闭时错误提示的问题。

## [0.1.0] - 2026-07-30

### Added

- 本地工作区与 `.excalidraw` 文件索引。
- 画布创建、编辑、搜索、移动、收藏和回收站。
- 自动保存、冲突处理、恢复快照和缩略图。
- Windows 托盘、自定义标题栏与 NSIS 打包配置。

[Unreleased]: https://github.com/Nicander93/DrawSpace/compare/v0.1.13...HEAD
[0.1.13]: https://github.com/Nicander93/DrawSpace/compare/v0.1.12...v0.1.13
[0.1.5]: https://github.com/Nicander93/DrawSpace/compare/v0.1.4...v0.1.5
[0.1.0]: https://github.com/Nicander93/DrawSpace/releases/tag/v0.1.0
