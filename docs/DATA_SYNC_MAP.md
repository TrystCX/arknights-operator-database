# 数据自动同步覆盖范围与空缺清单（DATA_SYNC_MAP）

> **给后续 AI Agent 的提醒**：当你的开发任务涉及**干员语音音频、基建/肉鸽/关卡/敌人等新解包表、图标/Spine 资源、新 SQLite 表或新缓存目录**时，请先阅读本文件，确认该数据是否已被 GitHub Actions 自动同步覆盖，并按第 3 节的 4 步清单完成联动。

## 1. 自动同步机制概览

- **工作流**：[.github/workflows/auto-sync-db.yml](../.github/workflows/auto-sync-db.yml)
- **增量脚本**：[scripts/ci_incremental_sync.py](../scripts/ci_incremental_sync.py)
- **触发频率**：每 6 小时一次（北京时间 `00:30 / 06:30 / 12:30 / 18:30`），同时支持在 GitHub Actions 页面手动 `Run workflow`（可选 `force` 强制重建）。
- **状态文件**：云服务器 `/opt/arknights-db/dist/.last_sync_state.json`，记录：
  - `gamedata_commit`：上次已同步的 `Kengxxiao/ArknightsGameData` commit hash
  - `pending_pids`：上次因上游尚未出图（404）而留待下轮补抓的 `portrait_id` 列表
- **安全红线**：自动同步**只推送数据与资产**（`arknights.sqlite`、`arknights_stories.sqlite`、`dist/avatars`、新增官方原图 PNG、`overrides/illust_focus.json`），**绝不覆盖**线上 `src/` 与 `web/dist/` 代码；数据库切换自带备份与健康检查失败自动回滚机制。

---

## 2. 同步覆盖矩阵（三类清晰边界）

### ✅ 已自动更新并上线

| 数据类别 | 上游来源 | 产物 / 目标路径 |
| :--- | :--- | :--- |
| 干员核心与养成（技能/天赋/模组/档案/满潜/攻击范围） | `Kengxxiao/ArknightsGameData`（`SPARSE_PATHS` 13 张 Excel 表） | `dist/arknights.sqlite` |
| 时装与默认立绘元数据（品牌/画师/获取方式/台词） | `skin_table.json` | `dist/arknights.sqlite` |
| **干员语音文本、多语种 CV 与语音包索引 (`voice_packs_json`)** | `charword_table.json` | `dist/arknights.sqlite`（含 `operator_voices_fts`） |
| 全量剧情（主线 / SS / 故事集 / 干员密录）与角色出场索引 | `zh_CN/gamedata/story/...`（4 个目录） | `dist/arknights_stories.sqlite`（含 `story_lines_fts`） |
| 实装日期、卡池来源、限定/中坚迁徙、公招池、卫戍记录 | PRTS Wiki（9 个 Wikitext / 渲染 HTML 接口） | `dist/arknights.sqlite` |
| 干员头像 AVIF | `yuanyan3060/ArknightsGameResource/avatar/` | `dist/avatars/*.avif` |
| 新增立绘官方原图 PNG + 原图坐标系半身锚点 | `ArknightsGameResource`（`skin/` + `portrait/`） | `data/cache/illusts_raw/*.png`、`overrides/illust_focus.json`（`version: 2`，自动 commit 回 `main`） |

### ⚡ 运行期按需代理（不在自动预拉取管线内）

| 资源 | 当前机制 | 限制与注意事项 |
| :--- | :--- | :--- |
| **干员语音 MP3 音频（模块已完成）** | 后端 `GET /api/voice` 实时代理 `torappu.prts.wiki/assets/audio` 并落盘服务器 `data/cache/voices/` | 语音**文本、CV 与 `voice_packs_json` 索引已随库自动更新**，但全量多语种 MP3 达数十 GB，云服务器剩余磁盘（~21 GB）无法全量预存，因此**不会由 Actions 预拉取**。若后续新增语音音源、改动 `word_key` 映射规则或增加缓存容量治理，必须单独评估后端代理与清理策略。 |
| 历史未预上传的官方原图 PNG | 后端 `GET /api/illust` 直接返回官方无损原图 PNG（已取消预览 AVIF 双套架构）；服务器缺少的历史原图会自动回源拉取并落盘 `data/cache/illusts_raw/`，也可本机手动运行 `上传立绘资源到服务器.bat` | 默认 CI 仅以 **`overrides/illust_focus.json` 缺失项 + `pending_pids`** 判定新增立绘并抓取官方原图 PNG，不会因服务器尚未预存全部历史原图而误触发 ~4 GB 全量下载（如需强制补缺可显式传 `--include-missing-raw`）。 |

