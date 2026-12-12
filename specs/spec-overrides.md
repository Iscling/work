# 工程裁决与规范补全登记表（`spec-overrides.md`）

> 本文件作为 [task-experiment-design](specs/task-experiment-design/SKILL.md) 落地学习机 WebView（Chromium 53 / Android WebView 55、无端侧通信）时的唯一工程裁决登记源。凡规范原件存在算术冲突、笔误或未定义留白，均在此透明登记并由锁定壳与门禁统一执行。

| 编号 | 关联条款 | 规范原文 / 留白 | 本工作流工程裁决 |
|---|---|---|---|
| **C1** | `tokens.css:101`、`layout-and-safe-area.md §2` | `--task-column-gap: 12px` 与 `12+266+12+660+12=962px` 溢出 `960px`；实际坐标间隙为 `288-(12+266)=10px` | 壳内锁定 `--task-column-gap: 10px`（符合规范允许的 `10–12px` 适配区间），确保 `960×600` 零溢出 |
| **C2** | `tokens.css:106-107`、`task-panel-and-content.md §1` | `tokens.css` 误把 `13px / 16px`（字号/行高）录成 `16px` 字号 | 左侧面板头部标题严格按 `font-size: 13px; line-height: 16px` 渲染 |
| **C3** | `layout-and-safe-area.md §1` | 顶栏标题框 `128×40 px` 仅容 8 汉字，易截断真实实验名 | 改用绝对居中 + `max-width: calc(100% - 280px)`（避让左右按钮区），超长时单行省略并提供 `title` 提示 |
| **C4** | `reset-and-summary.md §1` | `重做实验` 胶囊内边距实为 `padding: 5px 12px`（原文笔误作“水平内边距”） | 实装 `padding: 5px 12px`；有变化启用态统一使用 `--system-gray-2 (0.75)`，无变化禁用态用 `--system-gray-disabled` + `--system-gray-6` |
| **C5** | `reset-and-summary.md §1–2` | `resetMode=none` 严禁任何重置入口，与总结弹窗“重新实验”冲突 | 当 `resetMode === 'none'` 时，完成总结弹窗隐藏“重新实验”按钮，仅保留“返回/继续” |
| **C6** | `layout-and-safe-area.md §1`（无端侧通信） | 左上角 `<` 返回键未定义无端侧通信时的点击行为 | 保留 Figma 左上角 `<` 视觉位（`48×48` 热区 / `36×36` 白圆），点击优先回调自定义 `onBack`，否则 `history.length > 1 ? history.back() : 轻量提示`；`content.json` 支持 `meta.showBackButton: false` 一键隐藏 |
| **C7** | `layout-and-safe-area.md §3.1`、`controls-and-toast.md §3`、`reset-and-summary.md §2` | 侧栏收起柄/32px 轨道/左上浮层、Toast 皮肤、完成总结弹窗视觉细节未在静态稿中完全画出 | 全部基于 `tokens.css` 在 `template/styles/shell.css` 统一设计并锁定，展开态与 Figma 完全对齐 |
| **C8** | `layout-and-safe-area.md §2`、`controls-and-toast.md §1` | 页面顶部浅蓝斜光背景及主流程按钮渐变色标 | 背景采用纯 CSS 线性渐变 + 内联 SVG 斜向光面复刻（零外链图）；主流程按钮采用 `linear-gradient(90deg, #009EFB 0%, #3C94FF 100%)` |
| **C9** | `drag-and-guidance.md §2` | `guide-hand.png`（`188×153`，缩至 `96×78px`）指尖在图内约 `(36, 28)` 处 | 小手定位器内置热点偏移 `(36px, 28px)`，确保指尖准确落在操作目标中心 |
| **C10** | 学习机 WebView 基线（Chromium 53 / Android WebView 55） | 规范文档个别举例涉及 Grid / `0.5px` / `prefers-reduced-motion` | 全面禁用 Cr53 不兼容特性（Grid / flex `gap` / `clamp` / `sticky` / `inset` / `backdrop-filter` / `ResizeObserver` / 裸 `PointerEvent` / `async/await` / `?.` / `??`）；改用 Flex+margin、`rAF` 320ms 单源补间、Mouse+Touch+Pointer 双栈拖拽、`scale(0.5)` 细线、`.is-reduced-motion` 双轨 |
