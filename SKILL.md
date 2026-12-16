---
name: science-lab-task-experiment
description: 面向小学科学（3–6年级）与初高中生物/科学的学习机 WebView 互动实验 HTML 制作与教研验收工作流（Chromium 94 离线单文件）。当前 UI 规范与锁定壳已覆盖「任务式互动实验（task-experiment）」，其他实验类型待补充 UI 规范后按扩展架构接入。
---

# 学习机科学互动实验制作与验收工作流使用指南（v1.3）

> **核心定位与当前支持范围（先看这里）**
> 本工作流采用 **「跨类型通用底座 + 分类型 UI 规范与锁定壳」** 架构：
> - **跨类型通用底座（所有实验类型共用）**：学习机 Android WebView **最低内核 Chromium 94** 离线单文件基线（`G2`）、教研审核验收与 10 条红线（[specs/pedagogy-and-qa-standard.md](specs/pedagogy-and-qa-standard.md)）、真实专业实验器材制作与 AI 素材科学复核标准（[specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)）。
> - **当前已具备 UI 规范与锁定壳的实验类型**：仅 **`task-experiment`（任务式互动实验）**——按明确步骤/任务推进的探究实验，锁定壳位于 `template/`，UI 规范位于 [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md)。
> - **尚未提供 UI 规范的其他实验类型**：如自由探究/开放实验室、纯 3D/多角度自由观察展示、趣味故事闯关实验等。**收到此类需求时严禁硬套任务式外壳或擅自发明 UI，必须在 Stage 0 停步说明现状**，请用户确认：① 调整需求按任务式互动实验承接；或 ② 待产品/UI 补充对应类型设计规范并扩展新模板后再制作（见文末《后续扩展其他实验类型规范》）。

---

## 一、单一事实来源（SSOT）与强制按需加载路由表

执行任何制作或修改任务前，**必须按触发条件主动读取对应规范文件**，严禁凭记忆猜测或跳读：

| 层次 | 触发条件 | 必读文件 |
|---|---|---|
| **通用教研层** | **所有实验**（学段分级、10 条教研红线、防答案前置、教学试错、标准实验报告单、≤10s/≤1s 指标） | [specs/pedagogy-and-qa-standard.md](specs/pedagogy-and-qa-standard.md) |
| **通用素材层** | **所有含实体器材/生物材料的实验**（棚拍写实标准、试剂色/液位/取材部位/比例、红线 10 核验板） | [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md) |
| **任务式 UI 主控** | **`experimentType = task-experiment` 所有实验**（总控流程、必问边界、全局红线、交付验收清单） | [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) |
| **任务式 UI 裁决** | **`task-experiment` 所有实验**（规范与 Figma 骨架、Chromium 94、跨学段、卡片组合的工程裁决 C1–C14） | [specs/spec-overrides.md](specs/spec-overrides.md) |
| **任务式样式基准** | **`task-experiment` 所有实验**（色值、字号、圆角、阴影 Token） | [specs/task-experiment-design/assets/tokens.css](specs/task-experiment-design/assets/tokens.css) |
| **布局与安全区** | **`task-experiment` 所有实验**（唯一顶栏、960×600 基准、窄屏收起、安全区三段划分、对齐 ≤ 2px） | [specs/task-experiment-design/references/layout-and-safe-area.md](specs/task-experiment-design/references/layout-and-safe-area.md) |
| **左侧任务面板** | **`task-experiment` 所有实验**（步骤头部、三态卡片、允许组合、信息块与黄色数据表格） | [specs/task-experiment-design/references/task-panel-and-content.md](specs/task-experiment-design/references/task-panel-and-content.md) |
| **控件与 Toast** | **`task-experiment` 所有实验**（器材直操/开关/阻断按钮、按钮上下禁区、单行 3s 优先级 Toast） | [specs/task-experiment-design/references/controls-and-toast.md](specs/task-experiment-design/references/controls-and-toast.md) |
| **重置与总结** | **`task-experiment` 所有实验**（`experiment`/`step`/`none` 三态互斥、完成总结弹窗与焦点循环） | [specs/task-experiment-design/references/reset-and-summary.md](specs/task-experiment-design/references/reset-and-summary.md) |
| **多步骤模式** | **仅当**每一个任务都包含 `>= 2` 个内部子步骤时 | [specs/task-experiment-design/references/multi-step-mode.md](specs/task-experiment-design/references/multi-step-mode.md) |
| **拖拽与引导** | 包含点击/拖拽小手引导、拖拽边缘吸附或非器材观察标签时 | [specs/task-experiment-design/references/drag-and-guidance.md](specs/task-experiment-design/references/drag-and-guidance.md) |

---

## 二、不可突破的全局铁律红线

1. **禁止跨类型硬套外壳 / 禁止手改外壳与成品**：
   - 当前仅 `experimentType: "task-experiment"` 可走 `template/` 锁定壳；非任务式实验先停步确认。
   - 只修改 `resources/<id>/` 下的源码文件（`content.json`、`stage.css`、`stage.js`、`verify_<id>.mjs`、`assets/`）；**严禁直接手改 `dist/` 成品**，严禁在 `stage.css` 覆盖锁定 UI 骨架（C1–C14）；公共骨架升级必须改 `template/` 并同步过 `npm test`。
