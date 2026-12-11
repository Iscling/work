# Story P0-8: 舞台模型移植（培养并观察细菌菌落）

## Status

Ready for Review

## Story

作为教研老师，
我需要真实资源里的培养皿交互（划线、灼烧、培养、问答）按 `ExperimentModel` 契约跑在外壳里，
以便内容包与舞台解耦：以后换学科只换模型，不改外壳。

## 依据

- 架构 AD-03：舞台只通过 `ctx` 触达外壳（`advance / toast / setTargets / guide / onLayout`）
- 契约：`template/runtime/tx-model-api.js`（`mount / enterStep / reset / destroy`）
- 体检结论：`_bmad-output/audits/2026-12-11-bacteria-colony-source.md`（迁移顺序第 2 步）
- 内容包：`resources/bacteria-colony/content.json`（1 任务 × 7 步骤，P0-7）

## Acceptance Criteria

1. **AC1** 模型实现四方法契约；7 个内容包步骤对应 7 个阶段，阶段内 2–4 个子动作全部完成才 `ctx.advance()`。
2. **AC2** canvas 绘制：三区划线按进度"长出来"（`zoneProgress`），培养 24 小时后按固定种子生成菌落，回归可复现。
3. **AC3** 问答：3 道题逐题解锁；错答标红、不推进、不放出下一题；正答锁定选项并揭示下一题；3 题答完才进入完成态。
4. **AC4** 复位与销毁：`reset()` 清定时器 / rAF / 状态类名 / 画布 / 问答；`destroy()` 移除 root 与注入的 `<style>`。
5. **AC5** 布局：720/960/1280/1920 四视口下问答卡与培养皿**零重叠**，问答卡内容不产生内部滚动。
6. **AC6** 动效降级只用 `ctx.prefersReducedMotion`（`dur()` 返回 0），不写 `prefers-reduced-motion` 媒体查询（M11c 禁用）。
7. **AC7** 新增 `model-bacteria.test.mjs`：全流程、真实时长互斥、复位、销毁 4 条用例；`npm test` 全绿。
8. **AC8** 构建产物通过 M1、M2（四视口）、M11a/b/c，并用 `audit-resource` 复检（模型注入的样式不在 `.css` 文件里，靠构建产物兜底）。
9. **AC9** 临时驱动脚本（`.tmp-drive.mjs` / `.tmp-shots*.mjs`）删除，能力沉淀进测试。

## Tasks / Subtasks

- [x] T1 移植 canvas 舞台：培养皿 / 酒精灯 / 试管 / 接种环 / 培养箱 / 问答卡
- [x] T2 移植子步骤状态机（`state.sub` + `finishSub`），接上 7 个阶段的推进点
- [x] T3 修复阶段 4 不推进（`streak` 增加 `isLast` 参数）
- [x] T4 布局：工具条改右侧竖排 dock；观察阶段培养皿左移；`max-width:800px` 收窄问答卡
- [x] T5 `openApp` 支持 `reducedMotion`，新增 `model-bacteria.test.mjs` 4 条用例
- [x] T6 清理临时脚本，跑全量测试 + M1/M2/M11 + 构建产物体检

## Dev Notes

- **子步骤留在模型内部**：源资源是 7 阶段 × 2–4 子步骤，内容包只表达 7 个步骤；子步骤是舞台的操作序列，外壳不感知。这样内容包换学科时不用重写"阶段"概念。
- **阶段 4 的推进点**：`streak(zone, isLast)` 里原写法 `var done = zone === 3` 会让一区划线永远不 `advance()`，外壳卡在步骤 4 等一个不存在的按钮。改为显式传 `isLast`，`streak(1,true)` / `streak(2,false)` / `streak(3,true)`，推进点写在调用处而不是模型内部推断。
- **为什么观察阶段培养皿要左移**：问答卡固定在右侧 dock（宽 40%，最小 300px）。960 下培养皿右缘 714、问答卡左缘 624，重叠 90px——盖住的正是二区划线轨迹。加 `.tx-bac.is-qa .tx-bac-dish{left:26%}` 后四视口重叠面积均为 0；720 视口舞台只有 436px 宽，再用 `@media (max-width:800px)` 把培养皿收到 36%、问答卡收到 260px。
- **确定性随机**：菌落布局用 `mulberry32(20260920)`，同一份内容每次构建/回归的菌落位置一致，截图对比才有意义。
- **动效降级不碰 CSS 媒体查询**：`prefers-reduced-motion` 在 Chromium 53 不可用（M11c 禁用），统一走 `ctx.prefersReducedMotion`；测试用 Playwright 的 `reducedMotion: 'reduce'` 把 25 秒流程压到 2 秒，另留一条真实时长用例守住时序。
- **门禁缺口（记录，不在本故事修）**：M11c 只扫 `*.css` 文件，模型通过 JS 字符串注入的样式扫不到。当前用 `node tools/audit-resource.mjs dist/bacteria-colony/index.html` 兜底（PASS）；后续 M11c 应支持"从 JS 中提取样式字符串"或直接扫构建产物。
- **面板步骤列表仍不可点击**：7 步在 960 下需要滚动，与 P0-7 记录的已知限制一致，等 M13 行为门禁确定后再决定是否加"滚动到当前步"。

## Dev Agent Record

### File List

**新增**

- `resources/bacteria-colony/model.js`（846 行，含注入样式）
- `tools/__tests__/model-bacteria.test.mjs`

**修改**

- `tools/harness/app.mjs`（`openApp` 支持 `reducedMotion`）
- `tools/__tests__/app.test.mjs`（真实资源用例只保留外壳断言，流程交给模型用例）

**删除**

- `tools/.tmp-drive.mjs`
- `tools/.tmp-shots.mjs`
- `tools/.tmp-shots2.mjs`

### Completion Notes

- 测试：`npm test` → **98/98 通过**（新增模型 4 条）。
- 构建：`dist/bacteria-colony/index.html` **65.2 KB** 单文件。
- 门禁：M1 PASS；M2 四视口 PASS（720x540 / 960x720 / 1280x800 / 1920x1080，问答卡与培养皿重叠面积均为 0，卡片 `scrollHeight == clientHeight`）；M11a/b/c PASS。
- 体检：`audit-resource dist/bacteria-colony/index.html` → PASS（3 个样式块 / 7 个脚本块全部合规）。
- 截图核对：960 下步骤 7 三道问答与三区菌落同时可见；720 下卡片收窄到 260px、培养皿 156px 仍可辨认。
- 已知限制：
  - 720x540 是兜底视口，培养皿只有 156px，菌落细节偏小。
  - 观察阶段培养皿左移后会盖住酒精灯/试管道具（该阶段已无操作，属可接受遮挡）。
  - M11c 的样式扫描缺口见 Dev Notes 最后一条。
