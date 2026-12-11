# Story P0-3: 内容包契约（schema + validate + profile）

## Status

Ready for Review

## Story

作为教研老师，
我要在写任何代码之前先被一条内容包校验门拦住结构性错误，
以便"任务为空/步骤重名/配置写错"这类问题在构建前暴露，而不是在学习机上表现为空面板或点不动。

## 依据

- 架构 AD-02 / AD-03：`content.json` 是唯一内容事实源，`template/` 是库、`resources/<id>/` 是应用
- 架构「内容包契约」与 M1（交付与结构）条款
- 规范 §4.4：任务与步骤的层级关系由 `config.taskHierarchyMode` 决定
- 架构 I1：教学规范缺失时门禁必须报 `PENDING_REVIEW`，不得报 PASS

## Acceptance Criteria

1. **AC1** 合法内容包（`tools/__tests__/fixtures/content-valid.json`）零 issue。
2. **AC2** `tasks` 为空数组时被拦下，`field` 指向 `tasks`。
3. **AC3** `step.id` 跨任务重名时被拦下，`field` 指向第二次出现的完整路径（如 `tasks[1].steps[0].id`）。
4. **AC4** `config.resetMode` 取非法值时被拦下，`field` 为 `config.resetMode`，`fix` 列出合法值。
5. **AC5** `taskHierarchyMode=multiStep` 而某任务只有 1 步时被拦下，`field` 指向 `tasks[i].steps`。
6. **AC6** 缺必填字段 / 未知字段 / id 不符命名规则 / `schemaVersion` 主版本不符，均给出可定位的字段路径。
7. **AC7** CLI：合法且教学规范已提供 → 退出码 0 且 `RESULT=PASS`；合法但 `teachingSpec=pending` → 退出码 0 且 `RESULT=PENDING_REVIEW`；非法 → 退出码 1 且打印字段路径与修复建议；`content.json` 缺失 → 退出码 2。
8. **AC8** `npm test` 全绿。

## Tasks / Subtasks

- [x] T1 写 `tools/lib/schema.json`（内容包 JSON Schema 1.0，draft-07 子集）
- [x] T2 写 `tools/lib/schema-lib.mjs`（零依赖 schema 子集校验器，产出 `{code,ruleId,field,message,fix}`）
- [x] T3 写 `tools/validate.mjs`（结构层 + 语义层 S1–S4 + CLI 退出码 + `PENDING_REVIEW`）
- [x] T4 写 `profiles/junior-biology/profile.json` 与 `norms.md`（占位，待教研补正式版）
- [x] T5 写 `tools/__tests__/fixtures/content-valid.json` 与 `tools/__tests__/validate.test.mjs` 覆盖 AC1–AC7
- [x] T6 跑 `npm test`，全绿

## Dev Notes

- **两层校验，结构层不过就短路**：结构错误时不再跑语义检查，避免"一个拼写错误带动十条派生报错"。
- **语义规则**
  - S1：任务 id 与步骤 id 共用同一命名空间，必须全局唯一（跨任务重名的步骤会让状态机的 `stepIndex` 定位歧义）。
  - S2：`multiStep` ⇒ 每个任务 ≥2 步；`single` 模式不限制。
  - S3：`completion.image` 存在时 `imageAlt` 必填（无障碍与盲听验收）。
  - S4：`profiles/<stage>-<subject>/profile.json` 必须存在——防止生物资源被挂到不存在的学科规范上。
- **未采用 ajv**：只用到 10 个关键字，自己写 ~70 行即可，省一个依赖与供应链面；`schema.json` 仍是标准可读的 JSON Schema，将来换 ajv 不用改文件。
- **`(root)` 前缀**：字段路径统一以 `(root).` 开头，与直接把整个对象当根对齐；报错时不会出现 `tasks[0]` 和 `.tasks[0]` 两种写法。
- **`teachingSpec: "pending"`** 是唯一允许的"待评审"写法，CLI 输出 `RESULT=PENDING_REVIEW` 且退出码 0，构建侧可据此决定是否放行。
- 退出码沿用全局约定：`0` PASS / `1` FAIL / `2` ENV_NOT_READY。

## Dev Agent Record

### File List

**新增**

- `tools/lib/schema.json`
- `tools/lib/schema-lib.mjs`
- `tools/validate.mjs`
- `profiles/junior-biology/profile.json`
- `profiles/junior-biology/norms.md`
- `tools/__tests__/fixtures/content-valid.json`
- `tools/__tests__/validate.test.mjs`

### Completion Notes

- 测试：`npm test` → **57/57 通过**（本故事新增 18 条：14 条纯函数 + 4 条 CLI 退出码）。
- 验收覆盖：AC2 `tasks` 为空 → `(root).tasks`；AC3 跨任务重名 → `tasks[1].steps[0].id`；AC4 → `(root).config.resetMode`；AC5 → `tasks[0].steps`。
- 额外收益：`additionalProperties: false` 让 `resetmode`（大小写拼错）这类静默失效配置也会被拦下。
- 已知限制：
  - `guide.target` 是否对应模型真实目标，静态无法判定，留给 M13（资源行为断言）。
  - `norms.md` 目前是占位内容，正式教学规范到位前，所有资源的教学维度评审结果只能是 `PENDING_REVIEW`。