2. **必问边界不得臆测（前置与途中升级询问）**：
   - `meta.resetMode` 必须是 `"experiment" | "step" | "none"` 之一，**老师未明确指定时严禁自行默认**，必须在设计交互或写代码前询问。
   - 发现规则冲突、规范未覆盖场景存在多种实质影响布局/交互的方案、或**安全关键 Toast 确实无法单行完整表达**（`controls-and-toast.md §3`）时，必须停步向用户说明取舍并询问决策，不得擅自拍板。
3. **任务式布局与视觉克制红线（`task-experiment-design`）**：
   - 唯一尺寸基准 `960 × 600 1×`，大屏不放大组件由右侧操作区承接，窄屏 `760–899 px` 收起左面板；唯一顶栏，标题相对页面中轴居中。
   - 任务板块纯净性：不放行动按钮、实时提示卡或误操作文案；单卡严禁同时堆叠 `infoBlock` 与 `tableBlock`（C14，`TASK_CARD_OVERLOAD` 机械拦截）。
   - 严格多步骤门禁：仅当**所有任务均含 `>= 2` 个子步骤**时启用 `multi-step`（固定称谓 `任务 N / 总任务数`），任意 1 个任务不足 2 个子步骤则整体回退单层模式。
   - 同一界面最多使用 **2 种辅助色**；同一时刻只强化 **1 个主行动**；所有状态同时用文字、图形、颜色多模态表达；底部操作组上方禁常驻说明、下方禁字；关键操作热区 `>= 44 × 44 px`；拖拽须提供键盘/点击等价操作；`#FF00CC` 严禁入产物。
4. **交互必要性双向把关（防伪互动 + 防机械凑步）**：
   - 至少包含 1 个直接操作右侧安全区器材的交互步骤（`equipment-click` / `equipment-drag` / `equipment-draw`）；使用 `blocking-button` 必须在 `interaction.reason` 写明理由。
   - 严格按学习目标裁剪非核心操作（`pedagogy-and-qa-standard.md §3.2`）：禁止“逐件点击器材确认”等无教学价值的机械重复，不堆砌与本课核心目标无关的观察工具。
5. **严守教研 10 条红线（科学性 + 防答案前置 + 响应 ≤ 10s/1s）**：
   - **严禁答案前置与系统代观察**：学生完成自主预测、观察、计数或判断前，步骤说明、Toast、信息块与标签严禁剧透结论；参考标注仅在自主判断后按需显示。
   - **科学严谨不绝对化、模拟不冒充实测**：有条件规律必须带前提限定与“通常/可能”等严谨措辞；严禁把模拟数据说成“实测结果”；对照实验明示自变量、因变量与控制变量。
   - **阻断防呆 + 教学性试错 + 时间尺度**：越界动作（如计数超上限）提示并阻断；有教学意义的误操作（如滴水过多溢出、未居中换高倍脱靶、同时改两变量）呈现可观察后果并引导回退；加速/跳步必须显标时间尺度（如“静置 2 分钟 / 第 3 天”）；**单次推演等待 `<= 10s`、人机交互响应 `<= 1s`**（`G8` 硬门拦截）。
   - **标准实验报告单**：完成总结优先采用 `summary.report`（`实验现象 / 实验结论 / 注意事项`，按需配 `实验目的 / 实验过程`），**严禁出现“自由探索”**，严禁与统计表逐行重复。
6. **写实专业器材 + 纯白舞台 + AI 素材科学复核（红线 10）**：
   - 右侧 `.safe-stage` 保持 `background: transparent`（透出 `#FFFFFF` 纯白底），严禁画全宽灰蓝桌面色带（`G1_STAGE_BENCH_BAND` 阻断）。
   - 实体器材与生物材料必须遵循 [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)（棕色避光滴瓶、酒精灯 1/3–2/3 液位、取材部位、宏观-微观一致、同框比例与光影、对调把手朝向、显微倒立成像与零 AI 伪影），严禁用简陋卡通 SVG 凑合主器材。
   - Stage 1.5 必须运行 `tools/make-asset-review-sheet.py` 生成 **`reports/<id>/assets-review-sheet.png`** 供科学复核（落实教研红线 10）。
7. **Chromium 94 基线严防白屏（客户端确认最低 WebView 内核）**：
   - JS 允许完整 **Chromium 94 原生语法（ES2022 经典脚本）与标准 API**（可使用 `async/await`、`{...obj}`、`?.`、`??`、类字段、`Object.values/entries/fromEntries/hasOwn`、`ResizeObserver`、`AbortController`、`PointerEvent` 等）；**严禁 Cr97+ 高版本 API 与超前语法**（`structuredClone`、`.findLast/.toSorted/.toReversed/.toSpliced/.with`、`Object.groupBy`/`Map.groupBy`、`Promise.withResolvers`、`AbortSignal.timeout/any`、`.inert`、`.checkVisibility`、`showPopover`、Set 集合新方法、RegExp `/v`、顶层 `await`）。
   - CSS 允许 Grid / Flex `gap` / `clamp()` / `inset` / `aspect-ratio` / `backdrop-filter` / `:is/:where/:focus-visible`；**严禁 10 项 Cr99–123+ 高版本特性**（`:has()`、`dvh/svh/lvh`、`color-mix()`、`oklch/oklab/light-dark()`、`@container/cqw/cqh`、`@layer`、`subgrid`、原生 `&` 嵌套、`text-wrap: balance/pretty`、`@scope/:popover-open`）。
   - 离线与平板守卫强锁：禁止 `<script type="module">`（`file://` CORS）、禁止 HTML5 `draggable="true"`、禁止 `document.createElement("style")`、禁止 `@font-face` 随包嵌入字体、禁止文本输入 `<input type="text|number">`/`<textarea>`、禁止装饰性 emoji。
