# JSBridge 通用底座协议（ExperimentHost v1.0）

本规范适用于**全部实验类型**，定义学习机独立 H5 实验与宿主的通信协议、媒体生命周期纪律、15 个公共字段组装规则与通用接入方式。各实验类型专属的业务埋点操作码请按类型加载 `references/types/<type>/tracking.md`。

> **重要前置说明**：
> - 宿主仅向本次获准装载的 **HTTPS 顶层文档** 提供公开对象 **`window.ExperimentHost`**（`apiVersion: 1`），拒绝子 `<iframe>` 直连。**资产代码只能调用它，严禁创建、替换、伪造该对象，也不得实现底层通信握手或降级调用旧版趣味 Bridge。**
> - 若当前学习机 APK 尚未实装本协议，按“先发新 APK、再切换 H5”顺序上线；普通浏览器或无宿主环境下，等待 5 秒后按无宿主能力独立运行课程，不得阻断页面或伪造调用成功。
> - 类型契约：`assets/ExperimentHost.v1.d.ts`；零依赖通用参考桥接代码：`assets/experiment-bridge-ref.js`（新增实验类型时该模块无需修改）。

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
- **单一 FIFO 缓冲队列（建议上限 128 条）**：在宿主对象或 `getContext()` 尚未落定前，将早到的埋点保留发生顺序与业务快照暂存队列；一旦 `getContext` 返回/失败/超时，或提前触发 `onBeforeClose`，立刻按严格 FIFO 顺序一次性补齐公共字段并同步冲刷，既不阻塞 `notifyReady`，也不漏公共字段、不乱序。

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

> **学科编码映射**：小学科学（`primary-science` / `science`）= `'19'`，生物（`biology`）= `'13'`（协议不写死学科枚举，未来扩展学科可直接传对应学科编码字符串）。

| 字段名 | 数据来源 | 缺失 / 过滤规则 |
|---|---|---|
| `i_user_id` | `context.user.userId` | `null` 转 `''`，**严禁编造** |
| `d_uc_phase_code` | `context.user.phaseCode` | `null` 转 `''` |
| `d_uc_grade_code` | `context.user.gradeCode` | `null` 转 `''` |
| `d_uc_area_code` | `context.user.areaCode` | `null` 转 `''` |
| `i_experiment_id` | `context.experiment.id` | `null` 转 `''`，**严禁编造** |
| `i_experiment_name` | `context.experiment.name` | 缺失时可用实验本地标题兜底，仍缺转 `''` |
| `d_subject` | `context.experiment.subjectCode` | 缺失时可用实验本地学科编码兜底，仍缺转 `''` |
| `i_tab_type` | `context.entry.tabType` | `null` 转 `''`，不猜默认类别 |
| `i_chapter_type` | `context.entry.chapterType` | `null` 转 `''` |
| `i_chapter_tab` | `context.entry.chapterTab` | `null` 转 `''` |
| `d_version_code` | `context.textbook.versionCode` | **仅当 `textbook` 存在且 `effectiveSubject` 已知且 `textbook.subjectCode === effectiveSubject` 时写入**（`null` 转 `''`）；跨学科或任一方未知时，以下 **5 个教材字段整组省略** |
| `d_book_code` | `context.textbook.bookCode` | 同上 |
| `d_book_name` | `context.textbook.bookName` | 同上 |
| `i_gradecode` | `context.textbook.gradeCode` | 同上（**注意全小写无下划线**，区别于 `d_uc_grade_code`） |
| `i_phasecode` | `context.textbook.phaseCode` | 同上（**注意全小写无下划线**，区别于 `d_uc_phase_code`） |

---

## 4. 通用底座接入步骤（适用于所有实验类型）

当实验尚未接入 `ExperimentHost` 时，先按以下 3 步完成通用底座接入（再按实验类型去 `references/types/<type>/tracking.md` 挂接对应业务埋点）：

1. **尽早初始化参考桥接模块**：复制 `assets/experiment-bridge-ref.js` 到实验项目。支持经典脚本 `<script src="./experiment-bridge-ref.js"></script>` 直接加载，也支持在模块化工程中通过 `import './experiment-bridge-ref.js'`（副作用引入后访问 `window.ExperimentBridgeRef`）或 CommonJS `require` 使用。在入口最早期调用一次：
   ```js
   const bridge = window.ExperimentBridgeRef.init({
     title: '实验标题',
     subject: 'primary-science' // 或 'biology'，也可直接传 subjectCode: '19' / '13'
   });
   ```
   *(必须在首次 `init` 时传入 `subject` / `subjectCode`，确保早到宿主也能带上正确的 `textbookSubjectCode`。)*
