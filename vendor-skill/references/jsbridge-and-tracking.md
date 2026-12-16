# JSBridge（ExperimentHost v1.0）与埋点接入规范

本规范定义学习机独立 H5 实验与宿主的通信协议（**通用底座，全实验类型必守**）、媒体生命周期纪律、15 个公共字段组装规则，以及任务式互动实验（`task-experiment`）的 14 项业务埋点字典。

> **重要前置说明**：
> - 宿主公开对象固定为 **`window.ExperimentHost`**（`apiVersion: 1`），由学习机原生宿主提供。**资产代码只能调用它，严禁创建、替换、伪造该对象，也不得实现底层通信握手或降级调用旧版趣味 Bridge。**
> - 若当前学习机 APK 尚未实装本协议，按“先发新 APK、再切换 H5”顺序上线；在普通浏览器或无宿主环境下，等待 5 秒后按无宿主能力独立运行课程，不得阻断页面或伪造调用成功。
> - 类型契约见 `assets/ExperimentHost.v1.d.ts`；零依赖参考桥接代码见 `assets/experiment-bridge-ref.js`（补埋点时推荐直接复用，避免手写遗漏 FIFO 队列、15 字段过滤或媒体清理）。

---

## 1. 宿主对象检测与 6 项固定 API

### 1.1 检测与超时规则

1. **先监听、再检查**：顶层脚本必须先注册 `window.addEventListener('experimentHostReady', ...)`（事件 `detail` 固定为 `{ apiVersion: 1 }`），再同步检查 `window.ExperimentHost`，兼顾宿主早到与晚到两种时序。
2. **版本校验**：严格判断 `window.ExperimentHost.apiVersion === 1`；若 `apiVersion !== 1`，严禁调用该对象的任何方法。
3. **5 秒等待与超时**：
   - 等待宿主对象上限 **5,000 ms**，超时后按无宿主能力独立运行。
   - 5 个异步通信 API 均返回 `Promise<BridgeResult<T>>`（`{ ok: true, data }` 或 `{ ok: false, error: { code } }`），失败/超时均 resolve 失败结果而不 reject；单次通信超时固定 **5,000 ms**，**严禁自动重试**（超时无法确认宿主是否已受理，避免日志重发）。
   - `trackEvent` 等调用须在调用当下同步完成参数校验、序列化与投递，不等待 `await`。

### 1.2 固定 6 项 API

| API | 参数 | 返回 | 核心语义与红线 |
|---|---|---|---|
| `getContext(options?)` | `{ textbookSubjectCode?: string \| null }` | `Promise<BridgeResult<ExperimentContext>>` | 获取用户/实验/入口/教材快照，由 H5 自行组装公共字段；`textbookSubjectCode` 仅决定教材查询学科（如科学 `'19'`、生物 `'13'`），不改变实验实际学科。 |
| `trackEvent(opCode, fields)` | `opCode: string`, `fields: Record<string, string>` | `Promise<BridgeResult<Accepted>>` | 将完整字符串字典原样交宿主入队（宿主不补值、不覆盖、不做业务去重）；`accepted: true` 仅代表入队受理，不代表落库。 |
| `notifyReady()` | 无参 | `Promise<BridgeResult<Accepted>>` | 首屏必要逻辑、关键资源与交互均可用后调用；**严禁等待 `getContext` 或埋点成功才发 Ready**；重复调用幂等；已报致命错后再调返回 `INVALID_STATE`。 |
| `notifyError(code)` | `PageErrorCode` | `Promise<BridgeResult<Accepted>>` | 仅在不可恢复故障时上报（见下节）；普通图片/可选音频失败须局部降级，不得误报。 |
| `requestClose()` | 无参 | `Promise<BridgeResult<Accepted>>` | 主动点击返回/退出时交出退出意图；**收到 ACK 不代表页面已关闭，严禁提前清空进度、重置课程、停播媒体或伪造 `history.back()`/`window.close()`**。 |
| `onBeforeClose(cb)` | 同步回调 `() => void` | 取消订阅函数 `() => void` | 宿主真正结束当前资源会话前触发一次（退出取消、切后台、熄屏、完成任务、弹报告页均不触发）；宿主留 **300 ms** 提交窗口，回调内同步调用 `trackEvent`（无需 `await`）并清理自身媒体。 |

### 1.3 四类页面错误码（`PageErrorCode`）