8. **制作完成强制自动复核与诚实交付原则（快编慢验 · 零未验外发）**：
   - 开发调试期可用 `npm run build -- <id>` 快速构建预览（~0.1s）；**凡完成新实验制作或修改现有实验后，AI 必须自动执行 `npm run review -- <id>`**（改动 `template/` 或 `tools/` 时自动执行 `npm run review:all`），**无需等待用户提醒**；
   - 必须跑通 `RESULT=PASS`（或审清线索的 `PASS_WITH_REVIEW`）、`HARD=9/9 UNVERIFIED=0 SKIPPED=0`、连续 UX 哨兵 0 违规（0px 抖动 / 0 重叠 / 0 裁切）且全流程 `ExperimentHost v1.0` 埋点 0 违规；并用读图工具核对 `reports/<id>/ux-review-sheet.png` 与 `reports/<id>/assets-review-sheet.png`，审阅 `reports/<id>/one-click-review.md` 与 `reports/<id>/pedagogy-review.md`；**未通过前必须自行修复重跑，严禁声称完成或输出交付 ZIP**；
   - 最终交付汇报必须按 **`已验证 / 未适用 / 未验证`** 三栏如实说明（禁止把未验证项说成已通过）。

---

## 三、完整四阶段标准作业流程（任务式互动实验）

### Stage 0：环境自检、类型判别、固定必问清单与一页蓝图确认

首次在新机器执行制作或任意工具返回退出码 `2`（`ENV_NOT_READY`）时，先运行 `npm run doctor`（零依赖可直跑），按输出向用户列出缺失环境及对应系统的可复制安装命令（征得确认后可执行安装），严禁在缺环境时硬跑报错。

接收老师输入的「实验名称 + 实验步骤（及可选注意事项/误操作点/核心结论）」后，按顺序完成以下 3 步：

1. **实验类型判别（首要关卡）**：
   - 判断是否适合按当前唯一提供 UI 规范的 **`task-experiment`（任务式互动实验）** 承接；若老师要的是自由探究实验室、纯 3D 观察展示、趣味故事实验等其他类型，**立即说明当前暂未提供该类型 UI 规范**，请用户决定是改按任务式承接还是先补 UI 规范。
2. **一轮必问清单（凡老师未在首条消息中说明的项，合并在同一轮简洁问清，严禁瞎猜默认）**：
   - **必问 1 · 重置策略（`resetMode`，强制原问）**：
     > “本实验需要哪一种重置方式：**重置实验**（`experiment`，顶栏按钮+二次确认）、**重置步骤**（`step`，左下回转图标即点即重置），还是**不提供重置**（`none`，全程无任何重置入口）？”
   - **必问 2 · 学段与教材口径**：属于**小学科学 3–6 年级**（优先教科/苏教/大象版）还是**初/高中生物**？对应核心教学目标是什么？
   - **必问 3 · 可选展示配置**：完成总结弹窗是否需要放**老师总结图（`teacherImage`）**？（左上角返回键默认显示 `showBackButton: true`，**不需要询问**；仅当用户主动要求隐藏时才设为 `false`）
   - **条件必问 4 · 规则冲突或取舍**：若需求与 UI/教研红线冲突、存在多种实质影响布局/交互的方案、或安全关键提示单行放不下，立即在本轮列出备选方案与取舍请用户拍板。
3. **按路由表读取相关 `specs/task-experiment-design/references/*.md`，输出一页《实验互动与教研蓝图》（≤ 1 屏，8 项）请老师 1 轮确认**：
   - **① 基础信息与学段适配**：实验类型（`task-experiment`）、标题、`experiment-id`（kebab-case）、学科与学段、教材章节、教学目标、层级模式（`single` / `multi-step`）、`resetMode`、统一拍摄视角（`front` / `top-down`）。
   - **② 核心探究问题与变量控制表**：核心问题；自变量、因变量、控制变量（或初始场景条件）。
   - **③ 专业器材与素材清单（必填）**：每个实体器材/生物材料的「专业名 / 学科形制细节（试剂色、液位、取材部位、比例）/ 视角 / 抠图模式（`opaque`/`glass`/`rect`）/ Canvas 动态物理层」。
   - **④ 步骤与交互映射表（含防答案前置与目标裁剪核查）**：每步的「步骤名 / 子步骤 / 右侧器材 / 交互原语 / 时间尺度标示 / 左侧单数据块（信息块或表格二选一，不剧透答案）」，并说明已裁剪的无关机械操作。
   - **⑤ 误操作防呆与教学试错表**：区分「阻断防呆（如计数上限、错序拦截 + 单行 Toast）」与「可观察的教学试错后果（如滴水过多溢出、未居中换高倍脱靶）」。
   - **⑥ 关键状态开关与观察工具（克制原则）**：仅保留紧扣核心目标的右上角开关或观察工具；参考标注须在学生完成自主观察记录后解锁。
   - **⑦ 标准实验报告单（2–4 卡）**：实验名称 + 核心结论 + `实验现象 / 实验结论（含条件限定，禁绝对化）/ 注意事项`（按需加 `实验目的`），确认不与数据表重复、无“自由探索”。
   - **⑧ 推演时效承诺**：确认单次动画/静置等待 `<= 10s`、操作响应 `<= 1s`。

