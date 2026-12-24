# 协作与文档维护规范（AGENT.md）

本文件定义 AI Agent 在《明日方舟干员资料库》仓库中的工作约定，目标是以最低上下文开销维持准确的全局认知。

## 1. 启动与省流原则
- 接手新任务时，**优先阅读根目录的 `CONTEXT.md`** 了解技术栈、目录结构、API 路由、数据库表结构与部署约定，避免对整个仓库进行全量盲扫。
- 当任务涉及**新增数据源、游戏解包表、媒体缓存（如语音音频/立绘/图标）或数据构建同步管线**时，必须先阅读并同步维护 [docs/DATA_SYNC_MAP.md](docs/DATA_SYNC_MAP.md)，防止新数据漏接 GitHub Actions 自动同步。
- 扫描或检索文件时，严格忽略以下目录与静态资源：
  - `node_modules/`、`.git/`、`dist/`、`build/`、`__pycache__/`、`.venv/`
  - 静态图片资源（`*.png`、`*.jpg`、`*.webp`、`*.avif`、`*.svg`、`*.ico` 等）

## 2. `CONTEXT.md` 增量维护触发条件
- **必须更新**：当本次改动涉及以下任一变更时，在任务收尾前同步更新 `CONTEXT.md` 对应章节：
  1. 新增/修改数据库表或关键字段（`arknights.sqlite` / `arknights_stories.sqlite`）
  2. 新增/修改后端 API 路由或前端核心路由
  3. 新增/重构核心目录、模块或核心 TS 类型
  4. 变更环境变量键名、构建产物路径或部署脚本参数
- **无需更新**：纯样式微调、文案修改、单点 Bug 修复或仅改动单元测试时，**不要**修改 `CONTEXT.md`。
- **篇幅控制**：更新时采用**替换旧信息**而非追加变更日志的方式，确保 `CONTEXT.md` 始终是当前状态的精简快照（控制在 150 行以内），严禁写成流水账。

## 3. 标准验收命令
在 PowerShell（项目根目录）下按改动范围执行对应验收：

- **后端测试**：
  ```powershell
  $env:PYTHONPATH = "src"; python -m unittest discover -s tests -v
  ```
- **数据重建与质检**（仅改动 `src/arknights_db/` 或 `overrides/` 时）：
  ```powershell
  $env:PYTHONPATH = "src"; python -m arknights_db build; python -m arknights_db validate
  ```
- **前端构建校验**（仅改动 `web/` 时）：
  ```powershell
  Set-Location web; npm run build
  ```
