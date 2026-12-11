# 工具

| 文件 | 作用 | 依赖 |
|---|---|---|
| `verify.mjs` | 静态门禁（M1–M20 / S2），输出 `verify-report.json` | 零依赖 |
| `运行时门禁.mjs` | 运行时门禁（G01–G04、G06、G08–G16、G18、G19）：六视口 × 七状态截图、几何/行为断言、器材指针操作 | playwright、ffmpeg（仅 poster 用） |
| `素材核对.mjs` | 素材基线比对（增/删/改）+ `video` poster 首帧一致性 | ffmpeg（`--poster`） |
| `一键验收.mjs` | 串起上面三步，按 G 族 21 个门禁汇总结论 | 同上 |
| `母版比对.mjs` | 资源 CSS 与 `壳/shell.css` 共有选择器的声明比对 | 零依赖 |

脚本只读资源，不修改资源；报告与截图默认写到同级 `<资源名>_验收/`，可用 `--out` / `--shots` 覆盖。

## 一键验收

```bash
node 工具/一键验收.mjs <资源目录>
node 工具/一键验收.mjs <资源目录> --entry shell.html --shots /tmp/shots --out /tmp/reports
node 工具/一键验收.mjs <资源目录> --manual 人审记录.json
```

- 默认入口 `index.html`；`壳/` 这类开发形态用 `--entry shell.html`。
- 默认学段参数 `profiles/junior.json`，用 `--profile` 覆盖。
- 默认输出到同级 `<资源名>_验收/`：`reports/`（三份 JSON）与 `shots/`（42 张）；上机包内不写任何验收文件。
- 结论：`PASS` / `PENDING_REVIEW`（自动门禁通过、人审未做）/ `INCOMPLETE`（交付物不全或门禁未跑完，如 1.0.0 资源无器材绑定）/ `FAIL` / `ENV_NOT_READY`。
- 退出码：`0` 自动门禁通过（`PASS` 或 `PENDING_REVIEW`）；`1` 有 `FAIL`；`2` `INCOMPLETE` / 环境不就绪 / 用法错。

人审记录格式（只认 G00 / G05 / G07 / G17 / G20，缺项按 `PENDING_REVIEW` 记）：

```json
{ "signedBy": "验收人", "date": "2026-12-09",
  "gates": {
    "G00": { "status": "PASS", "evidence": "..." },
    "G20": { "status": "PASS", "evidence": "7/7 步已逐条比对",
             "steps": [ { "taskId": "t1", "stepId": "s1", "verdict": "PASS", "note": "" } ] }
  } }
```

G20 的 `steps` 必须覆盖 `lesson.json` 的全部步骤（键 `taskId:stepId`）；只签一次、漏步骤都按 `PENDING_REVIEW` 记，证据里列出缺哪几步。

## 静态门禁

```bash
node 工具/verify.mjs <资源目录>                 # 报告写到同级 <资源名>_验收/reports/verify-report.json
node 工具/verify.mjs <资源目录> --entry shell.html --out ./report.json
```

退出码：`0` 静态全过；`1` 有 HARD 门禁 FAIL；`2` 参数或目录错误。

### 覆盖范围

M1–M13 由 `模板/04` 定义；M14–M16 移植自探究学 `运行时套件/触屏与语法基线门.mjs` 的静态判据（收窄正则后接入）；M17–M19 移植自 `高位emoji扫查.mjs`、`单任务圆点审查.mjs`、`规范偏离审计.mjs` 的静态判据；M20 为交互契约绑定门（`规范/09`）。M19 的圆角档位按 `profiles/junior.json` 的取值区间内置（0 / 12 / 24 / 14–18），其余阈值仍在脚本内。

### 已实现（04 §7 的 M1–M20）

