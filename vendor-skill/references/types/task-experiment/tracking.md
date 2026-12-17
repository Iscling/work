# 任务式互动实验（`task-experiment`）业务埋点字典与补齐指南

本文件定义 **`task-experiment`** 专属的 14 项业务埋点（`FT64773401`–`FT64773414`）。接入前须先满足通用底座规范 `references/base/jsbridge-core.md`（宿主检测、15 个公共字段、FIFO 队列、256 KiB/`__proto__`、媒体生命周期）。

---

## 1. 公共序列化结构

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
  - **注意**：`task_num` 按既有数据口径填写**任务名称**（而非数字序号）。
- **`i_topic_content`**（JSON 字符串）：
  ```json
  { "title_content": "题干文案", "option_content": "选项A|选项B|选项C" }
  ```
  选项文案之间以英文竖线 `|` 拼接。
- **`i_time_cost`**：字符串形式非负整数秒（如 `'45'`），通过 `bridge.getVisibleSeconds()` 获取前台可见停留时长。
- **单层无子步骤时的子步骤字段默认值**：`i_sub_task_cnt: '0'`、`i_sub_achieve_task_cnt: '0'`、子步骤序号与名称均为 `''`。

---

## 2. 14 项操作码完整一览

| 操作码 | 事件含义 | 精确触发时机与去重/互斥规则 | 业务自有字段（全部为字符串） |
|---|---|---|---|
| **`FT64773401`** | 进入实验 | 首屏挂载完成调用 `bridge.ready()` 后，且页面处于前台可见态（若后台加载则待首次可见时）上报；**整个会话仅上报 1 次**；首屏已报 `notifyError` 时禁止上报。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`（1-based 序号）, `i_task_name` |
| **`FT64773402`** | 完成单个任务/子步骤 | 仅在某任务或子步骤**首次产生新完成态**时上报（重复触发或跳步不报）；`i_achieve_task_cnt` 为更新后的值。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773403`** | 展示选择题/证据辨析题 | 题目首次呈现时上报；按“当前任务+子步骤+题目内容”去重（单步/全量重置后清空去重表）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content` |
| **`FT64773404`** | 提交选择题/证据辨析作答 | 每次点击选项作答均上报（含错选与重选）。`i_answer_result` 为 `'true'` 或 `'false'`。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content`, **`i_answer_result`** |
| **`FT64773405`** | 点击「下一步」切换任务 | 点击右下角“下一步”且当前任务已完成、非最后一项时，**在切换到下一任务之前**上报离开的任务信息。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`（离开任务序号）, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt` |
| **`FT64773406`** | 展示猜想题 | 探究猜想选项首次展示时上报；按“任务+子步骤+题目内容”去重（重置清空）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content` |
| **`FT64773407`** | 选择猜想 | 学生点击猜想选项时上报，同时记录猜想上下文以待后续验证结算。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content` |
| **`FT64773408`** | 猜想验证结果 | 实验得出结论验证猜想（或进入完成态自动结算未结算猜想）时上报；单次猜想仅报 1 次。任务/子步骤取做猜想时快照，`i_achieve_task_cnt` 取结算实时值；`i_choice_result` 为 `'true'`/`'false'`。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_subtask_num`**, **`i_subtask_name`**, `i_topic_content`, `i_choice_content`, **`i_choice_result`** |
| **`FT64773409`** | 重置实验 / 重置当前步骤 | 1) 顶栏点“重做实验”并在二次确认弹窗点确认时上报（**若是从总结报告弹窗点“再做一次”走 `413('1')`，绝不重复报 `409`**）；2) `resetMode=step` 点击单步重置图标时上报。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773410`** | 原理标注点击 | 点击原理标注/原理透视类开关或入口时上报（无此功能则不适用）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773411`** | 点击任务步骤 | 点击左侧任务/步骤条目切换或查看时上报（步骤条不可点击则不适用）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_task_num`, `i_task_name`, `i_sub_task_cnt`, `i_sub_achieve_task_cnt`, **`i_sub_task_num`**, **`i_sub_task_name`** |
| **`FT64773412`** | 实验全部完成 | 首次进入完成态并打开实验总结弹窗时上报 **1 次**（关闭弹窗后再次查看总结不重报；整实验重置后允许重新上报）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, `i_time_cost` |
| **`FT64773413`** | 总结报告弹窗操作选择 | 弹窗内点击操作时上报：`i_choice_result` 取值 `'1'`=再做一次 / `'2'`=留在本页关闭弹窗 / `'3'`=退出实验（选 `'3'` 时**先同步发 `413` 再调 `bridge.requestClose()`**）。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, **`i_choice_result`**（`'1'\|'2'\|'3'`） |
| **`FT64773414`** | 实验过程中途退出 | 在 `bridge.onBeforeClose` 回调中同步上报（至多 1 次）：**仅当实验已挂载、尚未全部完成、且未报致命错误时上报**。**实验已完成/结果报告页打开期间宿主关闭时，严禁误报 `414`，也严禁伪造 `413`**。 | `i_task_cnt`, `i_achieve_task_cnt`, `i_achieve_task_info`, `i_time_cost` |

---

## 3. 极易写错的 5 个字段陷阱（必查）

1. **子步骤下划线差异（必须原样保留）**：
   - `402` / `409` / `410` / `411` 用 **`i_sub_task_num` / `i_sub_task_name`**（带下划线）；
   - `403` / `404` / `406` / `407` / `408` 用 **`i_subtask_num` / `i_subtask_name`**（无下划线）；
   - 所有事件的计数统一用 **`i_sub_task_cnt`**（带下划线）。
2. **教材 vs 用户学段年级命名差异**：教材是 `i_gradecode` / `i_phasecode`（无下划线），用户是 `d_uc_grade_code` / `d_uc_phase_code`（带下划线）。
3. **结果字段名与取值差异**：`404` 判对错叫 **`i_answer_result`**（`'true'|'false'`）；`408` 猜想验证叫 **`i_choice_result`**（`'true'|'false'`）；`413` 报告页选择也叫 **`i_choice_result`**（`'1'|'2'|'3'`）。
4. **`i_achieve_task_info` 内外层命名**：外层 `task_num` 填任务名称、子数组叫 `sub_task_info`，内层元素字段叫 `subtask_id` / `subtask_name` / `subtask_state`。
5. **互斥防重边界**：从总结弹窗点“再做一次”发 `413('1')`，绝不能叠加发 `409`；结果报告页打开期间宿主关闭，绝不能误报 `414` 或伪造 `413`。

---

## 4. 为无埋点任务式实验补齐埋点（两阶段步骤）

1. **先出映射表确认**：通读实验源码状态机（任务列表、完成判定、下一步按钮、猜想/选择题、重置入口、完成总结弹窗、返回键、音视频实例），整理一份简洁的《源码位置 ↔ `FT64773401–14` 映射表》（不存在的功能标明“不适用”），经开发者确认无误后再改代码。
2. **基于通用桥接模块最小侵入挂接**：按 `references/base/jsbridge-core.md` 第 4 节接入 `assets/experiment-bridge-ref.js` 后，仅在真实业务状态变化点调用 `bridge.track(opCode, fields)`，严禁伪造不存在的交互埋点，并在改完后逐条核对第 3 节 5 个字段陷阱。
