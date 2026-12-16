# 小学科学与生物实验 JSBridge API 协议 v1.0

日期：2026-12-16。本文固定 API 名称、类型和行为，供原生及独立 H5 资产分别实现。**当前 APK 尚未实现本协议；接口定义确定不代表已有真机可用实现。**

## 1. 适用范围与交付责任

本协议面向小学科学、生物的全新独立 H5 页面。承载方式类似趣味实验，与同步实验、自由实验、自研实验台 SDK 及旧趣味 Bridge 无依赖关系。

原生端侧需求尚未形成，因此本文不规定原生页面布局、入口路由、资源下载、返回键、退出确认或最近学习业务。本文只确定新页面可以调用的端能力，原生以后按此契约提供；本次不改应用代码或技能。

**公开对象固定为 `window.ExperimentHost`，由宿主提供。资产代码只调用它，不实现桥对象、底层传输或握手。** 新协议不兼容旧协议，不自动降级。按先发布新 APK、再重写并切换 H5 的顺序交付。

埋点依据为[数据组业务表](https://yf2ljykclb.xfchat.iflytek.com/sheets/shtrzsBbZCW56P5U24gCCt0elud?sheet=973be5)，已读取 revision 1806。操作码和业务字段由业务表维护，**不成为 Bridge 的名单或枚举**。

## 2. 对象出现与可调用条件

宿主对本次获准装载的 HTTPS 顶层文档提供 `ExperimentHost`。对象出现时，必须已经具有全部 v1 API；不得先挂半成品对象，再陆续添加方法。

```ts
window.ExperimentHost?: ExperimentHostApi
```

- `apiVersion` 固定为数字 `1`，与 APK、课程和实验正文版本无关。
- 对象可用后，宿主在该文档的 window 派发一次 `experimentHostReady`，detail 固定为 `{ apiVersion: 1 }`。
- 资产先监听该事件，再同步检查对象；对象已出现则立即使用，避免错过早到通知。对象不必在资产第一行脚本执行前就存在。
- 同一文档的对象稳定，不替换。重新加载或导航后的新文档获得自己的对象；旧引用失效。
- 普通浏览器可没有该对象。资产等待 5 秒后按“宿主能力不可用”处理，课程自身仍可运行；不模拟用户、不假造调用成功、不调用旧桥兜底。
- `apiVersion !== 1` 时本版资产不调用该对象。未来版本按独立契约接入。

原生承担当前文档、顶层框架、实际来源和文档代次校验；异步响应也只能返回发起调用的同一有效文档。资产无需读取或生成 token、documentId、clientNonce，也不注册底层接收函数。采用 WebMessageListener、文档开始脚本等属于宿主实现选择，不留给资产方再次约定。

## 3. 固定 API

完整机器可读类型见配套 [ExperimentHost.v1.d.ts](小学科学与生物实验-JSBridge-v1.0/ExperimentHost.v1.d.ts)。表中每个 API 都是 v1 必备能力。

| API | 参数 | 返回 | 含义 |
|---|---|---|---|
| `getContext(options?)` | 可选教材查询学科 | `Promise<BridgeResult<ExperimentContext>>` | 获取信息，由 H5 自行组装埋点 |
| `trackEvent(opCode, fields)` | 操作码、完整字符串字段字典 | `Promise<BridgeResult<Accepted>>` | 完整日志已进入宿主投递队列的受理结果 |
| `notifyReady()` | 无 | `Promise<BridgeResult<Accepted>>` | 首屏必要逻辑/资源/交互已可用 |
| `notifyError(code)` | 本节定义的页面错误码 | `Promise<BridgeResult<Accepted>>` | 必要初始化或不可恢复运行失败 |
| `requestClose()` | 无 | `Promise<BridgeResult<Accepted>>` | 交出退出意图，不表示已经退出 |
| `onBeforeClose(callback)` | 同步回调 `() => void` | 取消订阅函数 `() => void` | 宿主真正结束当前资源会话前通知 |

```ts
type BridgeResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: BridgeErrorCode } };

interface Accepted { accepted: true }
```

### 3.1 调用与失败的统一规则

1. 五个通信 API 均返回 Promise。非法参数、通信失败、宿主错误和超时都 **resolve 失败结果，不因这些原因 reject 或同步抛异常**。无参方法必须不带业务参数。
2. 每次通信的等待上限固定为 **5,000 ms，从调用时开始计时**。晚到结果忽略；不自动重试。超时只表示未取得结果，不能推断宿主没有收到调用，尤其不能据此自动重发日志。
3. `trackEvent` 必须在函数调用时同步校验、序列化并发起投递，再返回 Promise。调用后修改传入对象不影响已交出的字段。其它通信也不得延迟到调用方 await 时才开始。
4. 页面销毁、换文档或宿主撤销绑定后，未完成调用及旧对象的新调用返回 `DOCUMENT_CLOSED`；不得挂起，也不得把结果投递给新文档。
5. 成功受理不等于业务最终完成：日志不是落库回执，退出意图不是退出成功，Ready 通知也不是实验完成。

| BridgeErrorCode | 确定含义 |
|---|---|
| `INVALID_ARGUMENT` | 参数类型/形状错误；未发出业务调用 |
| `MESSAGE_TOO_LARGE` | 调用数据超过本协议的大小上限；整条未受理 |
| `CONTEXT_UNAVAILABLE` | 上下文服务整体无法提供结果 |
| `QUEUE_UNAVAILABLE` | 日志投递队列不可用/已满，该条未入队 |
| `TIMEOUT` | 5 秒内没有取得结果；是否已受理未知 |
| `DOCUMENT_CLOSED` | 当前文档引用失效 |
| `INVALID_STATE` | 例如已报告致命失败后又宣告 Ready |
| `TRANSPORT_ERROR` | 已知的本地发送失败；未取得宿主受理结果 |

错误对象只包含 `code`，不带 URL、用户信息、异常文本、请求体或堆栈。没有宿主对象和 API 版本不匹配属于资产调用前的检测结果，不虚构一次宿主响应。

## 4. getContext：提供信息，不代写日志

```ts
getContext(options?: {
  textbookSubjectCode?: string | null
}): Promise<BridgeResult<ExperimentContext>>
```

`options` 省略等价于 `{}`。`textbookSubjectCode` 省略/null 时使用宿主已知的实验实际学科；明确传值时只决定教材查询维度，不能改变返回的实验实际学科。非空、无空白的学科字符串均可作为查询值，不将 API 固定为 19/13；当前科学、生物分别使用 `19`、`13`。

每次获取返回独立信息快照：

```ts
interface ExperimentContext {
  user: {
    userId: string | null;
    phaseCode: string | null;
    gradeCode: string | null;
    areaCode: string | null;
  };
  experiment: {
    id: string | null;
    name: string | null;
    subjectCode: string | null;
  };
  entry: {
    tabType: string | null;
    chapterType: string | null;
    chapterTab: string | null;
  };
  textbook: {
    subjectCode: string | null;
    bookCode: string | null;
    bookName: string | null;
    versionCode: string | null;
    gradeCode: string | null;
    phaseCode: string | null;
    source: 'entry' | 'current';
  } | null;
}
```

### 4.1 数据来源与缺失值

| 对象 | 宿主提供的信息 | 缺失表达 |
|---|---|---|
| user | 当前用户及个人中心学段/年级/地区 | 对象存在，各未知属性为 null |
| experiment | 当前打开实验的启动上下文 | 对象存在，各未知属性为 null |
| entry | 启动方提供的 Tab、章节类型、章节/分类编码 | 对象存在，各未知属性为 null，不猜默认类别 |
| textbook | 与查询学科对应的入口教材快照；没有可用快照时读取当前教材 | 无有效记录时整体为 null |

所有编码/标识保留字符串，不能转成数字导致前导零丢失。空字符串规范为 null；固定属性不得省略。部分属性缺失仍是 `ok: true`；只有服务整体不可用才返回 `CONTEXT_UNAVAILABLE`。

教材快照优先，但必须属于所查询学科；无法确认匹配时不把它当作该学科快照。已有可用入口快照的缺项保留 null，不用另一本当前教材补齐。两边都不知道查询学科时 `textbook` 为 null，不拿用户当前学段/启动学科猜实验学科。

上述入口字段是新宿主的**数据提供要求**，不代表端侧页面或入口交互已经设计完成。启动方没有提供的信息必须返回 null。来源使用数据组既有编码，Bridge 不维护这些业务编码枚举。

宿主不在此接口暴露 token、密钥、手机号、真实姓名、整包平台参数或设备唯一标识。上下文不跨文档缓存；每次调用重新获取，后续取得的实验名称可通过再次调用读到。

### 4.2 H5 字段映射

| 上下文信息 | 当前业务表中的埋点字段 |
|---|---|
| user.userId / phaseCode / gradeCode / areaCode | i_user_id / d_uc_phase_code / d_uc_grade_code / d_uc_area_code |
| experiment.id / name / subjectCode | i_experiment_id / i_experiment_name / d_subject |
| entry.tabType / chapterType / chapterTab | i_tab_type / i_chapter_type / i_chapter_tab |
| textbook.versionCode / bookCode / bookName / gradeCode / phaseCode | d_version_code / d_book_code / d_book_name / i_gradecode / i_phasecode |

H5 按**具体事件的业务表**选择、映射字段，不对所有事件盲目展开整份上下文。宿主已提供的实验身份按该上下文使用；缺失时 H5 可用资源发布元数据补充，不能编造 ID。教材必须与最终采用的实验学科匹配，不能混用不同学科教材。

getContext 成功后不自动生成、缓存或补报任何日志。上下文不可用时，H5 不伪造信息；课程仍可运行。信息为空时如何按业务表表达为空串/省略是 H5 的业务组装责任，不是接收侧兜底。

## 5. trackEvent：通用、完整、原样交出

```ts
trackEvent(
  opCode: string,
  fields: Readonly<Record<string, string>>
): Promise<BridgeResult<{ accepted: true }>>
```

- opCode 必须是包含至少一个非空白字符的字符串，**其它格式不限**。不得校验 FT 前缀、固定长度或事件表名单；不得 trim 或改写操作码。
- fields 必须为 JSON 字符串值字典，且两个参数都必须提供。只支持字符串值；数字/布尔值由 H5 显式 String，数组/对象由 H5 显式 JSON.stringify。
- 不限制业务键名。`__proto__` 等自身字段按普通字段保留，不能触发原型修改；不能静默删除不认识的字段。
- 调用数据 `JSON.stringify({opCode, fields})` 的 UTF-8 长度上限固定 **262,144 字节（256 KiB）**，等于上限可受理；超出整条返回 MESSAGE_TOO_LARGE，不截断。该限制不是 JavaScript 字符串 length；中文按 UTF-8 字节计。
- 不设置单次打开总条数、业务事件数或固定每秒条数上限。队列不可用时显式返回 QUEUE_UNAVAILABLE，不静默丢弃后回成功。
- 成功仅在完整快照已入队后返回 `{ok:true,data:{accepted:true}}`。宿主依次把同一操作码、同一字段集合和值交给日志 SDK，不再读取用户/教材，不补值、覆盖、改名、删字段或按操作码分支。
- 日志 SDK 最终是否落库必须另行查收；本 API 不承诺落库，不重试、不补报、不做业务去重。相同业务动作不重复上报由 H5 保证。
- 日志可在 notifyReady 之前交出，也可在 onBeforeClose 回调中交出；不能把教学状态变成日志准入条件。文档引用失效后才不能继续调用。

当前 `FT64773401—14`、趣味类型的操作码，以及任意未来新码，使用同一通用输入形状。未来新增操作码/字段不修改 API、桥实现或技能；业务字段定义另由业务表维护。

## 6. 页面事实与退出意图

### notifyReady()

H5 在首屏必要逻辑、关键资源和交互均可用后调用，不等待上下文或日志成功。重复调用幂等，不重复产生 Ready 效果。不能从 load、埋点、任务完成或宿主信息可用代发 Ready。

### notifyError(code)

code 固定为 `init_failed`、`critical_asset_failed`、`runtime_fatal`、`unsupported_environment` 四种之一。初始化未完成、首屏关键资源失败、确实不可恢复的运行错误或内核无法运行才通知。非关键图片/音频/局部请求失败在课程局部处理。

Ready 后可以报告真正的致命错误；已失败后再次 notifyReady 返回 INVALID_STATE。错误重复通知不覆盖第一次失败事实。协议不决定宿主错误页样式、重试按钮或资源重载策略。

### requestClose()

只交出退出意图；成功表示宿主收到意图，不保证页面已经关闭。H5 不得在收到成功结果后清空当前任务、重置课程或伪造 history.back/window.close。宿主是否确认退出、能否取消，由端侧后续交互需求决定，不预写在本 API 中。

### onBeforeClose(callback)

宿主真正决定结束当前资源会话前触发一次，不因退出意图被取消、切后台、熄屏、完成任务或出现报告页而触发。

回调按注册顺序同步执行，单个回调抛错不阻断其它回调；返回取消订阅函数，重复取消无副作用。参数不是函数时属于编程错误，抛 TypeError。通知已触发或文档已失效后再注册，只返回无操作的取消函数，不补发通知。

宿主通知后保留 **300 ms** 的提交窗口，再结束页面；H5 在同步回调中直接调用 trackEvent，**不需要 await**，因为发送在调用时已开始。宿主不等待回调返回的 Promise、不等待日志落库；已入队日志不随页面销毁取消。意外进程结束或系统直接销毁不能保证此通知。

报告页退出选择与实验中退出使用哪个操作码，由 H5 当前阶段和业务表决定；不能把 onBeforeClose 无条件等同于某个业务事件。

## 7. 资产写法

资产无需实现任何底层 postMessage、握手回调或文档标识。完整可打开示例见配套 `资产接入示例.html`；核心顺序如下：

1. 顶层脚本先监听 experimentHostReady，并同步检查 window.ExperimentHost；5 秒未出现则按无宿主能力继续课程。
2. 初始化课程逻辑与素材。首屏真正可操作且对象已可用时 notifyReady；不把 getContext 或埋点作为 Ready 前提。
3. 独立调用 getContext 获取信息，结合资源自身业务状态组装完整字段，在真实动作处 trackEvent。
4. 初始化时注册一次 onBeforeClose，使用已取得的信息和当前真实阶段同步交出离开日志。
5. 主动退出只 requestClose；保留现场，最终关闭通知才做课程级清理。

对象出现事件可早于或晚于课程初始化完成，两种顺序都必须工作。已出现时立即读取对象，不能只监听事件；尚未出现时不要调用不存在的方法。

接口不提供计时、任务推进、作答判定或实验报告生成。资产使用自己的真实课程状态，事件数不能由字面码数量伪造。当前表中的 i_subtask_* / i_sub_task_* 差异必须保留；步骤点击是否存在、时长的业务格式等不属于 Bridge API 的决策。

## 8. 音频职责与必须执行的媒体验收

**v1 不提供播放、暂停、恢复、静音、音量、音频资源或前后台 JSBridge API；不通过埋点或错误消息变相增加音频命令。音频行为仍必须验收。** 六项公开 API、参数和 `apiVersion: 1` 保持不变。

H5 有音频需求时使用浏览器标准媒体能力及自己的音频素材，处理播放权限、加载/解码失败和媒体生命周期。没有音频需求的课程无需为了接入 Bridge 新增音频。音频不是通用 Ready 的附加前提；本 Demo 的测试音频是可选验收资源，加载失败不能阻塞 Bridge 接入或导致页面致命错误。

原生使用 WebView 自身能力控制声音，H5 使用标准 `visibilitychange` 管理自己的媒体与教学回调。端侧可选 `WebViewCompat.setAudioMuted` 并检查内核支持；`WebView.onPause()` 不是音频停播保证，`pauseTimers()` 也不是单页面音频控制。实际内核能力、适用的媒体路径及降级方案必须有真机证据，不能因不增加 Bridge API 而跳过。

### 8.1 验收入口与观察方式

配套 `资产接入示例.html` 提供本地循环测试音 `audio-check.wav`，由用户点击播放，不自动播放、不修改系统音量。两种模式分别验证：

- **WebView 声音控制：** H5 不在 `visibilitychange` 中主动暂停，先确认前台有声，再切后台/熄屏，核实原生确实使其无声。普通浏览器不具备该宿主控制，不能用其后台有声判断原生失败。
- **H5 可见性暂停：** 页面隐藏时 H5 暂停自身媒体，用来验证 H5 的处理。不得据此认定 WebView 控制已通过。Demo 返回前台后由用户手动播放，仅为测试选择，不定义正式课程的恢复策略。

本 Demo 的声音路径为 HTML `audio`。正式资产使用 WebAudio 等其它媒体路径时，还须用对应资产补验，不能由本 Demo 通过推定所有媒体路径均已通过。

标准媒体行为参考：[HTMLMediaElement.play](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play)、[Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)。`play()` 的失败需要处理，不能把调用本身当作成功播放。

实际有无声音须听音或使用设备系统音频录制核验，同时记录系统音量/静音状态和页面可见性。`paused`、`muted`、`currentTime` 及播放 Promise 仅为辅助信息：播放时间推进不代表有声，原生静音也不一定改变 H5 属性。不得为了测试改变用户系统音量或解除静音；若设备本来静音，应记录为听音条件不足，不能判定声音控制通过。

### 8.2 必须覆盖的结果

| 场景 | 预期与边界 |
|---|---|
| 前台播放/暂停/停止 | 用户操作后真实有声或无声；播放被拒绝、资源失败时展示可恢复状态，不伪造成功 |
| 切后台与熄屏 | 在 WebView 控制模式下分别验证无声音残留；不能依赖 H5 先暂停而掩盖原生控制缺失 |
| 返回前台 | 按后续确认的端侧/课程恢复策略验收；当前不规定自动恢复。已由用户暂停/停止的音频不得因普通可见性变化误播放，不能重复叠加音轨 |
| 退出意图被受理/取消 | `requestClose` ACK 不能触发音频清空或课程重置；继续保留现场，最终关闭通知才做课程级清理 |
| 最终关闭与宿主销毁 | Demo 在 `onBeforeClose` 同步清理自身媒体；另以宿主直接销毁 WebView 的路径验证原生释放，结束后无残留声音；H5 回调不保证在异常销毁时执行 |
| H5 页面隐藏 | 单独验证可见性暂停模式，不把它算作原生控制的证明 |
| 音频缺失/不支持/播放失败 | 可选测试音频局部降级，Bridge 接入和 Ready 不受影响；正式课程必要音频失败按实际关键资源要求处理，不一概降为非关键 |

详细步骤及责任见配套 `媒体验收场景.json`。没有音频的正式资产可把资产自身音频场景标为不适用，但宿主 WebView 的声音控制仍使用 Demo 验证。浏览器替身验证、H5 行为验证与原生真机听音结果分别记录；端侧未实现时标记待验收，不得宣告联合通过。

原生实现还须满足：只向本次授权的顶层文档直接提供对象；拒绝子框架直连、失效文档及跨文档冒用；不把资料响应发到新文档；页面销毁时结束全部未完成调用；普通浏览器不被伪装成正式宿主。同源脚本/iframe 能访问父页面时属于同一页面信任域，不能声称本 API 可隔离资源内部的不可信脚本。本稿不沿用现有同步/自由实验的业务消息或会话模型。

## 9. 配套文件与验收

- [ExperimentHost.v1.d.ts](小学科学与生物实验-JSBridge-v1.0/ExperimentHost.v1.d.ts)：公开 API 与完整数据类型。
- [ExperimentHost.v1.schema.json](小学科学与生物实验-JSBridge-v1.0/ExperimentHost.v1.schema.json)：参数/结果 JSON Schema，使用对应 `$defs` 校验；不是额外的传输协议。
- [context-example.json](小学科学与生物实验-JSBridge-v1.0/context-example.json)：完整上下文成功示例，全部为演示值。
- [资产接入示例.html](小学科学与生物实验-JSBridge-v1.0/资产接入示例.html)：无构建依赖的最小示例；调用真实公开 API，不伪造宿主对象。它是接口示例，不是正式教学资产。
- [验收样例.json](小学科学与生物实验-JSBridge-v1.0/验收样例.json)：20 项参数/结果正反例，供两端对账。
- [媒体验收场景.json](小学科学与生物实验-JSBridge-v1.0/媒体验收场景.json)：音频和前后台行为的验收步骤，不是新的 Bridge 消息或参数定义；Demo 使用同目录 `audio-check.wav`。
- [Demo验证说明.md](小学科学与生物实验-JSBridge-v1.0/Demo验证说明.md)：当前 Demo 已验证行为及尚需真机验证的范围。

后续原生与资产联调必须验证：科学/生物分别取得信息、任意新码与新字段受理、公共字段不被覆盖、256 KiB 边界与中文字节计数、调用后改对象不影响快照、入队 ACK 与落库分离、上下文失败不影响 Ready、接口早到/晚到、文档失效、退出前同步交日志。

本文不再留 API 名称、对象归属、返回类型、错误码、超时、载荷上限或关闭前提交窗口待两端商量。端侧 UI/入口及课程业务埋点的产品口径不在此冒充已完成需求。