| 门禁 | 检查内容 | 级别 | 备注 |
|---|---|---|---|
| M1 | 整包 ≤50MB、入口 ≤600KB、`assets/` 图片 ≤3MB | HARD | 单图 200KB、满铺背景 400KB 需人工核对 |
| M2 | `assets/` 无 PNG/JPEG/GIF | HARD | 不认豁免注释 |
| M3 | 入口 HTML 无 ≥100KB 的 `;base64,` | HARD | 只查 HTML，不查外链 CSS |
| M4 | 无 `http(s)` 外链、无网络字体 | HARD | 正则粗筛 |
| M5 | 音效 ≤5 个、≤500KB、`sfx_` 前缀、单个 ≤100KB | HARD | |
| M6 | `setInterval` 计数、observer 与 `disconnect` 配对 | REPORT | 只报告，不挡门 |
| M7 | 有 `pointerdown` 必有 `touch-action:none` 与 `pointercancel`；无 mouse-only；无 HTML5 拖放 | HARD | |
| M8 | 全局 `user-select:none` + `-webkit-touch-callout:none` | HARD | |
| M9 | `video` 有 `poster` 与 `controlsList` | HARD | 未使用 video 记 PASS |
| M10 | 拖拽结束路径、轮廓判定、`releasePointerCapture` | HARD | 吸附/回位的实际效果由运行时门禁验证 |
| M11 | 安全区容器存在、无 `calc(50% ± 固定值)` | HARD | **≤2px 居中误差只在运行时量得准** |
| M12 | Toast 单行、620px、3s | HARD | 优先级由运行时门禁验证 |
| M13 | 存在收起态上下文浮层 | HARD | 是否显示“最细粒度步骤”由运行时门禁验证 |
| M14 | 无 `?.` / `??` / `??=` | HARD | 窄正则，已规避 `.88?.9` 这类三元误报 |
| M15 | ES2016+ 运行时 API 清单 | REPORT | 只报告；是否可用取决于学习机内核 |
| M16 | 有 `pointerdown` 但无 `touchstart` 回退 | REPORT | 待学习机内核版本确认后再决定是否升 HARD |
| M17 | 上屏文字（入口 HTML + `lesson.json`）无白名单外 emoji | HARD | 白名单 `★☆✓✔✗✘✕✖` |
| M18 | 单任务资源出现「任务 1：」「任务 1 / 1」 | HARD | `tasks.length !== 1` 时记 PASS「不适用」 |
| M19 | 色板 / 圆角 / 字号档位、渐变按钮、禁用色 `#FF00CC` | REPORT | 命中 `#FF00CC` 时置 FAIL；其余偏离只报告 |
| M20 | 交互契约绑定：`operation` 枚举、`type` 映射、`equipmentRef`/`sourceRef`、`nonEquipmentReason`、任务级与器材级覆盖率 | HARD | 1.0.0 记 `INTERACTION_DEGRADED` 并给 PASS-with-note；o3–o6 只记 WARN |
| S2 | `lesson.json` 基础字段、枚举、任务/步骤/卡片数量、`visual.*` 常量 | HARD | 不是完整 JSON Schema 校验器 |

### 未实现（必须另外执行）

| 层 | 门禁 | 方式 |
|---|---|---|
| 人审 | G00 G05 G07 G17 G20 | 验收人看截图、看流程、看报告、逐步骤签交互保真；`一键验收.mjs --manual` 读入结论 |

运行时层 G01–G04、G06、G08–G16、G18、G19 已由 `运行时门禁.mjs` 覆盖。各条判据的一票否决口径见 `规范/08_直接失败判据.md`。

脚本对未执行项一律标 `NOT_RUN` 或整单 `INCOMPLETE`，不写 `PASS`。

## 运行时门禁

```bash
node 工具/运行时门禁.mjs <资源目录> [--entry shell.html] [--shots <截图目录>] \
  [--profile profiles/junior.json] [--out runtime-report.json]
```