| 错误码 | 适用场景 | 禁止误报场景 |
|---|---|---|
| `unsupported_environment` | 运行环境缺失必需基础能力（如缺 `Promise`、`PointerEvent`、`requestAnimationFrame`、`CustomEvent`） | 普通浏览器无 `ExperimentHost` |
| `init_failed` | 首屏初始化未完成（如挂载异常、必要 Canvas 2D 上下文无法获取） | `getContext` 失败或超时 |
| `critical_asset_failed` | 首屏必要核心资源加载失败且无法运行 | 非关键图片、装饰图、可选音效失败（须局部降级） |
| `runtime_fatal` | `notifyReady()` 后发生确实不可恢复的运行错误（如核心绘制持续崩溃） | 可恢复交互误操作、可选媒体播放被拒 |

### 1.4 载荷安全与 FIFO 缓冲规则

- **纯字符串扁平字典**：`opCode` 须为非空且含至少 1 个非空白字符的字符串；`fields` 所有值必须为 `string`（数字/布尔用 `String()`，数组/对象用 `JSON.stringify()`），且调用后修改原对象不得影响已提交快照。
- **256 KiB 上限**：`JSON.stringify({ opCode, fields })` 的 **UTF-8 字节数 `≤ 262,144 B`**（中文按 3 字节计，非 JS `.length`），超限整条拒收（`MESSAGE_TOO_LARGE`），不得静默截断。
- **`__proto__` 防护**：组装字段字典时使用 `Object.create(null)` + `Object.defineProperty`，防止特殊键名污染原型链。
- **单一 FIFO 缓冲队列（建议上限 128 条）**：在宿主对象或 `getContext()` 尚未落定前，将早到的埋点（含进入实验事件）保留发生顺序与业务快照暂存队列；一旦 `getContext` 返回/失败/超时，或提前触发 `onBeforeClose`，立刻按严格 FIFO 顺序一次性补齐公共字段并同步冲刷，既不阻塞 `notifyReady`，也不漏公共字段、不乱序。

---

## 2. 媒体与音频职责（`MEDIA-01..08`）

- **v1 严禁音频桥接**：禁止在 `ExperimentHost` 上调用任何播放/暂停/静音/音量/前后台方法，禁止借 `trackEvent` 或 `notifyError` 变相发送音频命令。无音频需求的实验无需新增音频。
- **含音频实验的 H5 职责**：
  1. 使用标准 HTML `<audio>`/`<video>` 或 WebAudio，必须处理 `play()` Promise 拒绝与解码失败，**可选音频失败仅局部降级，严禁阻塞 `notifyReady` 或报 `runtime_fatal`**。
  2. 监听 `document.visibilitychange`：页面隐藏时暂停自身媒体并保留播放进度；**返回前台时绝不自动恢复已暂停/停止的音频，不叠加音轨**。
  3. 点击返回调用 `requestClose()` 后保留音频现场（用户可能取消退出）。
  4. 在 `onBeforeClose` 回调中**同步暂停所有媒体、归零 `currentTime = 0` 并释放 WebAudio 资源**，且清理异常不得阻断退出埋点提交。

---

## 3. 15 个公共字段组装规范

由 H5 在 `getContext()` 返回后自行组装并合入 `trackEvent(opCode, fields)`。所有编码保持字符串防前导零丢失；**若 `getContext()` 失败、超时或提前关闭尚未返回，不得伪造身份字段（15 个上下文字段整体省略）**。

> **学科编码映射**：小学科学（`primary-science` / `science`）= `'19'`，生物（`biology`）= `'13'`。

| 字段名 | 数据来源 | 缺失 / 过滤规则 |
|---|---|---|
| `i_user_id` | `context.user.userId` | `null` 转 `''`，**严禁编造** |
| `d_uc_phase_code` | `context.user.phaseCode` | `null` 转 `''` |
| `d_uc_grade_code` | `context.user.gradeCode` | `null` 转 `''` |
| `d_uc_area_code` | `context.user.areaCode` | `null` 转 `''` |
| `i_experiment_id` | `context.experiment.id` | `null` 转 `''`，**严禁编造** |
| `i_experiment_name` | `context.experiment.name` | 缺失时可用实验本地标题兜底，仍缺转 `''` |
| `d_subject` | `context.experiment.subjectCode` | 缺失时可用实验本地学科编码（`'19'`/`'13'`）兜底，仍缺转 `''` |
| `i_tab_type` | `context.entry.tabType` | `null` 转 `''`，不猜默认类别 |
| `i_chapter_type` | `context.entry.chapterType` | `null` 转 `''` |
| `i_chapter_tab` | `context.entry.chapterTab` | `null` 转 `''` |
| `d_version_code` | `context.textbook.versionCode` | **仅当 `textbook` 存在且 `effectiveSubject` 已知且 `textbook.subjectCode === effectiveSubject` 时写入**（`null` 转 `''`）；跨学科或任一方未知时，以下 **5 个教材字段整组省略** |
| `d_book_code` | `context.textbook.bookCode` | 同上 |
| `d_book_name` | `context.textbook.bookName` | 同上 |
| `i_gradecode` | `context.textbook.gradeCode` | 同上（**注意全小写无下划线**，区别于 `d_uc_grade_code`） |
| `i_phasecode` | `context.textbook.phaseCode` | 同上（**注意全小写无下划线**，区别于 `d_uc_phase_code`） |

