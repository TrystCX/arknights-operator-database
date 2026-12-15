# 明日方舟干员资料库 — 前端工程优化与移动端架构底线

- **目标站点**：`http://124.223.208.147:7999/`
- **当前技术栈**：Vite + React Router + 纯手写 CSS（后端 Uvicorn）
- **文档定位**：纯工程性能、移动端信息架构与物理防呆约束；**视觉风格、色彩、字体排版、组件形态及动效语言 100% 交由莱茵生命 UI Skill 与前端动效 Skill 定义**，本文档不作任何审美预设。
- **最后更新**：2026-12-13 11:17 (UTC+9)

## 一、首屏加载与网络传输优化（纯工程）

1. **开启 Gzip / Brotli 压缩**
   - 实测 `index.js`（358 KB）、`index.css`（58.5 KB）、`/api/operators`（666 KB，443 条记录）和 `/api/timeline`（77 KB）均未压缩，首屏纯文本传输超 1.1 MB。
   - 在 FastAPI/Uvicorn 挂载 `GZipMiddleware`，或在前置 Nginx/Caddy 开启 Brotli/Gzip。
2. **补齐构建产物强缓存**
   - `/avatars/*.avif` 已配 `cache-control: public, max-age=604800`（单张约 6 KB），保持即可。
   - 带文件 hash 的 `/assets/index-*.js` 与 `.css` 缺少 `Cache-Control`，应补充 `Cache-Control: public, max-age=31536000, immutable`（`index.html` 保持 `no-cache`）。
3. **解耦首屏 `Promise.all` 阻塞**
   - 首页当前通过 `Promise.all([L.operators(), L.timeline().catch(() => [])])` 同时等待两个接口才更新状态：
     - `/api/timeline`（77 KB）仅在打开时间轴时使用，应改为按需懒加载，移出首屏阻塞链路。
     - 筛选区选项（职业分支、费用区间等）当前依赖 666 KB 的 `/api/operators` 返回后在 `useMemo` 中计算，应改为优先使用后端已有的轻量接口 `/api/facets`（13 KB）独立渲染筛选结构，避免左右两栏互相拖累。
4. **低频全量数据本地缓存（Stale-While-Revalidate）**
   - 干员资料库按游戏版本低频更新，`/api/meta` 已提供 `latest_release` 与 `total_records` 可作版本指纹。
   - 将 `/api/operators` 缓存至 `IndexedDB`（或后端配合 `ETag` + `Cache-Control`），刷新时优先读缓存秒出内容，后台比对 `/api/meta` 有变动再静默拉新。
5. **消除 SPA 串行请求瀑布流与拆分大包**
   - 在 `index.html` 中对核心数据接口加 `<link rel="preload" as="fetch" href="/api/operators" crossorigin>`，避免等 358 KB JS 解析挂载后才发首个数据请求。
   - 用 `React.lazy` 按路由拆分 `/voices`、`/stories`、`/story/*`，并评估精简 `/api/operators` 中非首屏必需的长数组字段（如 `story_groups`）。

## 二、渲染性能与前端健壮性（纯工程）

1. **443 条干员列表的渲染优化**
   - `op-grid`、`op-grid-compact` 和 `op-table` 目前直接全量 `.map()` 挂载 443 个 DOM 节点，高频切换筛选条件时重排开销大。
   - 轻量方案：给列表项加 `content-visibility: auto; contain-intrinsic-size: ...`；彻底方案：分批渲染（先渲首批 + `IntersectionObserver` 触底追加）或使用 `@tanstack/react-virtual`。
2. **动效性能红线（不限制动效风格，仅约束性能）**
   - 不对 443 张干员卡片同时执行逐个错峰入场（Stagger）或全局重排动画（Layout Flip），防止筛选切换掉帧。
   - 动效属性优先控制在 GPU 合成层（`transform`、`opacity`），避免对 `width`、`height`、`top/left`、`box-shadow` 或大面积 `backdrop-filter` 做持续动画。
   - 保留代码里已有的 `@media (prefers-reduced-motion: reduce)` 降级机制。