- 一次 playwright 会话跑完：六视口几何 → 七状态截图（42 张）→ 壳完整性 → 弹窗与重置策略 → 排版与孤字 → 引导手 / Toast / 推进解耦 / 拖拽 → 器材指针操作。
- 截图命名 `<宽>x<高>__<状态>.png`；默认写到同级 `<资源名>_验收/shots/`。
- 需要入口暴露 `window.Lab`（`shell.js` 已提供）：`state.lesson`、`snapshot()`（含 `flowVisible`）、`boot()`、`completeStep()`、`openSummary()`、`showToast()`。
- 器材元素必须带 `data-equipment="eq_xxx"`，G18 / G19 与 G14 段 C 靠它定位；缺失时这三条记 `INCOMPLETE`，不记 PASS。
- 门禁三态：`PASS` / `INCOMPLETE`（环境不具备，需补证）/ `FAIL`；`SKIP` 不是豁免。
- 退出码：`0` 全部 PASS；`1` 有 FAIL 或页面报错；`2` 有 `INCOMPLETE` / 用法错 / 依赖缺失。
- 未覆盖：G00、G05、G07、G17、G20（报告中列在 `gatesNotRun`）。

## 素材核对

```bash
node 工具/素材核对.mjs <资源目录> --gen      # 建立 _source/assets.sha256（已存在则拒绝）
node 工具/素材核对.mjs <资源目录>            # 与基线比对：缺/改 FAIL，新增 WARN
node 工具/素材核对.mjs <资源目录> --base 旧版本目录
node 工具/素材核对.mjs <资源目录> --poster   # 额外核对 poster 与视频首帧
```

退出码：`0` 通过；`1` 有 FAIL；`2` 用法错或依赖缺失。无 `assets/` 时由 `一键验收.mjs` 记 `SKIP`。

## 母版比对

```bash
node 工具/母版比对.mjs 资源/<资源目录>
node 工具/母版比对.mjs 资源/                    # 批量：逐个子目录找入口
node 工具/母版比对.mjs <目录> --master 壳/shell.css --out /tmp/master-diff.json
```

- 不并入 `一键验收`：它是交付前 / 批量前的一致性检查，与 21 个 G 门禁不同层，先独立跑。
- 只比资源与母版**都定义**的选择器；资源自有类（如 `.demo`）不管。
- CSS 变量先解析再比；`@media` 按上下文分别比对。
- 任一声明不同（含资源新增到母版选择器上的声明）记 `FAIL`，打印 `选择器 { 属性: 母版 → 资源 }`。
- 退出码：`0` 无差异；`1` 有差异；`2` 用法错或读不到文件。

## 报告字段（verify）

| 字段 | 含义 |
|---|---|
| `staticResult` | `PASS` / `FAIL`，仅静态门禁结论 |
| `result` | 固定 `INCOMPLETE`——静态通过不等于交付通过 |
| `resultReason` | 为何不能判 PASS |
| `gates[]` | `{ id, name, severity, status, evidence }`，`status` ∈ `PASS` / `FAIL` / `REPORT` |
| `gatesNotRun[]` | 流水线中仍需其他层执行的门禁 ID（当前为人审 G00/G05/G07/G17/G20） |

## 已知限制

- 只读入口文件。同目录的本地 `<link rel="stylesheet">` / `<script src>` 会被自动内联后再判定（便于检查 `壳/shell.html` 这类开发形态）；跨目录或带 `../` 的外链不内联，M7–M19 会漏检。
- M19 只扫 `<style>` 块里的 `color` / `background*` / `border*` / `border-radius` / `font-size`。内联 SVG 的 `fill`、`stroke` 属性不在扫描范围——插画配色不受此门约束。
- 正则判定，不做 AST。字符串里出现 `http://` 也会命中 M4。
- M14–M16 在剥除 `/* */`、`<!-- -->`、`//` 注释后的源码上判定；字符串字面量内的 `?.` 仍会命中，需人工复核。
- 不解析 SVG 尺寸、不校验 WebP 实际像素、不校验图片与显示尺寸的 2 倍关系。
- 不检查 `lesson.json` 与入口 HTML 的一致性（标题、任务数）。
- 母版比对不做 CSS 优先级 / 继承计算，也不判断未出现在资源里的母版选择器；分组选择器需原样保留才能匹配。
- 运行时门禁需要 playwright 与 ffmpeg 可解析；脚本从自身位置向上找 `node_modules`，依赖装在 `/Users/iscling/node_modules` 即可。
