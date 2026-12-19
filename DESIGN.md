# 明日方舟干员资料库 — 莱茵生命视觉契约（DESIGN.md · v3.0）

本文件定义本站前端 v3.0 的「莱茵生命现代科研平面 × 高密度档案终端」视觉与布局契约。

## 1. 主题路由（同源明暗双态）

- **统一品牌母体**：明暗双态共享同源 `data-rhine-theme="corporate"`，彻底移除暗色跳去《孤星》（`lone-trail`）复古样式的旧约定。
- **双态定义**：
  - `light`（默认 · Daylight Lab）：高明度洁净实验室冷白（主画布 `#F4F5F6` / 面板 `#FFFFFF` / 凹槽 `#ECEEF0`）。
  - `dark`（Matte Graphite Dark）：纯净哑光中性冷石墨（主画布 `#131517` / 面板 `#1B1E21` / 凹槽 `#101214`），严禁发蓝发紫，严禁扫描线与霓虹发光。
- **切换与持久化**：顶栏保留单个明暗切换拨片（`LIGHT` / `DARK`），持久化至 `localStorage`（`rl_mode`），首帧内联脚本同步注入 `data-rhine-theme="corporate"` 与 `data-rhine-mode` 防闪烁。

## 2. 科室语义映射

| 科室代码 | 科室全称 | 本站对应功能域 |
| :--- | :--- | :--- |
| `HR // ARCHIVE` | 人力资源考察科 | 干员检索台、多维筛选矩阵、干员个人档案 |
| `SCIEN // TELEMETRY` | 科学考察科 | 语音全文检索、全剧情检索与阅读、国服实装编年史 |

## 3. 主工作台比例与容器规范（60:40 平衡高密度）

- **桌面双栏比例（`>= 1200px`）**：**左筛选 60% : 右结果 40%**（`grid-template-columns: minmax(0, 6fr) minmax(420px, 4fr)`），左栏保留双列高密度筛选网格与 3 列并排折叠卡，右栏紧凑化干员头像卡片（标准卡 `minmax(118px, 1fr)`、头像墙 `minmax(68px, 1fr)`）以单行容纳更多干员。
- **中屏自适应（`961px–1199px`）**：`grid-template-columns: minmax(0, 56fr) minmax(360px, 44fr)`。
- **一键全屏结果态（`.is-collapsed`）**：收起左侧筛选台后结果区自动满铺（`grid-template-columns: 1fr`），适合宽表格与大批量干员浏览。
- **容器与顶栏**：主容器最大宽 `--rl-container-max: 1680px` 居中对齐；顶栏高 `--rl-topbar-height: 52px`，采用纯净实色表面 + `1px` 细底边线，无毛玻璃模糊。

## 4. 核心设计令牌（WCAG AA 合规 · 92 / 8 约束）

| 语义角色 | `light`（实验室冷白 · 默认） | `dark`（哑光冷石墨） |
| :--- | :--- | :--- |
| 主画布底 `--rl-bg` | `#F4F5F6` | `#131517` |
| 面板表面 `--rl-surface` | `#FFFFFF` | `#1B1E21` |
| 凹陷底 `--rl-surface-recessed` | `#ECEEF0` | `#101214` |
| 主墨色 `--rl-ink` | `#16181A` | `#EFF1F4` |
| 次级文本 `--rl-ink-secondary` | `#4B525B` | `#A6AEB8` |
| 弱化文本 `--rl-ink-muted` | `#636B75` | `#838C97` |
| 结构网格线 `--rl-grid` | `#E2E5E9` | `#262A2F` |
| 容器边界 `--rl-border` | `#C9CFD6` | `#343940` |
| 核心信号橙 `--rl-accent-signal` | `#E85D1F` | `#F2743B` |
| 橙底文字 `--rl-accent-ink` | `#16181A` | `#131517` |
| 文本态信号橙 `--rl-accent-text` | `#B53D0B` | `#F68E5E` |
| 辅助青绿 `--rl-teal` | `#0E8A7E` | `#2CB5A6` |
| 独立焦点环蓝 `--rl-focus-ring` | `#1F5AA8` | `#5CA0F2` |

