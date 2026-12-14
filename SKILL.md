---
name: science-lab-task-experiment
description: 面向小学科学（3–6 年级）与初高中生物（7–12 年级）全学段的互动实验多 Agent 制作与自动化验收工作流（学习机 WebView / Chromium 94+ 默认离线目录包，无 App 端侧通信）。
---

# 科学 / 生物互动实验制作与验收工作流（v2.0）

> **单一事实来源（SSOT）**：
> - 视觉与交互总规范：[specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 及其 `references/*.md`、`assets/tokens.css`、`assets/guide-hand.png`
> - 教研验收标准（全学段）：[specs/pedagogical-standards.md](specs/pedagogical-standards.md)（3 学段、3 大范式 × 25 细分图谱、十大教研红线 01–10、四段式实验报告单、智慧教育平台性能指标）
> - 规范与设计稿工程裁决：[specs/spec-overrides.md](specs/spec-overrides.md)
> - 真实专业器材标准：[specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)
> - 跨实验共享素材库：[shared-assets/manifest.json](shared-assets/manifest.json)（`@shared/` 一次签核、全库复用）
> - 运行环境基线：学习机 Android WebView（**Chromium 94+**），**默认离线目录包 `dist/<id>/index.html` + `dist/<id>/assets/`**（零 App 端侧通信、零外链 CDN、支持 WebP 序列帧与 WebGL2 / GLB；可选 `--inline-assets` 单文件模式）。

---

## 铁律红线（任何阶段不得突破）

1. **禁止手改外壳与构建产物**：只修改 `resources/<id>/` 下的源码文件（`content.json`、`stage.css`、`stage.js`、`verify_<id>.mjs` 及 `assets/`），**严禁直接修改 `dist/` 成品，严禁在 `stage.css` 中覆盖顶栏「重做实验」、右下「下一步 >」、左侧头部进度与标题等锁定 UI 骨架**；公共能力与引擎升级必须走 `template/` 并同步过 `npm test`。
2. **禁止臆测 `resetMode`**：`meta.resetMode` 必须是 `"experiment" | "step" | "none"` 之一。若老师未明确指定，**必须在编码前询问确认并写入一页蓝图**，严禁默认补全。
3. **严格分层门禁**：只有当**每一个任务都包含 ≥ 2 个子步骤**时才启用多步骤模式（`任务 N / 总任务数`）；否则统一使用单层步骤模式，严禁混用。
4. **器材直操优先，严防“全按钮伪互动”**：每个实验至少包含 1 个直接操作舞台器材/对象的交互步骤（`equipment-click` / `equipment-drag` / `equipment-draw` / `observe-mark` / `microscope-view` / `3d-inspect` / `classify-sort`）；使用 `blocking-button` 必须在 `interaction.reason` 写明教学理由。
5. **真实专业器材 + 舞台纯白通透 + 共享优先 + 先审后上**：
   - 右侧 `.safe-stage` 必须保持 `background: transparent`（透出规范 `#FFFFFF` 纯白底），**严禁画全宽灰蓝桌面色带**（`G1_STAGE_BENCH_BAND` 拦截）。
   - 主器材与生物标本必须优先查复用 `shared-assets/manifest.json`（`@shared/`），缺失再棚拍/生成写实 `.webp`/`.png` 或 `.glb`/`.gltf`，严禁用简陋卡通 SVG 充数，严禁滥用 `visualMode: "schematic-only"`。
   - **发布态强制审签（红线 10）**：未经科学性复核并标注 `reviewStatus: "approved"` 的素材，在 `--release` 模式下会被 `G9_ASSET_UNREVIEWED` 强制阻断。
6. **严守十大教研红线（详见 [specs/pedagogical-standards.md](specs/pedagogical-standards.md)）**：
   - 严禁概念/结论/单位错误（如 `mL` 误写 `ml`）、严禁器材形制或操作方法错误（如碘液用透明瓶、直接掰物镜换倍）、严禁为动画效果篡改科学规律、严禁将条件性规律绝对化、严禁把虚拟仿真伪称“实测数据”、严禁忽略控制变量、**严禁答案前置剧透（配置 `meta.spoilerKeywords` 供 G9 首屏扫描）**、严禁系统自动演示替代学生观察、严禁误导危险操作、严禁未复核 AI 素材上线。
7. **Chromium 94+ 离线安全基线（G2 硬门直扫成品）**：
   - **允许使用**：现代 ES 语法、`Object.values/entries`、`ResizeObserver`、CSS `display: grid`、`gap`、`clamp()/min()/max()`、`inset`、`aspect-ratio`、`backdrop-filter`、`position: sticky`、`:is/:where/:focus-visible`、WebGL2、Web Audio API。
   - **严禁使用（Chromium 95+ 缺失特性）**：JS `Object.groupBy`、`Map.groupBy`、`Promise.withResolvers`、`structuredClone`、`Navigation`、`ViewTransition`、`toSorted/toReversed/toSpliced`、`findLast/findLastIndex`、`showPopover/hidePopover/togglePopover`；CSS `:has()`、`dvh/svh/lvh/dvw/svw/lvw`、`color-mix()`、`@container`/`container-type`、`@layer`、`text-wrap: balance/pretty`、原生 CSS 嵌套 `&`。
   - **平板禁令不变**：禁止 HTML5 `draggable="true"`、禁止动态 `document.createElement("style")`、禁止 `@font-face` 随包字体、禁止软键盘文本输入 `<input type="text|number">`/`<textarea>`、禁止装饰性 emoji 与 `#FF00CC`。
8. **诚实交付原则**：必须跑通 `node tools/verify-all.mjs <id>` 取得 `RESULT=PASS HARD=10/10`（正式上线需加 `--release`），并完成 Agent 4 红队盲审与 `reports/<id>/review-pack.html` 核验后才可宣告通过；同时明确告知人工实机终核盲区（真机 `HYZhengYuan` 字体实测宽度、平板触控手感、学科终审）。

---

## 4 角色多 Agent 协作 SOP（批量高质生产标准流水线）

```text
[批量排期] sync-catalog.mjs → catalog/experiments.json（按学段/实验族分批派单）
    │
    ▼
[Stage 0–1] Agent 1 · 教研规格师
    │  输出《实验互动蓝图》+ content.json（学段/范式/实验族/教材映射/剧透词/四段式报告单）
    │  通过 npm run validate -- <id>
    ├───────────────────────────────┐
    ▼ (并行)                        ▼ (并行)
[Stage 1.5] Agent 2 · 科学器材美术师   [Stage 2–3] Agent 3 · 舞台交互工程师
  1. 查 shared-assets/manifest.json     1. 按 meta.engine 注入实验族引擎
     优先复用 @shared/ 已签核素材         2. 编写 stage.css / stage.js（用 api.trials/inquiry）
  2. 仅生成缺失棚拍/环拍/显微图           3. 编写 verify_<id>.mjs（含 captureStep 留帧）
  3. prepare-asset.py 抠图/合图          4. npm run build -- <id>（默认离线目录包）
  4. npm run asset-board -- <id>        5. npm run verify -- <id>（过 10/10 硬门）
     → 输出 asset-review.html 预审签核
    └───────────────┬───────────────┘
                    ▼
[Stage 4] Agent 4 · 独立教研红队盲审（不看开发日志）
    │  读取 reports/<id>/review-pack.html（多视口 + 全流程步骤/纠偏/报告单实拍帧 + 全量文案）
    │  逐条对照十大教研红线（01–10）与 P0/P1/P2 分级盲审
    │  有 P0/P1 → 退回对应角色增量返工（最多 2 轮）
    ▼
[发布签核] 标注 reviewStatus: "approved" → npm run verify -- <id> --release → 交付 dist/<id>/ 离线目录包
```

### Stage 0–1：Agent 1 教研规格师（需求冻结与 `content.json` 契约）

1. **一页《实验互动蓝图》冻结 7 项核心信息**（如老师未给 `resetMode` 必先询问）：
   - **基础元信息**：实验标题、`experiment-id`、`gradeBand`（`primary-3-6` / `middle-7-9` / `high-10-12`）、`paradigm`（`task-standard` / `task-semi-open` / `immersive`）、`archetype`、`engine`、`resetMode`、统一拍摄视角。
   - **教学目标与教材映射**：`learningGoal` + 1-to-N `textbookRefs`（版本/年级/册次/单元/章节/学习机 ID）。
   - **防剧透禁区**：`spoilerKeywords`（探究结论关键词，禁止出现在初始首屏标题/描述/标签中）。
   - **器材与共享复用清单**：列出每个实体器材（标注复用 `@shared/...` 或新生成、真实 `physicalMm`、抠图模式 `opaque`/`glass`/`rect`/`turntable`/`micro-fov`）。
   - **步骤与交互映射**：每步动作、交互原语、是否需要猜想预测（`api.inquiry.renderPredict`）、多轮对比表（`api.trials`）与基于实录证据判别（`api.inquiry.renderEvidenceChoice`）。
   - **典型误操作与安全纠偏**：哪些错误/危险操作要拦截、给出什么单行 Toast 引导。
   - **四段式实验报告单（`summary.mode: "report"`）**：实验名称、实验目的/现象、实验过程与数据记录表、实验结论、注意事项。

2. **初始化脚手架并校验契约**：

```bash
node tools/init-experiment.mjs <experiment-id> \
  --title "<实验标题>" \
  --reset-mode <experiment|step|none> \
  --grade <primary-3-6|middle-7-9|high-10-12> \
  --paradigm <task-standard|task-semi-open|immersive> \
  --archetype <microscope|variable-lab|turntable-anatomy|webgl-3d|circuit-bench|reagent-bench|classify-sort|custom> \
  [--engine <name[,name2]>]

node tools/validate.mjs <experiment-id>
```

#### v2.0 `content.json` 核心字段示例

```json
{
  "meta": {
    "id": "demo-exp",
    "title": "实验标题",
    "subtitle": "顶部总览简述（不剧透结论，不与步骤 description 逐字重复）",
    "gradeBand": "middle-7-9",
    "paradigm": "task-semi-open",
    "archetype": "variable-lab",
    "engine": ["variable-lab"],
    "resetMode": "experiment",
    "visualMode": "photorealistic",
    "showBackButton": true,
    "learningGoal": "通过单一变量对照实验探究某因素对实验对象的影响。",
    "textbookRefs": [
      { "version": "人教版", "grade": "七年级", "term": "上册", "unit": "第一单元", "chapter": "第2节", "studyMachineId": "BIO-7A-002" }
    ],
    "spoilerKeywords": ["避光", "阴暗潮湿"]
  },
  "equipmentAssets": [
    {
      "id": "beaker-250ml",
      "name": "250 mL 高硼硅玻璃烧杯",
      "spec": "透明硼硅玻璃直筒带 V 型倾倒嘴与清晰白色刻度线",
      "asset": "@shared/equipment/beaker-250ml-front.webp",
      "perspective": "front",
      "physicalMm": 95,
      "reviewStatus": "approved"
    }
  ],
  "tasks": [
    {
      "id": "step-1",
      "title": "步骤标题",
      "description": "面向学生的操作指引。",
      "interaction": { "kind": "equipment-drag", "target": "beaker-250ml" }
    }
  ],
  "summary": {
    "mode": "report",
    "title": "实验报告单",
    "experimentName": "实验标题",
    "purpose": "探究某自变量对因变量的影响。",
    "phenomenon": "对照组与实验组呈现显著差异现象。",
    "process": [
      "准备器材并控制无关变量一致。",
      "完成多轮对比观察并记录实验数据。"
    ],
    "includeTrialTable": true,
    "conclusion": "在一定条件下，自变量会显著影响实验结果。",
    "notes": [
      "严格控制单一变量，多次观测取均值以减小偶然误差。"
    ]
  }
}
```

---

### Stage 1.5：Agent 2 科学器材美术师（共享库复用 + 棚拍抠图 + 科学性预审看板）

1. **优先检索 `shared-assets/manifest.json`**：凡通用器材/标准标本/通用显微视野已存在且 `reviewStatus: "approved"`，直接在 `content.json` 中使用 `"@shared/<category>/<file>"` 引用，零重复生成。
2. **仅对缺失资产生成纯白棚拍原图并本地处理**（`tools/prepare-asset.py`，离线零网络）：

```bash
# 1) 实心不透明器材（土壤袋、纸板、标本、解剖工具等）
python3 tools/prepare-asset.py --in raw.png --out resources/<id>/assets/prop.webp --mode opaque --max-size 480

# 2) 透明玻璃器材（烧杯、培养皿、滴管、玻璃板——保留光学通透与折射高光）
python3 tools/prepare-asset.py --in raw_glass.png --out resources/<id>/assets/glass.webp --mode glass --max-size 360

# 3) 满幅纹理底图（湿土层、滤纸等）
python3 tools/prepare-asset.py --in raw_tex.png --out resources/<id>/assets/soil.webp --mode rect --max-size 480

# 4) 多角度环拍横向序列帧（输出 WebP 条带 + 同名 .meta.json）
python3 tools/prepare-asset.py --in raw_frames_dir/ --out resources/<id>/assets/specimen-spin.webp --mode turntable --frame-size 360

# 5) 显微镜圆形羽化视野（居中裁方 + 2px 抗锯齿圆形透明遮罩，默认 512px）
python3 tools/prepare-asset.py --in raw_micro.jpg --out resources/<id>/assets/fov-40x.webp --mode micro-fov --max-size 512
```

3. **生成《素材科学性预审看板》并前置签核**（在编写舞台代码前拦截 AI 幻觉与白边抠图缺陷）：

```bash
npm run asset-board -- <experiment-id>
# 产出 reports/<experiment-id>/asset-review.html（纯白底 vs 透明棋盘格双视图 + 尺寸体积 + 视角一致性 + 签核勾选）
```

---

### Stage 2–3：Agent 3 舞台交互工程师（引擎注入 + 交互开发 + 离线构建 + 10 硬门验收）

#### 标准交互原语（`interaction.kind`）

| 类别 | `interaction.kind` | 适用教学场景 |
|---|---|---|
| **基础直操** | `equipment-click` / `equipment-drag` / `equipment-draw` | 点击器材、拖拽吸附/倾倒、平板划线（须声明 `target`） |
| **学科直操（v2.0）** | `observe-mark` / `microscope-view` / `3d-inspect` / `classify-sort` | 切面/结构标注、显微调焦移片换倍、3D/序列帧环视剖切、拖拽分类归档 |
| **探究与调控** | `predict` / `variable-config` / `evidence-judge` / `slider-control` / `top-switch` | 探究前猜想、自主控变量、基于实录选结论、时间/参数滑块、右上二态开关 |
| **阻断 / 问答** | `blocking-button` / `qa` | 装配后启动实验计时、课堂问答（`blocking-button` **必填 `reason`**） |

#### 按需实验族引擎注入（`meta.engine`）

在 `content.json` 中设置 `meta.engine`（字符串或字符串数组，如 `"microscope"` 或 `["turntable-anatomy", "lens"]`），`tools/build.mjs` 自动按序查找 `template/engines/engine-<id>.js` 或 `template/runtime/tx-<id>.js` 并内联为 `<script id="tx-engine-<id>">`，不存在则构建直接报错。

#### Shell ↔ Stage 核心 API 速查（含 v2.0 探究与报告单能力）

- **Stage 生命周期钩子**：`mount(stageEl, api, vp)`、`onViewportResize(vp)`、`onStepEnter(ctx)`、`onToggleChange(toggleId, checked)`、`onActionClick(actionId)`、`onDropAccepted(dragId, targetId)`、`onDropRejected(dragId, targetId)`、`onResetStep(taskId, substepId)`、`onResetExperiment()`。
- **Shell 提供给 Stage 的 `api`**：
  - 流程与视图：`api.completeSubstep(substepId?)`、`api.setFlowButton({ visible, mode, disabled })`、`api.setTopToggles([...])`、`api.setBottomActions([...], opts)`、`api.setBottomWidget(domNode)`、`api.updateTaskContent(taskId, patch)`、`api.toast({ message, priority, tone })`、`api.reportDirty(bool)`、`api.openSummary(override?)`。
  - 拖拽、引导与标签：`api.registerDraggable(cfg)`、`api.setActiveDropTarget(cfg)`、`api.setGuideTarget(cfg)`、`api.syncObserverLabel(id, cfg)`、`api.asset(name)`（同时支持本地文件名与 `@shared/...` 键）、`api.after(fn, ms)` / `api.cancelAfter(id)` / `api.now()`。
  - **多轮实验记录 `api.trials`**（自动对接四段式报告单 `includeTrialTable: true`）：
    - `api.trials.record(entry)`：新增一轮实验记录（自动附加 `round` 序号）
    - `api.trials.list()` / `api.trials.count()` / `api.trials.clear()`
    - `api.trials.toTableBlock(opts?)`：一键转换为左侧 `tableBlock` 或报告单汇总表结构
  - **科学探究闭环 `api.inquiry`**：
    - `api.inquiry.setPrediction(pred)` / `api.inquiry.getPrediction()`：记录/读取学生探究前猜想（报告单设 `showPredictionCompare: true` 时自动呈现猜想对照）
    - `api.inquiry.renderPredict({ prompt, options, onSelect })`：在底栏渲染猜想选择控件
    - `api.inquiry.createCounterGuard({ min, max, initial, limitMessage, onChange, onLimit })`：防超限数量控制（如最多放 10 只鼠妇/滴加滴数上限）
    - `api.inquiry.renderEvidenceChoice({ prompt, options, onChoose })`：基于 `api.trials.list()` 与猜想实录进行证据辨析判定

#### 离线目录包构建与 10 道硬门一键验收

1. 编写 `resources/<id>/verify_<id>.mjs`：使用 Playwright 完整走通每一步正向操作、至少 1 次典型误操作纠偏 Toast、重置流程及实验报告单/总结弹窗断言；并在关键节点调用 `captureStep(page, expId, stepName)`（以及 `error-*` / `summary-*`）留存实拍帧，自动汇入 `review-pack.html`。
2. 构建离线目录包并运行全套 10 硬门验收：

```bash
# 默认产出离线目录包 dist/<id>/index.html + dist/<id>/assets/（支持 @shared/ 与 GLB）
npm run build -- <experiment-id>
# 如需特殊单文件交付，可显式加 --inline-assets（或 --single-file）

# 开发态全验收（10 硬门 + R1 多视口截图 + review-pack.html）
npm run verify -- <experiment-id>

# 正式发布态验收（G9 强制校验全部素材 reviewStatus === "approved"）
npm run verify -- <experiment-id> --release
```

---

### Stage 4：Agent 4 独立教研红队盲审（最多 2 轮增量返工）

1. 确认验收末行锚点为 `RESULT=PASS HARD=10/10 UNVERIFIED=0 REVIEW=0 SKIPPED=0`（开发态允许 `PASS_WITH_REVIEW` 仅含待签核素材提示）。
2. Agent 4 **不读取开发过程对话**，直接打开 `reports/<experiment-id>/review-pack.html` 并逐张审查 `reports/<experiment-id>/shots/*.png`（4 视口 + 全部 `step-*`/`error-*`/`summary-*` 实拍帧）与完整文案：
   - 对照 **十大教研红线（01–10）** 逐项打分（P0 严重 / P1 重要 / P2 一般）。
   - 若存在 P0/P1 缺陷，生成精准问题单退回 Agent 1 / 2 / 3 增量修复并复跑 `build` + `verify`（**最多 2 轮**，超出则上报人工教研裁决）。
3. 盲审通过后，由教研确认将素材标记为 `reviewStatus: "approved"`（本地写入 `content.json`，通用优质器材同步沉淀入 `shared-assets/` 与 `shared-assets/manifest.json`），运行 `npm run verify -- <id> --release` 取得 `RESULT=PASS HARD=10/10`，交付 `dist/<id>/` 完整离线目录包。

---

## 批量目录同步（课程表 → `catalog/experiments.json`）

```bash
npm run sync-catalog -- --input path/to/science_primary.csv --input path/to/biology_sheet.json --out catalog/experiments.json
```

自动支持 CSV 与 i讯飞/飞书电子表格 JSON（`valueRange.values`），按归一化实验名去重、聚合 1-to-N `textbookRefs`，按确定性规则分类 `gradeBand` / `priority` / `suggestedParadigm` / `suggestedArchetype`，便于按实验族批量派发多 Agent 生产。

> 参考标杆实现：
> - 写实棚拍多步骤标杆：[resources/woodlouse-light/](resources/woodlouse-light/)
> - 单层按步重置标杆：[resources/bacteria-colony/](resources/bacteria-colony/)
> - 多步骤滑块开关标杆：[resources/plant-water-transport/](resources/plant-water-transport/)