2. **接入生命周期与返回键**：
   - 启动时用 `bridge.checkEnvironment()` 校验基础能力，缺失则调 `bridge.error('unsupported_environment')`；首屏挂载失败调 `bridge.error('init_failed')`；
   - 首屏可操作后立即调 `bridge.ready()`（绝不等待 `getContext()`）；
   - 主动返回/退出按钮调用 `bridge.requestClose()`（收到 ACK 不清空现场）。
3. **接入媒体托管与关闭回调**：
   - **DOM 外游离音频与 WebAudio 必显式注册**：参考模块内置的兜底扫描仅覆盖挂载在 DOM 中的 `<audio>`/`<video>`，**无法自动发现游离的 `new Audio(...)` 与 WebAudio `AudioContext`**。凡使用这两类音频，**必须**调用 `bridge.registerMedia(...)` 注册，否则切后台或关闭页面会残留声音：
     ```js
     // 1) 游离 Audio 实例
     const sfx = new Audio('./audio/pop.mp3');
     bridge.registerMedia(sfx);
     bridge.safePlayMedia(sfx, (err) => { /* 可选音效失败仅局部降级，不报 runtime_fatal */ });

     // 2) WebAudio AudioContext
     const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
     bridge.registerMedia({
       pause: () => { if (audioCtx.state === 'running') audioCtx.suspend(); },
       cleanup: () => { try { audioCtx.close(); } catch (e) {} }
     });
     ```
   - 通过 `bridge.onBeforeClose(() => { ... })` 注册同步清理与该实验类型对应的中途退出日志。

---

## 5. 本地浏览器临时自检埋点（待真机 APK 实装期间）

当前真机 APK 尚未实装 `ExperimentHost v1.0` 时，普通浏览器会在 5 秒后按无宿主静默运行。开发完需要肉眼核对埋点事件、字段拼写与关闭边界时，可在 **Chrome DevTools 控制台**或本地临时调试会话中先注入一段最小调试桩（**严禁将任何伪造 `window.ExperimentHost` 的代码写入项目源码或交付压缩包！**）：

```js
// 仅限本地 DevTools 控制台临时验证（刷新前通过断点/Snippets 注入，切勿提交到代码仓库）
(() => {
  const cbs = [];
  window.ExperimentHost = {
    apiVersion: 1,
    getContext: async (opts) => {
      console.log('[MockHost] getContext', opts);
      return {
        ok: true,
        data: {
          user: { userId: 'test_u1', phaseCode: '01', gradeCode: '05', areaCode: '340100' },
          experiment: { id: 'test_exp1', name: null, subjectCode: (opts && opts.textbookSubjectCode) || '19' },
          entry: { tabType: '1', chapterType: '1', chapterTab: '1' },
          textbook: { subjectCode: (opts && opts.textbookSubjectCode) || '19', bookCode: 'bk01', bookName: '测试教材', versionCode: 'v1', gradeCode: '05', phaseCode: '01', source: 'entry' }
        }
      };
    },
    trackEvent: async (opCode, fields) => { console.log('[MockHost] trackEvent', opCode, fields); return { ok: true, data: { accepted: true } }; },
    notifyReady: async () => { console.log('[MockHost] notifyReady'); return { ok: true, data: { accepted: true } }; },
    notifyError: async (code) => { console.warn('[MockHost] notifyError', code); return { ok: true, data: { accepted: true } }; },
    requestClose: async () => { console.log('[MockHost] requestClose'); return { ok: true, data: { accepted: true } }; },
    onBeforeClose: (cb) => { cbs.push(cb); return () => {}; }
  };
  window.__mockBeforeClose = () => cbs.forEach((fn) => fn());
  window.dispatchEvent(new CustomEvent('experimentHostReady', { detail: { apiVersion: 1 } }));
})();
```

走完交互后核对控制台打印：① `notifyReady` 先于或独立于 `getContext` 触发；② 所有操作码的公共字段与业务字段名、类型（全字符串）准确无误；③ 实验中执行 `window.__mockBeforeClose()` 正常上报退出埋点并停播音频，结果页打开态执行时不误报中途退出埋点。