- **92 / 8 面积约束**：中性基底与结构灰占画面 `>= 92%`，功能强调色总面积 `<= 8%`。
- **对比度与焦点红线**：
  - 所有亮橙实色块（`background: var(--rl-accent-signal)`）上**强制叠深墨字 `--rl-accent-ink`（`#16181A` / `#131517`）**，严禁亮橙叠白字。
  - 全局 `:focus-visible` 统一使用独立焦点环蓝 `outline: 2px solid var(--rl-focus-ring); outline-offset: 2px;`，禁止输入框等控件吞掉焦点提示。
  - 严禁硬编码旧霓虹青（`#18d1ff`）或霓虹黄，严禁径向发光背景，仅在详情页立绘浮层控制条（`.hero-switcher-dock`）保留局部光学玻璃观察窗语义。

## 5. 现代平面圆润度、几何装饰与排版三角色

- **语义圆角阶梯（外圆润 · 内精密）**：
  - `--rl-radius-none: 0px`：内部共边数据表格单元格与分隔线。
  - `--rl-radius-xs: 4px`：微徽章、状态标签、已选条件胶囊、体检矩阵单元。
  - `--rl-radius-sm: 6px`：按钮、筛选芯片、职业分体卡、输入框、下拉框、分段切换器。
  - `--rl-radius-md: 8px`：干员卡片、筛选分类面板、信息面板、剧情行、时装卡片。
  - `--rl-radius-lg: 12px`：编年史弹窗、干员详情弹窗、立绘灯箱视口。
  - `--rl-radius-pill: 9999px`：状态指示灯与昼夜拨片圆点。
- **背景矢量装饰**：保留清晰锋利的 `1px–1.25px` 精密矢量几何圆弧、双同心轨道圆与细十字标尺锚点（极低不透明度，移除 `blur` 模糊）。
- **字体三角色**：
  - **正文与标题**：`Inter` + 现代无衬线中文栈（`MiSans` / `HarmonyOS Sans SC` / `Noto Sans SC` / `PingFang SC` / `Microsoft YaHei`），正文基准 `14px / 1.57`。
  - **等宽遥测码 `.mono`**：`IBM Plex Mono` + 系统等宽栈，绝不绑定窄挤字体。
  - **装饰水印 `--rl-font-watermark`**：`Oswald`（仅 700 字重），严格限定于详情页 `.hero-ghost-name` 水印。
  - **数字对齐**：全部 `.num` 与 `.mono` 以及统计/星级/费用数值强制 `font-variant-numeric: tabular-nums`。

## 6. 统一动效参数、完整状态机与工程红线

1. **统一动效参数（高初速强阻尼机械刻度感）**：
   - 微交互（`--rl-dur-micro: 140ms`，`--rl-ease-snap: cubic-bezier(0.2, 0.85, 0.3, 1)`）：按钮/芯片按压确认、导航/Tab 底部 `scaleX` 刻度线、遮罩显隐。
   - 容器展开（`--rl-dur-expand: 280ms`，`--rl-ease-mech: cubic-bezier(0.22, 1, 0.36, 1)`）：弹窗空间抬升、移动端抽屉滑入、手风琴/二级子抽屉展开、立绘切换。
   - 退场基准（`--rl-dur-exit: 160ms`，`--rl-ease-exit: cubic-bezier(0.4, 0, 1, 1)`）。
2. **完整状态机与零布局抖动**：
   - 按钮、筛选芯片、职业分体卡、Tab、输入框与卡片完整覆盖 `default / hover / active / focus-visible / selected / disabled`；默认态与激活态保持字重一致，杜绝点击切换时横向宽窄跳动。
   - 骨架屏采用纯合成层 `::after` `translateX` 扫光替代 `background-position` 重绘，高度与真实干员卡片对齐防 CLS 抖动。
3. **工程性能与无障碍红线**：
   - **严禁对 443 张干员卡片施加 stagger 或 layout flip**；保留 `content-visibility: auto`。
   - 仅动画 `transform` 与 `opacity`（配合必要离散色值），禁止对 `width/height/top/left/box-shadow/background-position` 做高频过渡；禁止默认 `ease`/`all`。
   - 完整响应 `@media (prefers-reduced-motion: reduce)`，减弱动效时归零所有位移与扫光动画。