3. **字体加载与视口健壮性**
   - 排查现有 15 条 `@font-face` 是否完整配置了 `font-display: swap` 与 `unicode-range` 分片，避免中文字体阻塞首屏文本显示。
   - 按路由和当前干员/剧情名称动态更新 `document.title`。
   - 将 `.app-shell`、弹层与全屏容器中的 `100vh` 升级为 `100dvh`（以 `100vh` 作回退），并兼顾 `env(safe-area-inset-bottom)` 安全区。

## 三、移动端信息架构与物理防呆底线

当前 `index.css` 仅有 `width <= 1120px` 与 `width <= 960px` 两档宽度断点，960px 以下无移动端适配。以下仅锁定**信息层级与物理防呆底线**，具体视觉样式、导航形态与交互细节均由莱茵生命 UI Skill 决定：

1. **全局防横向溢出**
   - 补齐手机端响应式断点（如 `<= 768px` 与 `<= 480px`）。
   - 清理小屏下的硬编码最小宽度（如 `.search-workspace` 的 `minmax(460px, 1fr)`、`.skins-grid` 的 `minmax(320px, 1fr)`、`.tl-search` 的 `width: 260px`），确保 360px–390px 视口下任何页面（`/`、`/operator/:charId`、`/voices`、`/stories`、`/story/*`）无全局横向滚动条。
2. **干员检索台（`/`）的移动端三段式信息层级**
   - **顶层 — 大类筛选入口**：放置现有 3 个筛选大类（`战斗相关`、`档案信息`、`版本与收集`）入口并透出各自的已选计数 `activeCnt`；点击某大类后进入仅包含该大类的专项筛选界面，不再把三大类堆在同一个超长滚动列表里。
   - **中层 — 已选筛选条件区（`.active-bar`）**：位于大类入口下方、干员列表上方。必须具备**高度受控的防撑爆机制**（无论勾选多少条件，默认不无限折行把干员列表顶出首屏，例如单行横滑 + 展开/清空控制）；无筛选条件时不占位（保留 `te > 0` 逻辑）；保留包含/排除（`.is-exclude`）区分与单项快速移除能力。
   - **底层 — 干员列表**：修复因 `.results-pane` 左右 `52px` 内边距 + `.op-grid` 的 `minmax(172px, 1fr)` 触发 `410px` 阈值、导致主流手机（360px–393px）塌缩成单列巨型头像的问题，小屏下强制保证多列排布；表格视图（`.table-wrap`）保证容器内横向可滑或提供替代视图。
3. **触控与弹层物理底线**
   - 触屏端所有可交互控件需保证可稳定点选的触控热区（重点排查当前仅 `28px` 高的 `.exam-cell-btn`、7 列 `.exam-matrix-cells` 及 `.active-pill`）。
   - 任何专项筛选界面、干员详情（`.detail-modal-sheet`）、时间轴（`.tl-modal`）打开时锁定底层 `body` 滚动，防止滚动穿透；小屏大面积遮罩慎用高开销的 `backdrop-filter: blur`。

## 四、与莱茵生命 UI Skill 协作边界及验收

- **职责划分**：莱茵生命 UI Skill + 前端动效 Skill 全权负责色彩、字体与字号体系、排版布局、导航与弹层组件形态、动效语言；本文档仅负责首屏传输与接口解耦、列表性能、移动端三段式信息层级及防溢出/防塌缩/防穿透底线。
- **验收清单**：
  - [ ] 二次刷新首页不再出现 2 秒空壳等待（压缩 + 缓存 + 接口解耦生效）
  - [ ] Chrome DevTools（`375×812`、`390×844`）及真机全路由无横向滚动条
  - [ ] 手机端干员列表稳定多列显示，不再出现单列巨型头像，且切换筛选不掉帧
  - [ ] 手机端大类专项筛选、已选条件防撑爆、弹层防底层滚动穿透均验证通过
