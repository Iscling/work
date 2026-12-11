# Story P0-7: 存量资源接入（体检工具 + 第一个真实资源）

## Status

Ready for Review

## Story

作为教研/外包同学，
我拿到一份已经做好的实验资源 HTML 时，需要先知道它"在不在我们的运行基线上"，
再把它的教学内容接进我们的内容包，
以便不用重做教学设计，也能产出一份能在学习机上正确运行的交付物。

## 依据

- 架构 AD-01：交付物是单文件 HTML，运行时不加载外部文件
- 基线：Chromium 53 / Android WebView 55（M11a/b/c 三条门禁）
- 内容包契约：`tools/lib/schema.json` 1.0（P0-3）
- 四区渲染：`template/runtime/tx-render.js`（P0-6）

## Acceptance Criteria

1. **AC1** 一条命令体检任意单文件 HTML：`node tools/audit-resource.mjs <文件>`，按 M11a/b/c 汇总问题类型、次数与**整份 HTML 的行号**。
2. **AC2** 体检不依赖构建产物或 `template/`，只看外部文件；行号必须与源文件一致（抽查 `ResizeObserver` 落在 2733/2878/2879/2924）。
3. **AC3** 文件缺失返回 2（ENV_NOT_READY），有问题返回 1，干净返回 0。
4. **AC4** 提供的真实资源被如实报出 58 处不合规（CSS 54 + ResizeObserver 4），并产出迁移清单文档。
5. **AC5** 该资源的教学内容被表达为 `resources/bacteria-colony/content.json`，通过 `validate`（`PENDING_REVIEW`，因教学规范未提供）并可通过 `build`。
6. **AC6** 构建产物通过 M1、M2，无 `pageerror`；7 个步骤全部可推进到完成态。
7. **AC7** `config.taskHierarchyMode = "single"` 时导航只报"步骤 n/N"、完成态只报"共 N 个步骤"、面板不重复任务名。
8. **AC8** `single` 与"多个任务"互斥由校验器拦下（S5），不靠渲染层兜底。
9. **AC9** `npm test` 全绿。

## Tasks / Subtasks

- [x] T1 写 `tools/audit-resource.mjs`（提取内联 style/script → 复用三条扫描器 → 行号换算）
- [x] T2 写 `tools/__tests__/audit-resource.test.mjs`（干净资源、行号换算、汇总排序、缺文件退出码）
- [x] T3 对真实资源跑体检，产出 `_bmad-output/audits/2026-12-11-bacteria-colony-source.md`
- [x] T4 建 `resources/bacteria-colony/content.json`（1 任务 × 7 步骤）
- [x] T5 改 `template/runtime/tx-render.js`：`single` 模式的导航/面板/完成态文案
- [x] T6 改 `tools/validate.mjs`：新增 S5（single ⇒ 单任务）
- [x] T7 补 `app.test.mjs` 真实资源端到端用例，修 `validate.test.mjs` 的 single 用例
- [x] T8 `package.json` 加 `audit` 脚本；跑全量测试 + M1/M2 + 截图

## Dev Notes

- **体检只读源文件，不写任何产物**。它和构建是两条路：构建负责"把合法的内容变成交付物"，体检负责"判断外来文件能不能进这条流水线"。
- **行号换算是关键细节**：扫描器报的是块内行号，教研拿到"`style#1:84`"没法定位。现在按 `<style>`/`<script>` 开标签在整份 HTML 中的位置做偏移，输出 `style#1:90`，可以直接跳转。
- **体检不做自动修复**。CSS 的 54 处改造涉及布局重画（grid → flex 会改变盒模型假设），自动改写只会产出一份"看起来过了门禁、实际上错位"的文件，比不做更危险。
- **single 模式的根因**是 P0-6 的 `renderNav` 只会算"任务 i/N"，遇到只有一个任务的真实资源就会显示"任务 1/1 · 步骤 1/7"——层级噪音。修在渲染层，同时用 S5 把"single + 多任务"这种自相矛盾的配置挡在校验层。
- **没有为真实资源写 `model.js`**：本次只验证"内容包 → 外壳"这一段。舞台（canvas 器械、子步骤、QA、报告弹窗）是独立的一大块，放到下一个故事，避免一个故事里既改契约又搬 33 KB 交互逻辑。

## Dev Agent Record

### File List

**新增**

- `tools/audit-resource.mjs`
- `tools/__tests__/audit-resource.test.mjs`
- `resources/bacteria-colony/content.json`
- `_bmad-output/audits/2026-12-11-bacteria-colony-source.md`

**修改**

- `template/runtime/tx-render.js`（single 模式文案）
- `tools/validate.mjs`（S5）
- `tools/__tests__/app.test.mjs`（真实资源端到端）
- `tools/__tests__/validate.test.mjs`（single 用例对齐 S5）
- `package.json`（`audit` 脚本）

### Completion Notes

- 测试：`npm test` → **94/94 通过**（新增 5 条：体检 4 + 真实资源端到端 1）。
- 门禁：真实资源 M1 PASS、M2 四视口 PASS（720/960/1280/1920）。
- 体检结论：源资源 **58 处不合规**（`CSS_FLEX_GAP` 19、`CSS_INSET` 11、`CSS_CLAMP` 10、`CSS_GRID` 8、`RUNTIME_API_TOO_NEW` 4、`CSS_BACKDROP_FILTER` 3、`CSS_FOCUS_VISIBLE` 2、`CSS_PREFERS_REDUCED_MOTION` 1）；JS 语法 ES2016 合格。
- 最高风险不是数量最多的 `gap`，而是 2878–2924 的 4 处 `ResizeObserver`：同一脚本块内首处抛 `ReferenceError` 会让后面热区/toast 定位全部跳过，学习机上表现为"界面正常、点击无反应"。
- 截图核对：1280 下 7 个步骤完整列出（列表内部滚动，`scrollHeight 674 / clientHeight 513`），导航显示"步骤 1/7"，面板只留实验描述。
- 已知限制：
  - 舞台仍是示例模型（一个按钮），不是真实的培养皿交互——见 Dev Notes 最后一条。
  - 面板步骤列表不可点击，7 步时需要滚动；真实资源阶段数更多时会更明显，等 M13 行为门禁确定后再决定是否加"滚动到当前步"。