> 老师确认蓝图后立即进入 Stage 1；若老师首条消息已完整给出 `resetMode`、学段及明确要求“直接生成”且无规则冲突，可直接进入 Stage 1。

---

### Stage 1：初始化与 `content.json` 契约校验

```bash
node tools/init-experiment.mjs <experiment-id> \
  --title "<实验标题>" \
  --reset-mode <experiment|step|none> \
  [--subject primary-science|biology] \
  [--grade primary-3-6|middle-7-9|high-10-12]
```

编辑 `resources/<experiment-id>/content.json`（关键契约如下）：

```json
{
  "meta": {
    "id": "demo-exp",
    "experimentType": "task-experiment",
    "title": "实验标题",
    "subtitle": "顶部总览简述（避免与当前卡片 description 逐字重复，且不提前剧透结论）",
    "subject": "biology",
    "gradeBand": "middle-7-9",
    "textbookRef": "人教版七年级上册 / 教科版五年级下册（按实际填写）",
    "learningGoal": "明确本实验要落实的核心知识与探究能力目标",
    "coreQuestion": "驱动本次探究的核心科学问题",
    "variables": {
      "independent": "光照条件（明亮与阴暗）",
      "dependent": "观察对象在不同区域的分布数量",
      "controlled": ["土壤湿度相同", "温度适宜一致", "容器材质与大小相同"]
    },
    "resetMode": "experiment",
    "visualMode": "photorealistic",
    "showBackButton": true
  },
  "equipmentAssets": [
    {
      "id": "beaker-250ml",
      "name": "250 mL 高硼硅玻璃烧杯",
      "spec": "透明玻璃直筒带 V 型倾倒嘴与清晰白色刻度线",
      "asset": "beaker-250ml.webp",
      "perspective": "front"
    }
  ],
  "tasks": [
    {
      "id": "step-1",
      "title": "步骤标题（建议4–7字，与头部进度同行不截断）",
      "description": "面向学生的清晰操作指引（不提前剧透结论）。",
      "substeps": [
        { "id": "sub-1", "title": "子步骤一", "shortDesc": "折叠态左上角短提示" },
        { "id": "sub-2", "title": "子步骤二", "shortDesc": "折叠态左上角短提示" }
      ],
      "infoBlock": {
        "title": "实时状态记录",
        "mode": "kv",
        "items": [{ "label": "项目", "value": "待操作", "tone": "blue" }]
      },
      "interaction": { "kind": "equipment-drag", "target": "beaker" }
    }
  ],
  "summary": {
    "title": "实验名称 · 实验报告",
    "coreConclusion": "在特定且适宜的条件下，填写一句话核心实验结论（严禁绝对化表述）。",
    "report": {
      "phenomenon": "概括实验观察到的关键现象与趋势（不与统计表逐行重复）。",
      "conclusion": "基于观察记录与证据归纳的严谨科学结论。",
      "cautions": "关键操作规范、变量控制提醒、安全注意或适用条件说明。"
    }
  }
}
```

> 注：同一任务卡片不可同时配置 `infoBlock` 与 `tableBlock`（C14 机械拦截 `TASK_CARD_OVERLOAD`）。

运行契约校验（零阻断报错并检查教研告警后再进入 Stage 1.5）：

```bash
node tools/validate.mjs <experiment-id>
```

---

### Stage 1.5：写实棚拍实验器材准备与 AI 素材科学复核（强制，红线 10）

1. **生成纯白棚拍原图**（遵循 [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)）：
   - **立式器材（`perspective: "front"`）**：`Photorealistic scientific studio product photograph of <专业英文器材名与学科细节，如 brown glass dropper bottle for iodine solution / clear 250 mL borosilicate beaker with spout and crisp white graduation marks>, viewed straight-on from an eye-level laboratory front angle, centered with generous clean margin on a pure solid #FFFFFF seamless white studio background, crisp textbook lab photography, NO text, NO watermark, NO dark cast shadow spreading onto background.`
   - **俯视器材/生物标本（`perspective: "top-down"`）**：`Photorealistic scientific studio product photograph of <专业器材/生物标本>, viewed strictly from a 90-degree direct top-down orthographic flat-lay angle, centered with generous clean margin on a pure solid #FFFFFF seamless white studio background, natural biology textbook specimen quality, NO text, NO labels, NO shadow clutter.`
