# Story P0-6: 外壳渲染 + 模型契约落地

## Status

Ready for Review

## Story

作为教研老师，
我要构建出来的 HTML 打开就有内容、点一下就往下走、走完能看到结论，
以便"内容包 → 可运行的实验页面"这条链路第一次真正打通，而不是四区空壳。

## 依据

- 架构 AD-04：模型契约 `window.ExperimentModel = { mount, enterStep, reset, destroy }` + `ctx`
- 架构 AD-09：四区渲染职责划分——导航/面板/完成态归外壳，舞台归模型
- 架构 AD-01：内容与模型都在构建时内联，运行时不加载任何外部文件
- 状态机 `idle → entering → active → completed → reset`（P0-2）

## Acceptance Criteria

1. **AC1** 启动即渲染：导航显示资源标题与"任务 1/2 · 步骤 1/2"，面板显示任务名/描述/步骤列表，首个步骤 `is-active`，舞台出现模型按钮。
2. **AC2** 点舞台按钮推进步骤：`stepIndex` +1，导航进度、`is-active`/`is-done`、按钮文案同步更新。
3. **AC3** 跨任务推进时面板整体换任务，导航变"任务 2/2"。
4. **AC4** 走完全部步骤进入 `completed`，展示结论列表与"再做一次/返回"两个按钮。
5. **AC5** 点"再做一次"回到 `active` 且 `taskIndex/stepIndex/completedTasks` 全部归零，完成态视图被清除。
6. **AC6** 模型契约不合格时 `TX.assertModel` 返回可读原因（如"模型缺少方法 enterStep()"），启动不静默白屏。
7. **AC7** `ctx.setTargets` / `ctx.guide` 能把 `.is-target` / `.is-guided` 加到舞台内对应 `[data-target]` 元素上。
8. **AC8** 全流程无控制台错误、无 `pageerror`；构建产物同时通过 M1、M2。
9. **AC9** `npm test` 全绿；M11 a/b/c 对新增的 5 个运行时 JS 仍 PASS。

## Tasks / Subtasks

- [x] T1 写 `template/runtime/tx-model-api.js`（`assertModel` + `createContext`）
- [x] T2 写 `template/runtime/tx-render.js`（导航/面板/完成态渲染 + `boot` + `toast` + 流程编排）
- [x] T3 写 `template/models/sample-model.js`（最小可用模型，兼作契约文档）
- [x] T4 改 `template/index.html`（引入三个脚本 + 内容/模型/启动槽位）
- [x] T5 改 `tools/build.mjs`（注入 `model.js`，资源没有则退回示例模型）
- [x] T6 写 `template/styles/components.css`（导航/步骤/完成态/按钮/toast/示例模型）
- [x] T7 写 `tools/harness/app.mjs` + `tools/__tests__/app.test.mjs` 覆盖 AC1–AC8
- [x] T8 跑 `npm test`、`gate:m1`、`gate:m2`、`gate:m11`，并截图核对 960/1280

## Dev Notes

- **外壳与模型的边界**：外壳只渲染导航/面板/完成态，从不碰舞台内部；模型只通过 `ctx` 触达外壳（`advance`/`complete`/`toast`/`guide`/`setTargets`），不直接调 `TX.setState`。这条边界是后面所有资源可替换的前提。
- **推进由模型驱动**（`ctx.advance()`），面板步骤列表是纯展示，不可点击。理由：步骤"是否完成"只有模型知道，外壳不该猜。
- **`advance()` 三段递进**：还有下一步 → 步进；本任务走完但还有任务 → 换任务并从第 0 步开始；都没有 → `complete()`。
- **`reset()` 走完整状态机路径**：`completed → reset → entering → active`，不是直接 `setState` 回 `active`，否则状态机形同虚设。
- **模型来源**：`resources/<id>/model.js` 存在就用它，否则用 `template/models/sample-model.js`。后者是示例，也是契约的活文档。
- **不引入 jsdom**：DOM 行为一律用真 Chromium 验（Playwright 已在 P0-4 就位），单测只覆盖纯逻辑。7 条用例全套 1.9 秒。

## Dev Agent Record

### File List

**新增**

- `template/runtime/tx-model-api.js`
- `template/runtime/tx-render.js`
- `template/models/sample-model.js`
- `tools/harness/app.mjs`
- `tools/__tests__/app.test.mjs`

**修改**

- `template/index.html`（引入运行时脚本、内容/模型/启动槽位、调整加载顺序）
- `template/styles/components.css`（从空占位补成完整组件样式）
- `tools/build.mjs`（`injectModel` + `MODEL_SLOT`）
- `tools/__tests__/build.test.mjs`（内联脚本数 3 → 7）

### Completion Notes

- 测试：`npm test` → **88/88 通过**（本故事新增 7 条真浏览器用例）。
- 门禁：`gate:m1` PASS（13→19 KB 单文件）、`gate:m2` 四视口 PASS、`gate:m11` 5 个 JS 文件 PASS。
- 截图核对：1280 与 960 两档下导航/面板/舞台比例正常，步骤高亮与按钮引导框正确显示。
- **测试抓到一个真 bug**（P0-6 之前一直潜伏）：`<script>` 里 `window.__CONTENT__ = ...` 排在 `tx-core.js` **之后**，而 `tx-core` 在加载时就把 `__CONTENT__` 收进 `TX.content`——先前的模板没有 `boot()`，所以没人读到 null，问题不显形。本轮引入启动器后立刻表现为整页空白。已把内容脚本提到运行时之前并加注释锁死顺序。
- 自纠一处 token 误用：`components.css` 初版用了 `--tx-color-text-weak` / `--tx-radius-inner` / `--tx-color-fill` / `--tx-line-height-relaxed` 四个不存在的 token（CSS 变量未定义不会报错，会静默失效）。已全部换成 tokens.css 里实际存在的名字。
- 已知限制：
  - 面板步骤不可点击跳转，只能按顺序推进——符合真实实验流程，但教研调试时略慢。
  - `ctx.onLayout` 只挂了 `resize`，没有 ResizeObserver（Chromium 53 无此 API），窗口尺寸变化以外的情况不会触发。
  - 完成态只有文字结论，图片需资源在 `completion.image` 提供且打包进 `assets/`。
