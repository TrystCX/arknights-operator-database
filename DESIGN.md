# 明日方舟干员资料库 — 莱茵生命视觉契约（DESIGN.md）

本文件定义本站前端的莱茵生命画内科研终端（Diegetic Lab Terminal）视觉契约。

## 1. 双维度主题路由

- **默认路由**：`data-rhine-theme="corporate"` × `data-rhine-mode="light"`（莱茵生命公司本体 · 暖灰白档案基座）。
- **主题变体（`data-rhine-theme`）**：
  - `corporate`：莱茵公司本体（Dieter Rams 工业极简实验室终端）
  - `lone-trail`：《孤星》复古宇航（1960s–70s NASA 技术手册 × 瑞士国际风格）
  - `dorothy`：《绿野幻梦》胶片梦核（老幻灯片基 × 解构几何）
- **昼夜模式（`data-rhine-mode`）**：`light` | `dark`，通过顶栏物理拨片切换并持久化至 `localStorage`（`rl_theme` / `rl_mode`），首帧前内联脚本同步注入防闪烁。

## 2. 科室语义映射

| 科室代码 | 科室全称 | 本站对应功能域 |
| :--- | :--- | :--- |
| `HR // ARCHIVE` | 人力资源考察科 | 干员检索台、多维筛选矩阵、干员个人档案 |
| `SCIEN // TELEMETRY` | 科学考察科 | 语音全文检索、全剧情检索与阅读、国服实装编年史 |

## 3. 核心设计令牌（WCAG AA 合规 · 92 / 8 约束）

| 语义角色 | `corporate + light`（默认） | `corporate + dark` | `lone-trail + light` | `dorothy + light` |
| :--- | :--- | :--- | :--- | :--- |
| 主画布底 `--rl-bg` | `#EAE5E1` | `#141619` | `#F2ECE1` | `#ECE8D9` |
| 面板表面 `--rl-surface` | `#F4F1EE` | `#1D2126` | `#FAF6EE` | `#F4F1E4` |
| 凹陷底 `--rl-surface-recessed` | `#DFD9D3` | `#0E1013` | `#E6DEC8` | `#E2DFCE` |
| 主墨色 `--rl-ink` | `#141414` | `#E6E8EB` | `#1C1B19` | `#1B2422` |
| 核心信号 `--rl-accent-signal` | `#E87A24` | `#22B8CF` | `#D9531E` | `#2F8F83` |
| 1px 网格 `--rl-grid` | `rgba(20,20,20,0.12)` | `rgba(34,184,207,0.14)` | `rgba(28,27,25,0.14)` | `rgba(47,143,131,0.18)` |

- **92 / 8 面积约束**：基底与结构灰占画面 `>= 92%`，功能强调色总面积 `<= 8%`。
- **星级色双态校准**：亮色模式下使用深饱和校准星级色（保证在暖灰白/档案纸上对比度清晰）；深色底与头像角标使用经典 PRTS 高亮星级色。

## 4. 几何、网格与排版纪律

- **锐角与圆弧**：主容器、卡片、面板与按钮严格保持 `0px–2px` 锐角；`9999px` 圆形仅限状态指示灯、昼夜物理拨片圆点与 SVG 轨道。
- **1px 共边瑞士网格**：优先使用单边折叠或 `gap: 1px; background: var(--rl-grid)`，杜绝双倍重线。
- **字体栈**：`MiSans` / `HarmonyOS Sans SC` / `PingFang SC` / `Noto Sans SC` / `Microsoft YaHei` + 等宽遥测数字体（`Oswald` 拉丁子集 + `IBM Plex Mono` / `JetBrains Mono`，启用 `tabular-nums`）。

## 5. 四层动效预算与工程红线

1. **高频微交互层（`150ms–300ms`）**：`cubic-bezier(0.22, 1, 0.36, 1)` 机械阻尼过渡（Tab、按钮、弹窗入场）。
2. **终端解码与揭幕层（`300ms–420ms`）**：干员档案 `char_id` 轻量字符解码；主标题切换触发 `300ms` 涂黑解密横向收拢（`.rl-redaction-wrap`）。
3. **瞬态通电/鉴权微闪（`240ms steps(1, end)`）**：弹窗与专项抽屉打开时单次执行（严禁常驻循环闪烁）。
4. **测绘流线（`< 750ms`）**：详情观测窗基准线干脆落定后静止。
5. **工程性能红线**：**严禁对 443 张干员卡片施加 stagger 或 layout flip**；全部动画仅操作 `transform`/`opacity`/`stroke-dashoffset`；完整响应 `@media (prefers-reduced-motion: reduce)`；移动端 `<= 768px` 关闭高开销大面积 `backdrop-filter: blur`。
