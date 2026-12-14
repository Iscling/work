---
name: science-lab-task-experiment
description: 面向小学科学（3–6年级）与初高中生物/科学教师的任务式互动实验 HTML 制作与教研验收工作流（学习机 WebView / Chromium 94 离线单文件）。
---

# 任务式互动实验制作工作流（v1.2 · 教研标准融合版）

> **单一事实来源（SSOT）**：
> - UI/交互规范：[specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 及其 `references/*.md`、`assets/tokens.css`、`assets/guide-hand.png`
> - 规范与设计稿工程裁决：[specs/spec-overrides.md](specs/spec-overrides.md)（C1–C12）
> - 教研审核验收与交互逻辑标准：[specs/pedagogy-and-qa-standard.md](specs/pedagogy-and-qa-standard.md)（学段适配 + 教研 10 条红线 + 自主探究闭环 + 标准实验报告单 + ≤10s/≤1s 响应标准）
> - 真实专业器材标准：[specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)（6 大类专业器材形制 + 学科科学细节核验 + AI 素材核验板）
> - 运行环境基线：学习机 Android WebView（**最低内核 Chromium 94**，与客户端确认一致），**纯离线单文件 HTML、零外链 CDN、零语音播报/视频依赖**。

---

## 铁律红线（任何阶段不得突破）

1. **禁止手改外壳与产物（UI 骨架由 `template/` 统一锁定）**：只修改 `resources/<id>/` 下的源码文件（`content.json`、`stage.css`、`stage.js`、`verify_<id>.mjs` 及 `assets/`），**严禁直接修改 `dist/` 成品，严禁在 `stage.css` 中覆盖顶栏「重做实验」、右下「下一步 >」、左侧头部进度与标题等 Figma 锁定 UI 骨架**（详见 [specs/spec-overrides.md](specs/spec-overrides.md) C1–C12）；公共骨架升级必须走 `template/` 并同步过 `npm test`。
2. **禁止臆测 `resetMode`**：`meta.resetMode` 必须是 `"experiment" | "step" | "none"` 之一。如果老师未明确说明，**必须在编写代码前先问清楚并写进一页蓝图确认**，严禁默认补全。
3. **严格分层门禁**：只有当**每一个任务都包含 ≥ 2 个子步骤**时才启用多步骤模式（`任务 N / 总任务数`）；只要有任意 1 个任务只有 0 或 1 个子步骤，整体自动回退为单层步骤模式，严禁混用。
4. **交互必要性双向把关（防伪互动 + 防无效机械拆碎）**：
   - 每个实验至少包含 1 个直接操作右侧安全区器材的交互步骤（`equipment-click` / `equipment-drag` / `equipment-draw`）；使用 `blocking-button` 时必须在 `interaction.reason` 写明教学/流程理由。
   - 严格遵循 [specs/pedagogy-and-qa-standard.md §3.2](specs/pedagogy-and-qa-standard.md) 的**学习目标裁剪原则**：禁止逐件点击器材确认等无教学价值的机械重复操作，不堆砌与本课核心目标无关的观察工具（如无关的放大镜/微光探照）。
5. **严守教研 10 条红线（防答案前置 + 科学严谨 + 教学性试错 + 响应 ≤ 10s/1s）**：
   - **严禁答案前置与系统代观察**：在学生完成自主预测、观察、计数或判断之前，步骤文案、信息块与画面标签严禁提前泄露结论答案；参考标注仅在学生完成自主判断后按需显示。
   - **科学严谨不绝对化、模拟不冒充实测**：有条件的自然规律必须写明适用前提与“通常/可能”等严谨限定；严禁将程序模拟数据称作“实测结果”；对照实验必须明示自变量与控制变量。
   - **区分阻断防呆与教学试错 + 显标时间尺度**：对计数超限等越界动作果断提示并阻断；对具有教学价值的误操作（如滴水过多溢出、未居中换高倍脱靶、同时改两变量）允许展示可观察后果并引导回退修正；跳过/加速等待须显标经过时长或观察时点，且**单次推演等待 ≤ 10s、人机交互响应 ≤ 1s**（由 `G8` 硬门强制拦截）。
   - **标准实验报告单**：完成总结弹窗优先采用 `summary.report`（`实验现象 / 实验结论 / 注意事项`，按需配 `实验目的 / 实验过程`），**严禁出现“自由探索”入口，严禁文案与数据表重复堆砌**。
6. **实验器材必须真实专业 + 舞台纯白通透 + AI 素材科学复核（由 `validate.mjs`、`G1` 与素材核验板共同把关）**：
   - 右侧 `.safe-stage` 必须保持 `background: transparent`（透出规范 `#FFFFFF` 纯白底），**严禁画全宽灰蓝桌面色带或桌沿线**（违者 `G1_STAGE_BENCH_BAND` 直接阻断）。
   - 所有物理器材与生物标本必须严格遵循 [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)（含棕色避光滴瓶、酒精灯 1/3–2/3 液位、取材部位、宏观-微观一致、同框比例、对调把手方向、显微倒立成像等学科细则），**严禁用简陋卡通 SVG 凑合主器材**，也**严禁滥用 `visualMode: "schematic-only"` 逃避写实素材检查**。
   - `content.json` 必须完整声明 `equipmentAssets`，Stage 1.5 必须通过 `tools/make-asset-review-sheet.py` 生成 **`reports/<id>/assets-review-sheet.png` 科学复核拼图板**（落实教研红线 10，未经科学性复核的 AI 素材不得上线）。
7. **Chromium 94 基线严防白屏（客户端确认最低内核）**：
   - JS 允许完整 **Chromium 94 原生语法（ES2022 经典脚本）与标准 API**（可使用 `async/await`、`{...obj}`、`?.`、`??`、类字段、`Object.values/entries/fromEntries`、`ResizeObserver`、`AbortController`、`PointerEvent` 等）；**严禁 Cr97+ 高版本 API 与超前语法**（禁止 `structuredClone`、`.findLast/.toSorted/.toReversed/.toSpliced`、`Object.groupBy`、`Promise.withResolvers`、`AbortSignal.timeout/any`、`.inert`、`.checkVisibility`、`showPopover`、Set 集合新方法、RegExp `/v`）。
   - CSS 允许 Grid / Flex `gap` / `clamp()` / `inset` / `aspect-ratio` / `backdrop-filter` / `:is/:where/:focus-visible`；**严禁 10 项 Cr99–123+ 高版本特性**（`:has()`、`dvh/svh/lvh`、`color-mix()`、`oklch/oklab/light-dark()`、`@container/cqw/cqh`、`@layer`、`subgrid`、原生 `&` 嵌套、`text-wrap: balance/pretty`、`@scope/:popover-open`）。
   - 离线与平板守卫仍强锁：禁止 `<script type="module">`（`file://` CORS）、禁止 HTML5 `draggable="true"`、禁止 `document.createElement("style")`、禁止 `@font-face` 随包嵌入字体、禁止文本输入 `<input type="text|number">`/`<textarea>`、禁止装饰性 emoji 与设计稿标注色 `#FF00CC`。
8. **诚实交付原则**：必须跑通 `node tools/verify-all.mjs <id>` 并取得末行 `RESULT=PASS`（或经人工核查消项的 `PASS_WITH_REVIEW`）且 `HARD=8/8`，用读图工具逐张核对 `reports/<id>/shots/*.png` 与 `reports/<id>/assets-review-sheet.png`，并交付自动生成的教研审核自查单 `reports/<id>/pedagogy-review.md`；同时明确告知老师“实机 `HYZhengYuan` 字体宽度、真机触控手感、学科科学性与 AI 素材复核”仍需教研终审。

---

## 四阶段标准作业流程

### Stage 0：需求冻结与 1 轮一页蓝图确认

接收老师输入的「实验名称 + 实验步骤（及可选注意事项/误操作点/核心结论）」后，执行以下拆解：

1. **检查 `resetMode`**：若老师未说明，主动给出三个选项请老师拍板：
   - `experiment`（顶栏“重做实验” + 二次确认弹窗，适合连贯多任务探究实验）
   - `step`（左下“重置本步”即点即重置，适合单步容错训练实验）
   - `none`（全程不提供任何重置入口，含完成总结弹窗也无“重新实验”按钮）
2. **判定层级模式**：逐条核对任务是否全部具备 ≥ 2 个清晰子步骤 → 决定 `single` 或 `multi-step`。
3. **输出一页《实验互动与教研蓝图》供老师 1 轮确认**（不超过 1 屏，包含 8 项）：
   - **基础信息与学段适配**：实验标题、`experiment-id`（kebab-case）、学科与学段（`primary-3-6` / `middle-7-9` / `high-10-12`）、参考教材版本/章节、教学目标、层级模式（单层/多步骤）、`resetMode`、统一拍摄视角（`front` / `top-down`）。
   - **核心探究问题与变量控制表**：一句话核心问题；自变量、因变量、控制变量清单（若为观察/辨方向类则写明初始场景条件）。
   - **专业器材与素材清单（必填）**：列出每个实体器材/生物材料的「专业名 / 学科形制细节（含试剂色、取材部位、液位、比例）/ 视角 / 抠图模式（`opaque` 或 `glass`）/ Canvas 动态物理层」。
   - **步骤与交互映射表（含防答案前置与目标裁剪核查）**：每步的「步骤名 / 子步骤 / 右侧器材 / 交互原语 / 时间尺度标示（若有）/ 左侧嵌入信息或表格（确认不剧透答案）」，并说明已删减的非核心机械操作。
   - **误操作防呆与教学试错表**：区分「阻断防呆（如计数上限、错序拦截 + Toast）」与「可观察的教学试错后果（如滴水过多溢出、未居中换高倍脱靶）」。
   - **关键状态开关与观察工具（克制原则）**：仅保留紧扣核心目标的右上角开关或观察工具（如透视/剖面/时间滑块/指南针），参考标注须在学生完成自主观察记录后解锁。
   - **标准实验报告单（2–4 张卡片）**：实验名称 + 核心结论 + `实验现象 / 实验结论（含适用条件，禁绝对化）/ 注意事项`（按需加 `实验目的`），确认不与数据表重复、无“自由探索”。
   - **推演时效承诺**：确认单次动画/静置等待 `≤ 10s`、操作响应 `≤ 1s`。

> 老师确认蓝图后立即进入 Stage 1；若老师在首条消息中已完整指定 `resetMode` 且明确要求“直接生成”，可直接进入 Stage 1。

---

### Stage 1：初始化与 `content.json` 契约校验

```bash
node tools/init-experiment.mjs <experiment-id> --title "<实验标题>" --reset-mode <experiment|step|none> [--subject primary-science|biology] [--grade primary-3-6|middle-7-9|high-10-12]
```

编辑 `resources/<experiment-id>/content.json`，关键字段结构：

```json
{
  "meta": {
    "id": "demo-exp",
    "title": "实验标题",
    "subtitle": "顶部总览简述（避免与当前卡片 description 逐字重复，且不提前剧透结论）",
    "subject": "biology",
    "gradeBand": "middle-7-9",
    "textbookRef": "人教版七年级上册 / 教科版五年级下册（按实际填写）",
    "learningGoal": "明确本实验要落实的核心知识与探究能力目标",
    "coreQuestion": "驱动本次探究的核心科学问题",
    "variables": {
      "independent": "光照条件（明亮与阴暗）",
      "dependent": "鼠妇在不同区域的分布数量",
      "controlled": ["土壤湿度相同", "温度适宜一致", "实验盒材质与大小相同"]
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
      "tableBlock": {
        "title": "实验数据记录",
        "columns": [
          { "key": "col1", "label": "组别" },
          { "key": "col2", "label": "现象", "align": "right" }
        ],
        "rows": [{ "col1": "实验组", "col2": "待观察" }]
      },
      "interaction": { "kind": "equipment-drag", "target": "beaker" }
    }
  ],
  "summary": {
    "title": "实验完成标题",
    "coreConclusion": "一句话核心实验结论（带必要条件限定，不绝对化）。",
    "report": {
      "phenomenon": "概括实验观察到的关键现象与趋势（不与统计表逐行重复）。",
      "conclusion": "基于实验观察证据得出的严谨结论。",
      "cautions": "关键操作规范、变量控制提醒、安全注意或爱护小动物说明。"
    }
  }
}
```

校验契约（零报错再进入 Stage 1.5 / Stage 2）：

```bash
node tools/validate.mjs <experiment-id>
```

---

### Stage 1.5：写实棚拍实验器材素材准备（强制执行，由 G1 硬门校验）

所有主实验器材与生物标本必须严格按 [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md) 产出棚拍写实透明 WebP 精灵图：

1. **并行生成纯白棚拍原图（使用下方标准提示词骨架）**：
   - **立式器材（`perspective: "front"`）**：`Photorealistic scientific studio product photograph of <专业英文器材名与形制细节，如 clear 250 mL borosilicate glass beaker with pouring spout and crisp white graduation marks>, viewed straight-on from an eye-level laboratory front angle, centered with generous clean margin on a pure solid #FFFFFF seamless white studio background, crisp textbook lab photography, NO text, NO watermark, NO dark cast shadow spreading onto background.`
   - **俯视器材/生物标本（`perspective: "top-down"`）**：`Photorealistic scientific studio product photograph of <专业器材/生物标本>, viewed strictly from a 90-degree direct top-down orthographic flat-lay angle, centered with generous clean margin on a pure solid #FFFFFF seamless white background, natural biology textbook specimen quality, NO text, NO labels, NO shadow clutter.`
2. **本地无损抠图与 WebP 压缩**：使用 `tools/prepare-asset.py`（依赖 Pillow + `cwebp`，零外网）去纯白背景并裁边压缩至 `resources/<experiment-id>/assets/*.webp`（单张建议 `5–50 KB`，总计控制在 `350–500 KB` 以内）：
   ```bash
   # 实心不透明器材（土壤袋、黑纸板、解剖刀、鼠妇标本、落叶堆、实验盒等）
   python3 tools/prepare-asset.py --in raw.jpg --out resources/<id>/assets/prop.webp --mode opaque --max-size 480
   # 透明玻璃器材（烧杯、培养皿、滴管、玻璃棒、玻璃板——保留光学折射高光与通透感）
   python3 tools/prepare-asset.py --in raw_glass.jpg --out resources/<id>/assets/glass.webp --mode glass --max-size 360
   # 满幅铺底材质（湿土层等）
   python3 tools/prepare-asset.py --in raw_tex.jpg --out resources/<id>/assets/soil.webp --mode rect --max-size 480
   ```
3. **自动生成「AI 素材科学复核拼图板」（落实教研红线 10，方案 2A）**：
   ```bash
   python3 tools/make-asset-review-sheet.py <experiment-id>
   ```
   自动输出 `reports/<experiment-id>/assets-review-sheet.png`（棋盘格透明底逐件展示实拍抠图、器材名、形制规格、视角、分辨率与 KB 体积）。用读图工具核验每件器材无科学错误、无 AI 畸变伪影、试剂色与取材部位准确（磨合期建议在此停步请教研抽检确认；熟练后可随 Stage 3 `pedagogy-review.md` 合并终审）。
4. **自动内嵌与分层合成**：`tools/build.mjs` 自动扫描 `resources/<id>/assets/` 顶层 `.webp`/`.png`（自动跳过 `raw/`），默认 base64 内嵌至 `#tx-assets-data`（`--external-assets` 时拷贝到 `dist/<id>/assets/`）。舞台通过 `api.asset('prop.webp')` 渲染实拍静态层（`<img>` 必加 `pointer-events: none; -webkit-user-drag: none`），液面、染色、火焰、爬行轨迹、滴水溢出等动态变化由 Canvas 2D / SVG 精准裁剪叠加在实拍器材内部。

---

### Stage 2：编写舞台样式与交互（`stage.css` + `stage.js`）

#### 6 类标准交互原语

| `interaction.kind` | 适用教学场景 | 实现要求 |
|---|---|---|
| `equipment-click` | 点开瓶盖、拔棉塞、点皿底标注、点切面标记 | 器材元素加 `data-tx-equip`，点击热区 ≥ 44×44 px |
| `equipment-drag` | 滴管滴液、玻璃棒搅拌、解剖刀切割、接种环灼烧、拖入培养箱 | 走 `api.registerDraggable` + `api.setActiveDropTarget`（边缘接触 + 6–10px 容差 + 吸附到位 + 点击兜底） |
| `equipment-draw` | 平板划线、路径描绘 | 使用 `<canvas>` 或 SVG 指针轨迹，设置 `touch-action: none` |
| `slider-control` | 时间推进、温度/光照调节 | 使用 `api.setBottomWidget(el)` 挂载至底部居中信息区，严禁挡住安全区器材 |
| `top-switch` | 前后对比、局部放大、培养皿倒置、透视暗侧 | 使用 `api.setTopToggles([...])` 渲染在舞台右上角二态胶囊开关 |
| `blocking-button` / `qa` | 装配完点“开始实验”、静置计时、课堂探究选答 | `blocking-button` **必须填写 `interaction.reason`**，使用 `api.setBottomActions([...])` 渲染在底部居中 |

#### Shell ↔ Stage 最小稳定 API 速查

在 `resources/<id>/stage.js` 末尾调用 `ExperimentShell.mount({ stage: stageHooks })`：

- **Stage 生命周期钩子（`stageHooks`）**：
  - `mount(stageEl, api, vp)`：挂载舞台 DOM/SVG，注册可拖拽器材（`api.registerDraggable`）。
  - `onViewportResize(vp)`：面板 320ms 连续展开/收起与窗口 resize 时每帧回调，重排器材坐标（**大屏不放大器材尺寸，仅居中/调整间距**）。
  - `onStepEnter({ taskId, substepId, taskIndex, substepIndex })`：切入新步骤时更新器材显隐、拖拽目标、顶栏开关、底栏控件与 5s 引导目标。
  - `onToggleChange(toggleId, checked)`：右上角二态开关切换回调。
  - `onActionClick(actionId)`：底部居中阻断按钮/选项按钮点击回调。
  - `onDropAccepted(dragId, targetId)` / `onDropRejected(dragId, targetId)`：拖拽释放并完成吸附/弹回后的结果回调。
  - `onResetStep(taskId, substepId)` / `onResetExperiment()`：彻底重置内部状态、清掉定时器和绘制痕迹，回复初始视觉帧。

- **锁定壳提供给 Stage 的 `api` 方法**：
  - `api.completeSubstep(substepId?)`：推进当前子步骤或单层步骤完成态（顺序锁控，不可跳步）。
  - `api.setFlowButton({ visible, mode: 'next'|'finish', disabled })`：控制右下主按钮显隐。
  - `api.setTopToggles([{ id, label, checked, onText, offText, disabled }])`：设置舞台右上开关。
  - `api.setBottomActions([{ id, label, kind: 'blocking'|'secondary', disabled }], { sequential })`：设置底部居中按钮。
  - `api.setBottomWidget(domNode)`：挂载底部居中轻量控件（如时间滑块条），与 Toast 自动避让。
  - `api.updateTaskContent(taskId, { description?, infoBlock?, tableBlock? })`：动态更新左侧当前任务卡数据块。
  - `api.toast({ message, priority: 'hint'|'feedback', tone: 'info'|'success'|'danger' })`：弹出单行轻提示（3 秒自动消失，错误反馈抢占提示）。
  - `api.reportDirty(true|false)`：上报是否已发生有效操作，控制“重做实验 / 重置本步”启用态。
  - `api.registerDraggable({ id, el, ariaLabel, getVisibleRect, getBounds })`：注册统一鼠触拖拽器材。
  - `api.setActiveDropTarget({ id, acceptDragIds, bleedPx, getVisibleRect, getSnapPose })`：声明当前唯一生效投放目标。
  - `api.setGuideTarget({ targetKey, type: 'click'|'drag', ready, getFromPoint, getToPoint? })`：声明 5 秒空闲一次性原图小手引导目标。
  - `api.syncObserverLabel(id, { text, kind: 'badge'|'note', placement: 'top'|'bottom', offsetPx, getObjectVisibleRect } | null)`：同步随动观察标签（自动避让上下栏）。
  - `api.asset(filename)`：获取 `resources/<id>/assets/<filename>` 经构建器内嵌或映射后的图片 URI（写实棚拍精灵图统一入口）。
  - `api.after(fn, ms)` / `api.cancelAfter(id)` / `api.now()`：统一虚拟时钟定时器（务必使用，便于自动化验收无 flaky）。

> 参考标杆实现：
> - **写实棚拍多步骤标杆**：[resources/woodlouse-light/](resources/woodlouse-light/)（纯白舞台 + 8 张棚拍透明 WebP + Canvas 真实鼠妇爬行合成 + 实时黄底四列统计表 + 放归自然）
> - **单层按步重置标杆**：[resources/bacteria-colony/](resources/bacteria-colony/)（单层 + `resetMode=step` + 信息块/表格块 + Canvas 三区划线）
> - **多步骤滑块开关标杆**：[resources/plant-water-transport/](resources/plant-water-transport/)（多步骤 + `resetMode=experiment` + 拖拽吸附 + 时间轴 + 切面标记）

---

### Stage 3：编写通关脚本、构建单文件与 8 道硬门全验收

1. 编写 `resources/<experiment-id>/verify_<experiment-id>.mjs`：使用 Playwright 在 `960×600` 下真实走完**每一步正向操作 + 至少 1 次典型误操作纠偏 Toast + 重置流程（若适用） + 完成态全卡片折叠与总结弹窗断言**，并断言零 `pageerror` / 零 `console.error`。
2. 执行确定性单文件构建与一键全验收：

```bash
node tools/build.mjs <experiment-id>
node tools/verify-all.mjs <experiment-id>
```

3. **读取报告、素材拼图板、教研自查单与多视口截图复核**：
   - 检查末行机器锚点 `HARD=8/8 UNVERIFIED=0 SKIPPED=0`（含 G8 单次推演等待 `≤ 10s` 与人机交互响应 `≤ 1s` 硬门）。
   - 逐张查看 `reports/<experiment-id>/shots/` 下的 4 张多视口截图（`960x600-initial`、`960x600-collapsed`、`1280x800-wide`、`760x600-narrow`）与 `reports/<experiment-id>/assets-review-sheet.png`，确认器材科学准确、构图美观、文字无截断重影、无遮挡。
   - 复核自动生成的 `reports/<experiment-id>/pedagogy-review.md`（汇总全部文案、变量控制、防答案前置自检、报告单与 P0/P1/P2 教研检查表），确认零 P0/P1 隐患。
4. **交付产物**：输出自包含离线单文件 `dist/<experiment-id>/index.html`（若实验含大体积图片则同时交付同级 `dist/<experiment-id>/assets/`）+ 教研审核交付包（`reports/<experiment-id>/pedagogy-review.md` 与 `assets-review-sheet.png`），并明确附上实机与教研终核清单。