2. **本地无损抠图与 WebP 压缩**（`tools/prepare-asset.py`，依赖 Pillow + `cwebp`，零外网；单张建议 `5–50 KB`，总计控制在 `350–500 KB` 内）：
   ```bash
   # 实心不透明器材/标本
   python3 tools/prepare-asset.py --in raw.jpg --out resources/<id>/assets/prop.webp --mode opaque --max-size 480
   # 透明玻璃器皿（保留边缘折射高光与通透感）
   python3 tools/prepare-asset.py --in raw_glass.jpg --out resources/<id>/assets/glass.webp --mode glass --max-size 360
   # 满幅铺底材质（湿土层等）
   python3 tools/prepare-asset.py --in raw_tex.jpg --out resources/<id>/assets/soil.webp --mode rect --max-size 480
   ```
3. **自动生成「AI 素材科学复核拼图板」（方案 2A，落实教研红线 10）**：
   ```bash
   python3 tools/make-asset-review-sheet.py <experiment-id>
   ```
   产出 `reports/<id>/assets-review-sheet.png`（棋盘格透明底 + 视角徽标 + 尺寸/KB + 形制规格 + 红线 10 核验条）。必须用读图工具逐件检查：无科学错误、试剂瓶避光色与液位正确、取材部位准确、同框比例与视角一致、无白边与 AI 畸变伪影（磨合期建议在此停步确认，熟练后可随 Stage 3 教研自查单合并终审）。
4. **自动内嵌与分层合成**：`tools/build.mjs` 自动内嵌 `resources/<id>/assets/*.webp|png` 到 `#tx-assets-data`（跳过 `raw/`）。舞台通过 `api.asset('prop.webp')` 渲染静态实拍层（`<img>` 必加 `pointer-events: none; -webkit-user-drag: none`），液面、染色、火焰、滴水溢出、爬行轨迹等动态物理效果由 Canvas 2D / SVG 精准叠加。

---

### Stage 2：编写舞台样式与交互（`stage.css` + `stage.js`）

#### 6 类标准交互原语

| `interaction.kind` | 适用教学场景 | 实现要求 |
|---|---|---|
| `equipment-click` | 点开瓶盖、拔棉塞、点皿底标注、点切面标记 | 器材元素加 `data-tx-equip`，点击热区 `>= 44×44 px`，不另设冗余确认按钮 |
| `equipment-drag` | 滴管滴液、玻璃棒搅拌、解剖刀切割、接种环灼烧、拖入培养箱 | 走 `api.registerDraggable` + `api.setActiveDropTarget`（边缘接触 + 6–10px 容差 + 吸附到位 + 点击/键盘等价兜底） |
| `equipment-draw` | 平板划线、骨骼脊柱描绘 | `<canvas>` 或 SVG 指针轨迹，设 `touch-action: none` |
| `slider-control` | 时间推进、温度/光照调节 | `api.setBottomWidget(el)` 挂到底部居中信息区，严禁侵入中间安全区，显标时间尺度 |
| `top-switch` | 前后对比、局部放大、培养皿倒置、透视暗侧 | `api.setTopToggles([...])` 挂到舞台右上角二态开关 |
| `blocking-button` / `qa` | 装配完点“开始计时”、静置推演、课堂猜想/判断选答 | `blocking-button` 必填 `interaction.reason`，用 `api.setBottomActions([...])` 挂到底部居中；严禁在按钮上方放常驻说明、严禁在按钮下方放任何文字 |

#### Shell ↔ Stage 最小稳定 API 速查

在 `resources/<id>/stage.js` 末尾调用 `ExperimentShell.mount({ stage: stageHooks })`：

- **Stage 生命周期钩子（`stageHooks`）**：
  - `mount(stageEl, api, vp)` / `onViewportResize(vp)`（320ms 展开收起与 resize 每帧回调，大屏不放大器材，仅连续居中）
  - `onStepEnter({ taskId, substepId, taskIndex, substepIndex })`
  - `onToggleChange(toggleId, checked)` / `onActionClick(actionId)`
  - `onDropAccepted(dragId, targetId)` / `onDropRejected(dragId, targetId)`
  - `onResetStep(taskId, substepId)` / `onResetExperiment()`（彻底清状态、清定时器、清画布，不弹成功 Toast）

