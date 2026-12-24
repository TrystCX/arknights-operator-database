# 明日方舟干员资料库 — 项目上下文摘要

## 1. 技术栈
- **数据管线 (`arknights_db`)**：Python >= 3.10、SQLite3 (WAL + FTS5 trigram)、Pillow >= 11.3（头像与立绘 AVIF 压缩）
- **Web 后端 (`arknights_web`)**：FastAPI、Uvicorn、只读 SQLite 双库查询，生产态托管 `web/dist` 与 `/avatars`
- **Web 前端 (`web/`)**：React 19、TypeScript 7、Vite 8、React Router 7、`@fontsource/oswald`、Oxlint

## 2. 核心目录树
```text
├── overrides/
│   ├── assets/doctor.png          # 博士兜帽头像原图（导出为 dist/avatars/doctor.avif）
│   ├── combat_mechanics.json      # 伤害类型/对空等战斗机制覆写
│   ├── exam_special_rules.json    # 体检特殊评级规则
│   ├── operator_nicknames.json    # 干员常用社区昵称/简称映射（热加载合并至 aliases）
│   ├── release_events.json        # 实装时间轴事件覆写
│   ├── story_aliases.json         # 剧情角色/立绘别名与屏蔽表
│   └── story_group_aliases.json   # 剧情合集别名/章节简称映射（热加载）
├── src/
│   ├── arknights_db/              # 数据抓取、解析、构建与校验 CLI (`python -m arknights_db`)
│   │   ├── paths.py               # 路径常量（DATA_RAW/OVERRIDES/DIST/AVATARS/ILLUSTS）
│   │   ├── cli.py                 # build / validate 等子命令入口
│   │   ├── fetch/                 # gamedata.py / prts.py / avatars.py
│   │   ├── parse/                 # core / filters / profile / prts_parser / skins / story / voices / combat_mechanics
│   │   └── build/                 # merge / timeline / stories / export_json / export_sqlite / export_avatars / validate
│   └── arknights_web/             # 只读 API 服务 (`python -m arknights_web`)
│       ├── app.py                 # FastAPI 路由、GZip/ETag 协商缓存、静态资源缓存、/api/illust 代理与 SPA 回退
│       ├── db.py                  # 主库与剧情库连接
│       ├── queries.py             # 干员列表、分面、详情、时间轴、语音检索查询
│       └── story_queries.py       # 剧情合集、全文检索、阅读器（注入博士头像 avatars/doctor.avif）
├── web/src/
│   ├── App.tsx                    # 路由：/、/operator/:charId（支持弹窗态）、/voices、/stories、/story/*
│   ├── api/{client.ts,cache.ts,types.ts} # API 封装、IndexedDB SWR/单飞缓存与 TS 类型定义
│   ├── hooks/                     # useDocumentTitle / useBodyScrollLock / useLongPressExclude / useRhineTheme / useScrambleText
│   ├── state/filters.ts           # 检索筛选状态与 URL 持久化
│   ├── pages/                     # 路由懒加载：SearchPage(直出) / OperatorPage / VoiceSearchPage / StorySearchPage / StoryReaderPage / NotFound
│   ├── components/                # 莱茵终端构件、筛选器、卡片/表格、时间轴、OperatorVoicesPanel、OperatorQuickSuggest
│   └── styles/{rhine-tokens.css,tokens.css,layout.css} # 莱茵生命 v3.0 同源明暗令牌与样式
├── tests/                         # test_parsers.py / test_web_queries.py / test_story_queries.py
├── data/                          # raw/（源数据）与 cache/illusts_raw/（官方无损原图 PNG）
├── dist/                          # 构建产物：arknights.sqlite、arknights_stories.sqlite、avatars/*.avif
└── deploy.ps1 / 启动网站.bat / 更新数据库.bat
```

### 近期资产与查询链路（第 1 阶段）
- `overrides/assets/doctor.png` → `export_avatars.py` 压缩导出至 `dist/avatars/doctor.avif`（160px AVIF，随 `dist/avatars` 托管于 `/avatars`）。
- `story_queries.py` 中 `_resolve_avatar_path` 在无干员映射时，为 `line_type == "decision"` 或 `speaker == "博士"` 自动注入 `avatar_path = "avatars/doctor.avif"`。

