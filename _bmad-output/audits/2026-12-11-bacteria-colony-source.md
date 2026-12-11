# 存量资源体检：培养并观察细菌菌落（任务式·新版规范）

- 源文件：`/Users/iscling/workSpace/scienceResource/小科生物规范和样例/培养并观察细菌菌落_任务式_新版规范.html`
- 体积：135 KB / 2930 行，单文件自包含（1 个 `<style>` + 3 个内联 `<script>` + 4 段 base64 图片）
- 体检工具：`node tools/audit-resource.mjs <文件>`（复用 M11a/M11b/M11c 三条基线）
- 体检时间：2026-12-11

## 一、结论

**这份资源按现行基线无法在学习机上正确运行：58 处不合规（CSS 54 + JS 运行时 API 4）。**

不是"风格偏好"问题，而是三类真实故障：

| 类别 | 结果 | 在 Chromium 53 / WebView 55 上的表现 |
|---|---|---|
| JS 语法（M11a） | **合格**，3 段脚本全部 ES2016 可解析 | 无 |
| JS 运行时 API（M11b） | 4 处 `ResizeObserver`，**全部未做存在性判断** | 构造即抛 `ReferenceError`，打断该脚本块后续绑定 |
| CSS（M11c） | 54 处 | 布局塌单列 / 间距消失 / 面板宽度错乱，**静默失效，最难查** |

JS 语法干净说明作者本身守规范；问题集中在"用新版 CSS 布局"和"用 ResizeObserver 做自适应"。

## 二、JS 运行时 API（4 处，优先级最高）

| 行号 | 代码 | 影响 |
|---|---|---|
| 2733 | `const workbenchObserver = new ResizeObserver(() => {` | 抛错后 workbench 尺寸同步逻辑全部不执行 |
| 2878 | `new ResizeObserver(positionTapZone).observe(workbenchView);` | 抛错 → 点击热区定位失效 |
| 2879 | `new ResizeObserver(positionTapZone).observe(dishStage);` | 同上，培养皿热区错位 |
| 2924 | `new ResizeObserver(positionToast).observe(actionToolbox);` | toast 定位失效 |

2878–2924 同在一个脚本块，**第一处抛错就会让后面的初始化全部跳过**——学习机上表现为"界面能看，但点了没反应"，比整页白屏更难排查。

改造：统一换成 `window.addEventListener('resize', handler)` + 初始化时手动触发一次；本项目 `ctx.onLayout()` 已封装该模式，直接替换。

## 三、CSS 基线（54 处）

| 特性 | 次数 | 需要版本 | 典型行号 | 替代方案 |
|---|---|---|---|---|
| flex `gap` | 19 | 84+ | 90, 676, 693, 750, 838, 853, 901, 951, 1024, 1033, 1062, 1069, 1178, 1200, 1245, 1255, 1256, 1264, 1265 | 子元素 `margin`，`:last-child` 归零 |
| `inset` | 11 | 87+ | 156, 339, 378, 388, 420, 436, 517, 543, 627, 1129, 1265 | `top/right/bottom/left` |
| `clamp()` / `min()` | 10 | 79+ | 89, 1247, 1256, 1260, 1261, 1264, 1265, 1268, 1272 | 固定值 + 媒体查询（本项目已有"取大"宽度规则可直接套用） |
| `display:grid` | 8 | 57+ | 47, 88, 1251, 1255, 1256, 1264, 1265 | flex + margin |
| `backdrop-filter` | 3 | 76+ | 545, 1131, 1265 | 半透明纯色背景 |
| `:focus-visible` | 2 | 86+ | 1258, 1268 | `:focus` + 类名控制 |
| `prefers-reduced-motion` | 1 | 74+ | 1268 | JS `matchMedia` 判定后加类 |

### 主布局直接踩中要害（第 88–90 行）

```css
display: grid;
grid-template-columns: clamp(320px, 26%, 480px) 1fr;   /* 三段不合规叠在一行 */
gap: 16px;
```

主布局三连：grid 不存在 → 退化为块级堆叠（面板和舞台**上下排**而不是左右排）；即使有 grid，`clamp` 不生效 → 侧栏宽度取不到值；`gap` 不生效 → 无间距。第 1247 行的 `--side: clamp(320px, calc(26% - 4.16px), 480px)` 是同一处逻辑的响应式版本，也同样失效。

本项目 `template/styles/layout.css` 的 `.tx-main` 已经解决了同一个问题（`width:25% + min/max-width + 媒体查询`），迁移时直接复用，不要重新发明。

## 四、结构映射

| 源资源 | 目标内容包 | 说明 |
|---|---|---|
| `STAGES[7]`（id/name/title/desc） | `tasks[0].steps[7]` | 7 个阶段 = 7 个步骤，`name` 取 `name`，`hint` 取 `desc` |
| `SUBSTEPS[7]`（每阶段 2–4 个） | **留在模型内部** | 子步骤是舞台内部的操作序列，不进内容包；外壳只关心步骤边界 |
| `state`（currentStage/dishLabeled/…） | 模型私有状态 | 同上 |
| 报告弹窗 | `completion` | 标题/结论/按钮文案已抽取；长表格留在模型里按需渲染 |
| 任务层级 | `config.taskHierarchyMode = "single"` | 单任务资源，导航只报"步骤 n/7" |

已落地：`resources/bacteria-colony/content.json`（1 任务 × 7 步骤，结论 3 条）。`node tools/validate.mjs resources/bacteria-colony` → `PENDING_REVIEW`（教学规范未提供），`node tools/build.mjs resources/bacteria-colony` → 31.0 KB 单文件，M1 PASS、M2 四视口 PASS。

## 五、迁移顺序（建议）

1. **外壳对接**（已完成）：内容包 → 构建 → M1/M2。目的是先让 7 个步骤在正确的四区布局里跑通。
2. **模型移植**：`resources/bacteria-colony/model.js`。canvas 器械绘制（400×400 培养皿、酒精灯、接种环）、`state` 状态机、子步骤推进、QA 面板、报告弹窗。这是工作量主体，约 33 KB 源脚本需要重写为 `ExperimentModel` 契约（`mount/enterStep/reset/destroy` + `ctx`）。
3. **CSS 重写**：不复用源样式表，按 `template/styles/` 的 token 重画。源 CSS 54 处不合规，逐条改比重写更贵。
4. **ResizeObserver 替换**：4 处 → `ctx.onLayout()`。
5. **回归**：M1/M2/M11 + M13 行为断言（7 步骤全走通、canvas 不空白、无 pageerror）。

## 六、对工具链的反向验证

这份资源是"真实的、已上线的、看起来没问题的"资源，却在目标内核上有 58 处会坏——正好证明三条基线门禁不是过度设计：

- 如果只跑桌面 Chrome 验收，上述问题一个都发现不了（桌面全部支持）。
- M11b 的价值在 2878–2924：抛错被同一个脚本块吞掉，控制台可能只有一条错误，功能却整片失效。
- 体检工具把行号换算回整份 HTML，教研/外包拿到的是可直接跳转的清单，而不是"某处用了 grid"。