- **锁定壳提供给 Stage 的 `api` 方法**：
  - 流程与面板：`api.completeSubstep(substepId?)`、`api.setFlowButton({ visible, mode: 'next'|'finish', disabled })`、`api.updateTaskContent(taskId, { description?, infoBlock?, tableBlock? })`、`api.reportDirty(true|false)`、`api.enterCompletedState(summaryOverride?)`
  - 控件与提示：`api.setTopToggles([...])`、`api.setBottomActions([...], { sequential })`、`api.setBottomWidget(domNode)`、`api.toast({ message, priority: 'hint'|'feedback', tone: 'info'|'success'|'danger' })`、`api.clearToast()`
  - 探究与记录：`api.trials.{record,list,count,clear,toTableBlock}`、`api.inquiry.{setPrediction,getPrediction,renderPredict,resolvePrediction,createCounterGuard,renderEvidenceChoice}`
  - 埋点与宿主桥（`tx-bridge.js`，遵循 [specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md](specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md) `window.ExperimentHost` v1.0）：壳层已自动监听 `experimentHostReady`（5s 超时，无宿主独立可玩）、调用 `getContext` 自行组装 15 个公共字段并按学科匹配教材、接入 14 个业务埋点（`FT64773401`–`FT64773414`）、`notifyReady`/`notifyError`、`onBeforeClose` 与左上角返回键 `requestClose()`；自定义非猜想题型/原理标注/步骤点击可通过 `api.trackQuizShown`、`api.trackQuizAnswer`、`api.trackPrincipleAnnotation`（或顶栏开关 `trackKind: 'principle'`）、`api.trackStepClick` 触发。
  - 音频与媒体职责（协议 §8 · `MEDIA-01..08`，见 [specs/jsbridge/媒体验收场景.json](specs/jsbridge/媒体验收场景.json)）：**v1 严禁在 `ExperimentHost` 上调用任何音频/前后台方法，也不得通过 `trackEvent`/`notifyError` 变相发音频命令**（G1/G9 自动拦截）；无音频需求的实验无需新增音频；若实验含音频，须走标准 H5 `<audio>` / WebAudio 并经 `api.registerMedia(elOrCtrl)` 与 `api.safePlayMedia(el, onErr)` 托管（自动保证 `visibilitychange` 隐藏暂停、返回不误播、`requestClose` 保留现场、`onBeforeClose` 同步停播归零、可选音频失败局部降级不报 `runtime_fatal`）。
  - 交互与素材：`api.registerDraggable(...)`、`api.setActiveDropTarget(...)`、`api.setGuideTarget(...)`、`api.syncObserverLabel(id, spec | null)`、`api.asset(filename)`、`api.loadAssetImage(filename, onReady, onError)`
  - 渲染与故障边界：`api.renderCanvas2d(canvasEl, drawFn, { optional? })`、`api.runBoundary(fn)`（所有必要 Canvas 绘制、异步素材回调与自定义 DOM 监听均须经此纳入统一 `init_failed` / `runtime_fatal` 边界；构建器自动拦截裸调 `canvas.getContext('2d')` 与 `new Image()`）
  - 时钟与状态：`api.isReducedMotion()`、`api.getViewport()`、`api.after(fn, ms)` / `api.cancelAfter(id)` / `api.raf(fn)` / `api.cancelRaf(id)` / `api.now()`（所有推演定时必须走 `api.after` 且单次 `<= 10000 ms`，帧动画走 `api.raf`）
  - **可选公共交互引擎（`meta.engines` 按需注入）**：在 `content.json` 的 `meta.engines` 中声明 `["variable-lab"]` 或 `["lens", "turntable-anatomy"]`，`build.mjs` 自动从 `template/engines/` 按需内联，避免各实验重复复制引擎代码。

#### Stage 2 编写中必查明细（对应 `task-experiment-design` 细节条款）
- 逐状态核查：初始态、操作中、完成态、禁用/启用、长文案、弹窗、窗口缩放（`960 / 1280 / 760`）、侧栏展开/收起，仅对**同时可见**的控件做避让，绝不为隐藏控件占位。
- **底部稳态槽位与安全区禁叠胶囊**：壳层 `.stage-bottom-bar` 已恒定预留 `120px` 稳态槽位（保证 Toast 与底部按钮/探究胶囊显隐期间实验台 **0px 垂直抖动**），并在新动作触发时自动清除过时引导 Toast；舞台内禁止在 `.safe-stage` 顶部硬写固定 `top` 状态胶囊与器材标签争抢空间（短暂过程提示一律走 `api.toast`），G4 门禁自动拦截垂直抖动与安全区内胶囊重叠。
- 底部操作组上方无常驻说明、下方 `>= 24px` 安全区禁字；同一界面辅助色 `<= 2` 种；同一时刻只强化 1 个主行动；观察对象标签走 `api.syncObserverLabel`（不随对象旋转缩放）。
- 旋转/对调器材（如明暗盒盖对调、物镜转换）确保把手、刻度与光学成像方向物理准确。

> 参考标杆实现：
> - **多步骤对照标杆（v1.3）**：[resources/woodlouse-light/](resources/woodlouse-light/)（纯白舞台 + 8 张棚拍透明 WebP + 多步骤 + Canvas 鼠妇爬行 + 实时统计表 + 标准 3 卡实验报告单 `summary.report` + 过程截图自动入自查单）
> - **单层变量对照标杆（v1.3）**：[resources/earthworm-light/](resources/earthworm-light/)（7 张棚拍透明 WebP + 单层 4 步 + 猜想/计时/逐区点标/明暗对调/防超 10 条计数 + 均值柱状图 + 放归自然 + 标准 3 卡实验报告单）
> - **透视观察与分类标杆（v1.3）**：[resources/animal-skeletons/](resources/animal-skeletons/)（10 张写实动物与骨骼 WebP + X 光透视镜 + 多角旋转 + 2× 放大镜 + 脊柱描画纠偏 + 点选骨节 + 6 种动物分类归箱 + 标准 4 卡实验报告单）

---

### Stage 3：通关脚本、单文件构建、9 门全验收与三栏式诚实交付