---

## 4. 任务式互动实验（`task-experiment`）14 项业务埋点字典

> **适用范围**：以下 `FT64773401`–`FT64773414` 适用于 **任务式互动实验**。若实验属于尚未发布业务埋点表的另外两类实验，仅接入第 1–3 节的通用协议底座，严禁伪造任务式埋点。

### 4.1 公共序列化结构

- **`i_achieve_task_info`**（JSON 字符串）：
  ```json
  [
    {
      "task_id": "step-1",
      "task_num": "准备实验器材",
      "sub_task_info": [
        { "subtask_id": "sub-1", "subtask_name": "铺设湿土", "subtask_state": "1" }
      ],
      "task_state": "1"
    }
  ]
  ```
  - 单层模式（无子步骤）时 `sub_task_info` 为 `[]`。
  - 状态值固定为字符串 `'1'`（已完成）或 `'0'`（未完成）。
  - **注意**：`task_num` 字段按既有数据口径填写**任务名称**（而非数字序号）。
- **`i_topic_content`**（JSON 字符串）：
  ```json
  { "title_content": "题干文案", "option_content": "选项A|选项B|选项C" }
  ```
  选项文案之间以英文竖线 `|` 拼接。
- **`i_time_cost`**：字符串形式非负整数秒（如 `'45'`），仅累计 `document.visibilitychange` 为前台可见时的停留时长。
- **单层无子步骤时的子步骤字段默认值**：`i_sub_task_cnt: '0'`、`i_sub_achieve_task_cnt: '0'`、子步骤序号与名称均为 `''`。

### 4.2 14 项操作码完整一览

| 操作码 | 事件含义 | 精确触发时机与去重/互斥规则 | 业务自有字段（全部为字符串） |
|---|---|---|---|
| **`FT64773401`** | 进入实验 | 首屏挂载完成调用 `notifyReady()` 后，且页面处于前台可见态（若后台加载则待首次可见时）上报；**整个会话仅上报 1 次**；首屏已报 `notifyError` 时禁止上报。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`（1-based 序号）, `i_task_name` |
| **`FT64773402`** | 完成单个任务/子步骤 | 仅在某任务或子步骤**首次产生新完成态**时上报（重复触发或跳步不报）；`i_achieve_task_cnt` 为更新后的值。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773403`** | 展示选择题/证据辨析题 | 题目首次呈现时上报；按“当前任务+子步骤+题目内容”去重（单步/全量重置后清空去重表）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content` |
| **`FT64773404`** | 提交选择题/证据辨析作答 | 每次点击选项作答均上报（含错选与重选）。`i_answer_result` 为 `'true'` 或 `'false'`。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content`, **`i_answer_result`** |
| **`FT64773405`** | 点击「下一步」切换任务 | 点击右下角“下一步”且当前任务已完成、非最后一项时，**在切换到下一任务之前**上报离开的任务信息。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`（离开任务序号）, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt` |
| **`FT64773406`** | 展示猜想题 | 探究猜想选项首次展示时上报；按“任务+子步骤+题目内容”去重（重置清空）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content` |
| **`FT64773407`** | 选择猜想 | 学生点击猜想选项时上报，同时记录猜想上下文以待后续验证结算。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content` |
| **`FT64773408`** | 猜想验证结果 | 实验得出结论验证猜想（或进入完成态自动结算未结算猜想）时上报；单次猜想仅报 1 次。任务/子步骤取做猜想时快照，`i_achieve_task_cnt` 取结算实时值；`i_choice_result` 为 `'true'`/`'false'`。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content`, **`i_choice_result`** |
| **`FT64773409`** | 重置实验 / 重置当前步骤 | 1) 顶栏点“重做实验”并在二次确认弹窗点确认时上报（**若是从总结报告弹窗点“再做一次”走 `413('1')`，绝不重复报 `409`**）；2) `resetMode=step` 点击单步重置图标时上报。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773410`** | 原理标注点击 | 点击原理标注/原理透视类开关或入口时上报（若实验无此功能则不适用）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773411`** | 点击任务步骤 | 点击左侧任务/步骤条目切换或查看时上报（若步骤条不可点击则不适用）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773412`** | 实验全部完成 | 首次进入完成态并打开实验总结弹窗时上报 **1 次**（关闭弹窗后再次查看总结不重报；整实验重置后允许重新上报）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, `i_time_cost` |
| **`FT64773413`** | 总结报告弹窗操作选择 | 弹窗内点击操作时上报：`i_choice_result` 取值 `'1'`=再做一次 / `'2'`=留在本页（关闭弹窗） / `'3'`=退出实验（选 `'3'` 时**先同步发 `413` 再调 `requestClose()`**）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, **`i_choice_result`**（`'1'\|'2'\|'3'`） |
| **`FT64773414`** | 实验过程中途退出 | 在 `onBeforeClose` 回调中同步上报（至多 1 次）：**仅当实验已挂载、尚未全部完成、且未报致命错误时上报**。**实验已完成/结果报告页打开期间宿主关闭时，严禁误报 `414`，也严禁伪造 `413`**。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, `i_time_cost` |