### ⚠️ 当前未接入的数据空缺（新功能开发重点提醒）

1. **未拉取的游戏解包表**：`src/arknights_db/fetch/gamedata.py` 的 `SPARSE_PATHS` 采用白名单制，当前**不包含**：
   - 基建技能与排班（`building_data.json`）
   - 敌人图鉴 / 关卡 / 掉落 / 道具（`enemy_handbook_table.json`、`stage_table.json`、`item_table.json` 等）
   - 集成战略（肉鸽）、生息演算、保全派驻等专题表
   - 技能图标、模组图标、物品图标、Spine 小人骨骼等静态美术资源
2. **人工覆写表 (`overrides/*.json`)**：
   - `operator_nicknames.json`（社区昵称）、`combat_mechanics.json`（战斗机制特例）、`release_events.json`（实装活动覆写）、`story_aliases.json` / `story_group_aliases.json`（剧情别名与屏蔽表）依赖人工或 Agent 补充，新干员/新剧情上线后不会自动生成这些覆写项。
3. **PRTS 历史立绘高清升级 (`upgrade-raw`)**：
   - 定时任务不自动全量扫描 PRTS 替换低分辨率旧图；如需升级旧图请在本机手动执行 `python -m arknights_db upgrade-raw --dry-run` 评估后再跑。
4. **前后端代码发布**：
   - `src/` 与 `web/dist/` 不随 GitHub Actions 自动部署，代码上线仍由开发者在确认测试通过后运行 `deploy.ps1`。

---

## 3. 新功能扩展数据源时的 4 步联动清单

以后每当为本项目接入新数据（例如新解包表、语音音频扩展、图标缓存、新数据库等），请依次检查并更新：

1. **拉取层**：在 [src/arknights_db/fetch/gamedata.py](../src/arknights_db/fetch/gamedata.py) 的 `SPARSE_PATHS`（或 `src/arknights_db/fetch/prts.py`）添加新数据源；若涉及非 `ArknightsGameData` 的新上游仓库，务必在 `check` 阶段评估是否也需要比对新上游的 commit/版本。
2. **构建与质检层**：完成 `parse/` → `build/` 落库逻辑，并在 `src/arknights_db/build/validate.py` 补上核心覆盖率或基准样例断言（防止 CI 放行残缺数据）。
3. **自动同步层**：
   - 若新增了输出 SQLite 文件或静态资产目录，同步更新 [scripts/ci_incremental_sync.py](../scripts/ci_incremental_sync.py)（检查/WAL checkpoint/上传清单）与 [.github/workflows/auto-sync-db.yml](../.github/workflows/auto-sync-db.yml)（tar 同步与原子回滚清单）。
   - 若新增了**运行期大体积缓存**（如多语种音频、视频、Spine），明确标注磁盘上限与清理/预热策略，不要盲目塞进 CI 全量同步。
4. **文档层**：按 [AGENT.md](../AGENT.md) 规则同步更新 `CONTEXT.md` 与本文件（将已完成接入的项从“未接入空缺”移入“已自动更新”或“运行期按需代理”）。

---

## 4. GitHub Secrets 一次性配置指引

在云服务器（`my-server`）执行一次，生成**专用部署密钥**（不复用个人日常私钥）：

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_actions_akdb -N "" -C "github-actions-akdb"
cat ~/.ssh/github_actions_akdb.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/github_actions_akdb   # 复制完整私钥内容（含 BEGIN/END 行）
```

然后打开 GitHub 仓库 → `Settings` → `Secrets and variables` → `Actions` → `New repository secret`：

| Secret 名称 | 必填 | 示例 / 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `SSH_HOST` | ✅ | `124.223.208.147` | 云服务器公网 IP 或域名 |
| `SSH_KEY` | ✅ | `-----BEGIN OPENSSH PRIVATE KEY----- ...` | 上一步生成的专用私钥全文 |
| `SSH_USER` | 可选 | `root` | 登录用户名 |
| `SSH_PORT` | 可选 | `22` | SSH 端口 |
| `REMOTE_DIR` | 可选 | `/opt/arknights-db` | 服务器项目根目录 |
| `APP_PORT` | 可选 | `7999` | 后端健康检查端口 |

> **首跑验证提示**：配置完 Secrets 并把本批自动化文件推送到 `main` 后，先在 GitHub Actions 页面手动点一次 `Run workflow` 观察日志；如果某次构建失败，任务会在质检门禁或健康检查阶段自动中止/回滚，不影响线上服务。