1. 编写 `resources/<experiment-id>/verify_<experiment-id>.mjs`（移除脚手架中的 `TX_VERIFY_STUB` 占位标记，否则 G8 拒绝假绿记 `INCOMPLETE`）：**统一使用 `tools/lib/verify-harness.mjs` 的 `createVerifySession(htmlPath)`**，在 `960×600` 下走完**每一步正向操作 + 至少 1 次典型误操作纠偏/试错 + 重置流程（若适用） + 完成态全卡片折叠与标准实验报告单断言**；在关键中间态/试错态/报告单弹窗处调用 `await session.snap('step*.png')`，在结果报告单打开态调用 `await session.auditReportClose()`（验证不误报 `FT64773414` / 不伪造 `FT64773413`），末尾调用 `await session.finish()`——自动注入**全流程连续 UX 规范哨兵（零抖动/零重叠/零裁切/热区≥44px/Toast单行避让/面板纯净）**与 **全流程 `ExperimentHost v1.0` 埋点审计**。
2. 制作完成后**强制自动执行一键复核**（开发调试中途可用 `npm run build -- <id>` 毫秒级快编，最终交稿前必须自动跑通 `review`）：
   ```bash
   npm run review -- <experiment-id>
   # 改动公共 template/ 或 tools/ 后必须自动全仓复核：
   npm run review:all
   ```
   （连续执行 `build.mjs` → `verify-all.mjs` → 自动拼装全流程 UX 复核拼图板 `reports/<id>/ux-review-sheet.png` → 生成一页复核总览报告 `reports/<id>/one-click-review.md`；未达 `HARD=9/9` 或连续哨兵检出违规时须自行修复后重跑，禁止未过交稿）
3. 人工读图与教研复核：
   - 核对 `reports/<id>/one-click-review.md` 与末行机器锚点：`HARD=9/9 UNVERIFIED=0 SKIPPED=0`（覆盖 G1–G9 硬门 + 连续 UX 哨兵 0 违规/0px 抖动 + 全流程 `ExperimentHost v1.0` 埋点 0 违规）。
   - **一屏读图复核**：直接打开 `reports/<id>/ux-review-sheet.png`（一屏看全 4 视口 + 全部中间态/试错态/报告单截图）与 `reports/<id>/assets-review-sheet.png`（红线 10 素材核验板）。
   - 阅读 `reports/<id>/pedagogy-review.md`，逐条排查 P0/P1/P2 教研隐患（防答案前置、条件限定、模拟不冒充实测、语病与去重）。
4. **最终交付必须按三栏如实汇报（对齐 `task-experiment-design §0.4`）**：
   - **已验证项**：列出构建产物路径（`dist/<id>/index.html` 与根目录平铺交付包 `dist/<id>/<id>.zip`）、9 门硬检结果（含 G1 验包、G8 连续 UX/Bridge 哨兵帧数与抖动 px、G9 JSBridge 协议门禁）、响应与推演耗时、已肉眼核对的 `ux-review-sheet.png` 与 `assets-review-sheet.png`、一页复核报告（`reports/<id>/one-click-review.md`）与教研自查单路径（`reports/<id>/pedagogy-review.md`）。
   - **未适用项**：如实注明哪些条款不适用（如单层模式不适用 `multi-step-mode.md`、`resetMode=none` 不适用重置弹窗等）。
   - **未验证项（需实机与教研终审）**：明确列出本地 Chromium 无法替代的项——学习机实机 `HYZhengYuan` 字体宽度、真机触控拖拽手感与边缘手势防误触、学科科学性与 AI 素材教研签核。

---

## 四、常用命令与目录产物速查表

| 命令 | 作用 | 核心产物 / 退出码 |
|---|---|---|
| `npm run doctor` | 一键体检 7 项运行环境（Node/acorn/Playwright/Chromium/Python3/Pillow/WebP）并输出缺失安装命令 | `0`=全就绪，`2`=缺环境（`ENV_NOT_READY`） |
| `npm run init -- <id> --title "..." --reset-mode <mode> [--subject ...] [--grade ...]` | 生成新实验源码脚手架 | `resources/<id>/{content.json,stage.css,stage.js,verify_<id>.mjs,assets/}` |
| `npm run validate -- <id>` | 校验 `content.json` 契约与教研语义告警 | `0`=通过，`1`=存在阻断项 |
| `python3 tools/prepare-asset.py --in ... --out ... --mode <opaque\|glass\|rect>` | 棚拍原图去白底裁边并转透明 WebP | `resources/<id>/assets/*.webp` |
| `npm run review-assets -- <id>` | 生成 AI 器材素材科学复核拼图板（红线 10） | `reports/<id>/assets-review-sheet.png` |
| `npm run build -- <id> [--inline]` | 确定性构建离线产物并同步打包根目录平铺 ZIP（默认外置 `assets/` 适配平台 ZIP 上传、无 Base64 膨胀；传 `--inline` 产出单文件 HTML） | `dist/<id>/index.html` + `dist/<id>/assets/` + `dist/<id>/<id>.zip` |
| `npm run verify -- <id> [--no-capture]` | 一键跑满 G1–G9（含 ZIP 验包、连续 UX/Bridge 哨兵、过程截图与 JSBridge 协议门禁）+ 4 视口截图 + 全流程 UX 拼图板 + 素材拼图板 + 教研自查单 | `reports/<id>/{acceptance-report.json,runtime-audit.json,ux-review-sheet.png,pedagogy-review.md,assets-review-sheet.png,shots/*.png}` |
| `npm run review -- <id>` / `npm run review:all` | **制作完成后一键复核**：串联构建 + 9 门验收 + 连续 UX/Bridge 哨兵 + 全流程 UX 拼图板 + 一页复核总览报告 | `reports/<id>/{one-click-review.md,ux-review-sheet.png,runtime-audit.json}` |
| `npm run verify:bridge -- <id>` | 单独执行 G9 `ExperimentHost v1.0` 协议与异步故障边界门禁 | `0`=通过，`1`=存在协议/边界违规 |
| `npm run build:all` / `npm run verify:all` | 一键批量构建或全仓 9 门回归所有 `resources/*` 实验（改动 `template/` 或 `tools/` 后必跑） | 全仓汇总表与零回归退出码 |
| `npm run pack:workflow` | 按白名单确定性打包对外发布的工作流压缩包（自动排除垃圾/缓存目录并输出 SHA-256） | `dist/science-lab-workflow-v<ver>-<YYYYMMDD>.zip` |
| `npm test` | 跑工作流自身单测（12 组）+ 负向门禁回归自测（22 项） | `0`=全通过（改动 `template/` 或 `tools/` 后必跑） |