### 4.3 极易写错的 5 个字段陷阱（必查）

1. **子步骤下划线差异（必须原样保留）**：
   - `402` / `409` / `410` / `411` 用 **`i_sub_task_num` / `i_sub_task_name`**（带下划线）；
   - `403` / `404` / `406` / `407` / `408` 用 **`i_subtask_num` / `i_subtask_name`**（无下划线）；
   - 所有事件的计数统一用 **`i_sub_task_cnt`**（带下划线）。
2. **教材 vs 用户学段年级命名差异**：教材是 `i_gradecode` / `i_phasecode`（全小写无下划线），用户是 `d_uc_grade_code` / `d_uc_phase_code`（带下划线）。
3. **结果字段名与取值差异**：`404` 判对错叫 **`i_answer_result`**（`'true'|'false'`）；`408` 猜想验证叫 **`i_choice_result`**（`'true'|'false'`）；`413` 报告页选择也叫 **`i_choice_result`**（`'1'|'2'|'3'`）。
4. **`i_achieve_task_info` 内外层命名**：外层 `task_num` 填任务名称、子数组叫 `sub_task_info`，内层元素字段叫 `subtask_id` / `subtask_name` / `subtask_state`。
5. **互斥防重边界**：从总结弹窗点“再做一次”发 `413('1')`，绝不能叠加发 `409`；结果报告页打开期间关闭页面，绝不能误报 `414` 或伪造 `413`。

---

## 5. 为无埋点实验“添加埋点上报”标准步骤

当验证发现实验尚未接入 `ExperimentHost` 或缺少业务埋点时，按以下 4 步最小侵入式补齐（严禁破坏实验原有架构与动画逻辑）：

1. **引入参考桥接模块**：直接复制 `assets/experiment-bridge-ref.js` 到实验项目（支持 `<script src>` 全局 `window.ExperimentBridgeRef` 或模块化 `import`），在入口最早期调用一次：
   ```js
   const bridge = ExperimentBridgeRef.init({
     title: '实验标题',
     subject: 'primary-science' // 或 'biology'，也可直接传 subjectCode: '19' / '13'
   });
   ```
   *(必须尽早调用 `init`，确保在注册 `experimentHostReady` 监听前已拿到学科编码，避免早到宿主漏传 `textbookSubjectCode`。)*
2. **先出映射表、再改代码**：扫描实验源码的状态流转（任务/步骤定义、完成判定、切步按钮、猜想/选择题、重置入口、完成总结弹窗、返回按钮、音视频实例），列出《源码位置 ↔ 埋点操作码映射表》确认无遗漏和误挂后，再做最小侵入挂接。
3. **接入通用生命周期与媒体**：
   - 环境缺基础 API 时调 `bridge.error('unsupported_environment')`；首屏挂载异常调 `bridge.error('init_failed')`；首屏就绪后立即调 `bridge.ready()`（绝不等 `getContext`）；
   - 左上角返回键调用 `bridge.requestClose()`（收到 ACK 不清现场）；
   - 若含音频/视频，用 `bridge.registerMedia(elOrCtrl)` 与 `bridge.safePlayMedia(el, onErr)` 托管，自动满足 `MEDIA-01..08`；
   - 通过 `bridge.onBeforeClose(() => { ... })` 注册同步清理与中途退出上报 `FT64773414`（加 `!allCompleted && !bridge.hasError()` 守卫）。
4. **挂接适用的业务埋点**：按第 4 节字典在真实业务状态变化点调用 `bridge.track(opCode, fields)`；不存在的功能（如无猜想题、无原理标注开关、步骤条不可点）不要伪造对应事件；最后逐条核对第 4.3 节 5 个字段陷阱。