## 3. API 路由（`src/arknights_web/app.py`）
| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/meta` | 全局统计（干员数、语音数、最新实装日、可选 `stories` 统计） |
| `GET /api/operators` | 全量轻量干员列表（供前端本地多维筛选） |
| `GET /api/facets` | 各筛选维度计数与 `sub_profession_tree` |
| `GET /api/timeline` | 实装编年史事件列表 |
| `GET /api/operators/{char_id}` | 干员完整档案（天赋/技能/模组/档案/CV/立绘/皮肤/关联干员） |
| `GET /api/operators/{char_id}/voices` | 指定干员全部语音台词 |
| `GET /api/operators/{char_id}/stories` | 指定干员跨剧情合集出场清单 |
| `GET /api/search/voices?q=&char_id=&limit=&offset=` | FTS5 语音台词全文检索 |
| `GET /api/stories/groups?entry_type=&q=` | 剧情合集目录（`main`/`ss`/`mini`/`memory`） |
| `GET /api/stories/{story_id:path}` | 单场剧情阅读数据（含前后场导航、角色表、逐行内容） |
| `GET /api/search/stories?q=&entry_type=&char_id=&limit=&offset=` | FTS5 全剧情检索（含前后上下文行） |
| `GET /api/illust?id=` | 按需从镜像源拉取并缓存官方无损原图 PNG（`data/cache/illusts_raw/*.png`），支持附件下载 |
| `GET /api/voice?folder=&word_key=&voice_id=` | 按需从 `torappu.prts.wiki/assets/audio` 代理缓存 MP3（原生支持 HTTP Range 拖动） |
| `GET /avatars/*` · `/assets/*` · `/{full_path:path}` | 头像静态目录、前端静态资源与 SPA 回退 |

## 4. 数据库表结构
### 主库 `dist/arknights.sqlite`（`export_sqlite.py`）
- `operators`（75 列）：主键 `char_id`，含身份/职业/分支/阵营/异格/升变/限定/联动/实装时间与活动/获取方式/满潜数值/个人资料/六维体检及评分/皮肤与卫戍统计/伤害与对空/`avatar_path`/多值 `*_json` 列。
- `operator_details`：`char_id` 外键，存 `talents_json`、`skills_json`、`modules_json`、`profile_stories_json`、`cv_json`、`default_illusts_json`、`skins_json`、`combat_data_json`、`voice_packs_json`。
- `operator_story_appearances`：干员剧情出场汇总（`char_id`, `story_type`, `chapter_id`, `chapter_name`, `stage_count`）。
- `operator_voices` & `operator_voices_fts`（FTS5 `trigram`）：语音台词明细（含 `word_key`）与全文检索索引。
- `dict_sub_professions` & `dict_timeline_events`：分支字典与编年史时间轴字典。

### 独立剧情库 `dist/arknights_stories.sqlite`（`build/stories.py`）
- `story_groups`：剧情合集（`group_id`, `group_name`, `entry_type`, `start_time`, `story_count`）。
- `stories`：单场剧情元数据（`story_id`, `group_id`, `entry_type`, `story_code`, `story_name`, `avg_tag`, `sort_order`, `line_count`）。
- `story_lines` & `story_lines_fts`（FTS5 `trigram`）：逐行台词（`story_id`, `line_no`, `line_type`, `speaker`, `person_id`, `text`）与全文索引。
- `story_character_appearances`：角色-场次出场关联（主键 `(person_id, story_id)`，含 `line_count`, `has_sprite`）。

## 5. 核心 TS 类型（`web/src/api/types.ts`）
- **干员与检索**：`Meta`、`FacetValue`、`Facets`、`OperatorLite`、`OperatorDetail`（扩展 `Talent` / `Skill` / `Module` / `RelatedOperator` / `IllustItem` / `SkinItem`）
- **语音与时间轴**：`VoiceLangOption`、`VoicePack`、`VoiceLine`（含 `word_key`）、`VoiceHit`（含 `voice_id`）、`TimelineEvent`、`TimelineRepOperator`
- **剧情系统**：`StoryLineItem`（含 `avatar_path`）、`StorySearchHit`、`StoryGroupMatch`、`StoryStageMatch`、`StorySearchResponse`、`StorySummary`、`StoryGroup`、`StoryCastMember`、`StoryReaderData`、`OperatorStoryGroup`

## 6. 环境变量与部署
- **环境变量键名**：
  - `PYTHONPATH`：后端/数据脚本运行前指向 `src`
  - `ARKNIGHTS_HOST`：后端监听地址（默认 `127.0.0.1`）
  - `ARKNIGHTS_PORT`：后端监听端口（默认 `8000`）
  - `ARKNIGHTS_ILLUST_BASES`：逗号分隔的立绘上游镜像前缀列表（覆盖内置 jsDelivr / GitHub Raw 镜像）
- **部署脚本 (`deploy.ps1`)**：
  - 默认：构建 `web/dist`，通过 SSH+tar 同步 `src`、`pyproject.toml`、`overrides`、`web/dist` 并重启 `systemd` 服务 `arknights-db`（健康检查 `/api/meta`）。
  - 可选参数：`-SkipBuild`、`-WithData`（WAL checkpoint 后同步 SQLite 与 `dist/avatars`）、`-WithIllusts`（增量同步 `data/cache/illusts_raw/*.png`）、`-All`。