### 典型阻断报错速查
- `RESET_MODE_REQUIRED` → 先向老师询问 `experiment / step / none`，写入 `meta.resetMode`。
- `UNSUPPORTED_EXPERIMENT_TYPE` → 当前仅支持 `task-experiment`，其他实验类型需先与产品/UI 确认方案。
- `MULTISTEP_PARTIAL` → 确保所有任务都含 `>= 2` 个 `substeps`，或全部移除回退单层。
- `TASK_CARD_OVERLOAD` → 单个任务不可同时配 `infoBlock` 和 `tableBlock`，二选一或拆分步骤。
- `EQUIPMENT_ASSETS_REQUIRED` / `G1_EQUIP_ASSET_MISSING` → 补齐 `equipmentAssets` 并将 `.webp/.png` 放进 `resources/<id>/assets/` 重构建。
- `G1_STAGE_BENCH_BAND` → 舞台设 `background: transparent`，不要画全宽灰蓝桌面色带。
- `G1_STAGE_RAW_CANVAS_CTX` / `G1_STAGE_RAW_IMAGE` / `G1_STAGE_RAW_RAF` → 舞台脚本严禁裸调 `canvas.getContext('2d')`、`new Image()`、`requestAnimationFrame()`，必须统一走 `api.renderCanvas2d` / `api.loadAssetImage` / `api.raf`。
- `G1_ZIP_*` → 禁止手改 `dist/` 或手工套壳打包，重跑 `npm run build -- <id>` 同步生成根目录平铺的 `dist/<id>/<id>.zip`。
- `G2_*` → 移除了 Cr97+ JS API 或 Cr99+ CSS 特性（如 `:has()`、`dvh`、`color-mix()`、`structuredClone`、`toSorted`）。
- `G8_VERIFY_STUB` → `verify_<id>.mjs` 仍是脚手架占位脚本，须补全全步骤与误操作断言并删除 `TX_VERIFY_STUB` 标记。
- `G8_DEDUCTION_WAIT_BUDGET` / `G8_INTERACTION_LATENCY` → 压缩单次推演延时至 `<= 10000 ms` 并显标时间尺度；优化交互主线程耗时至 `<= 1000 ms`。
- `G8_CONTINUOUS_UX_AUDIT` / `G8_CONTINUOUS_BRIDGE_AUDIT` → 连续哨兵在中间态检出垂直抖动（`UX_SAFE_JITTER`）、标签/胶囊重叠（`UX_PILL_OVERLAP`）、安全区裁切（`UX_SAFE_CLIP`）、热区不足 44px 或全流程埋点异常，查阅 `reports/<id>/runtime-audit.json` 与 `ux-review-sheet.png` 按 [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 修复。
- `G9_*` → 违反 `ExperimentHost v1.0` 协议或异步渲染故障边界（如慢上下文乱序、未报 `runtime_fatal`、普通图片失败误报致命错误等），核对 [specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md](specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md)。

---

## 五、后续扩展其他实验类型规范（架构演进预留）

当产品与 UI 后续补齐新实验类型（如 `free-lab` 自由探究、`observation-3d` 观察对比/3D 探索、`fun-experiment` 趣味互动等）的设计规范时，按以下方式无侵入扩展，**绝不污染现有 `task-experiment` 锁定壳**：

1. **直接复用的公共底座（零重写）**：
   - 教研验收与 10 条红线（`specs/pedagogy-and-qa-standard.md` + `tools/lib/pedagogy-review.mjs`）
   - 写实器材规范与素材工具链（`specs/equipment-realism-standard.md` + `prepare-asset.py` + `make-asset-review-sheet.py`）
   - 学习机 Chromium 94 门禁与离线构建机制（`G1` 离线基础、`G2` Cr94 基线、`G8` 性能/通关框架）
2. **按新类型独立新增的模块**：
   - UI 规范目录：`specs/<new-type>-design/SKILL.md` 及 `references/*.md`
   - 独立锁定壳模板：`template/<new-type>/`（现有 `template/` 保留给 `task-experiment` 或按 `meta.experimentType` 路由）
   - 类型专属校验与门禁：在 `VALID_EXPERIMENT_TYPES` 注册新类型，按 `meta.experimentType` 分发专属布局/交互门禁（替代任务式专属的 `G5`/`G7` 细则）。
