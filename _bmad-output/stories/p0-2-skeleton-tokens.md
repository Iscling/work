# Story P0-2: Tokens + 四区骨架 + 状态机

## Status

Ready for Review

## Story

作为框架维护者，
我要一套锁定骨架（token、四区 DOM、状态机），
以便所有实验资源共享同一套几何与状态语义，任何 agent 都不会写出第二套。

## 依据

- 架构 AD-07 / AD-08 / AD-09 / AD-10 / AD-11
- 设计规范 §2.1 布局、§3 顶部导航、§4 任务板块、§7 字体
- 直接失败判据 #21（滚动条）、#34（核心标签 <12px）、#40（touch-action）

## Acceptance Criteria

1. **AC1** `template/styles/tokens.css` 定义颜色、字号、行高、间距、圆角、时长、层级全部 token；无魔法数。
2. **AC2** M11c CSS 基线门对 `template/` 通过；对含 `display:grid` / `gap` / `clamp()` / `:is()` / `backdrop-filter` / `position:sticky` / `prefers-reduced-motion` 的样式判 FAIL。
3. **AC3** `tx-state.js` 非法阶段迁移抛 `RUNTIME_INVALID_TRANSITION`，合法迁移更新 `phase`。
4. **AC4** `setState` 浅合并且只通知一次订阅者；未变化的 patch 不触发通知。
5. **AC5** `template/index.html` 含四区 `data-tx-nav` / `data-tx-task-panel` / `data-tx-stage` / `data-tx-toast`，viewport 锁定，脚本顺序 `tx-state` 先于 `tx-core`。
6. **AC6** M11a/M11b 扫描 `template/runtime` 通过（运行时必须是 ES2016 script）。
7. **AC7** `npm test` 全绿。

## Tasks / Subtasks

- [x] T1 `template/styles/tokens.css`
- [x] T2 `template/styles/base.css`（reset + 四区 + 断点 + 平板守卫）
- [x] T3 `template/index.html`（四区骨架 + viewport）
- [x] T4 `template/runtime/tx-state.js`（纯状态机，无 DOM）
- [x] T5 `template/runtime/tx-core.js`（TX 命名空间 + setState + log）
- [x] T6 `tools/gates/m11c-css.mjs`（CSS 53 黑名单）
- [x] T7 测试：`tx-state.test.mjs` / `m11c.test.mjs` / `template-structure.test.mjs`
- [x] T8 跑全量 `npm test` 与 `npm run gate:m11`

## Dev Notes

- 运行时文件必须 IIFE + ES2016 script，挂 `window.TX`；**不用 ESM**（`file://` 下被 CORS 拦）。
- 状态机是纯 JS，可在 Node `vm` 沙箱里直接测，不需要浏览器。
- 布局禁用 `gap`，间距用 `margin`；面板宽度按 D1"取大"规则。
- `<760px` 属规范外，面板降到 240px 保内容区可读，并记录为已知偏差。

## Dev Agent Record

### File List

**新增**

- `template/index.html`
- `template/styles/tokens.css`
- `template/styles/base.css`
- `template/styles/components.css`（占位，避免 404）
- `template/runtime/tx-state.js`
- `template/runtime/tx-core.js`
- `tools/gates/m11c-css.mjs`
- `tools/__tests__/tx-state.test.mjs`
- `tools/__tests__/m11c.test.mjs`
- `tools/__tests__/template-structure.test.mjs`

**修改**

- `tools/lib/js-files.mjs`（抽出通用 `collectFiles(inputs, ext)`，供 CSS 门复用）
- `package.json`（`gate:m11` 增加 M11c）

### Completion Notes

- 测试：39/39 通过（P0-1 的 12 + P0-2 的 27）。
- 门禁：`npm run gate:m11` 三段全 PASS（M11a 2 文件 / M11b 2 文件 / M11c 3 文件）。
- 决策：`prefers-reduced-motion` **媒体查询改为 JS `matchMedia` + `.is-reduced-motion` 类**——媒体查询需 Chromium 74，M11c 会拦；已用测试锁定该约束。
- 决策：`<760px` 面板降到 240px（规范外兜底），已在 base.css 注释标注，属**已知偏差**，需 H1 人工确认可接受。
- 已知限制：四区目前是空壳，无渲染逻辑；`components.css` 为空占位。布局正确性尚无浏览器级验证（M2 未建），此时只能保证静态结构合规。
