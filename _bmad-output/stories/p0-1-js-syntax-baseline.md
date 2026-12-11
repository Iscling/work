# Story P0-1: JS 语法基线门（M11a / M11b）

## Status

Ready for Review

## Story

作为框架维护者，
我要一条能在构建前拦下 Chromium 53 不支持语法的静态门，
以便资源不会在学习机上出现"整页无反应"的解析期白屏（判据 #41 原型事故）。

## 依据

- 架构 AD-14 / M11：`_bmad-output/architecture.md`（M11 拆两段）
- 直接失败判据 #41：ES2020 语法在老内核**解析期** SyntaxError，整个 `<script>` 一行不执行
- 目标内核：Chromium 53（腾讯 X5）/ Android WebView 55

## Acceptance Criteria

1. **AC1** 给定含 `?.` 的源码，M11a 退出码 1，输出 `文件:行:列` 与修复建议。
2. **AC2** 给定仅含 ES2016 语法的源码（箭头函数、`const`、模板字符串、`**`、数组展开），M11a 退出码 0。
3. **AC3** 给定含 `Object.entries` 的源码，M11b 退出码 1，并说明"需 Chromium 54+"。
4. **AC4** 字符串字面量或注释中出现 `Object.entries`，M11b 退出码 0（证明走 AST，不是正则）。
5. **AC5** 未找到任何 `.js` 文件时，退出码 2（`ENV_NOT_READY`），不得报 PASS。
6. **AC6** `node --test tools/__tests__/` 全绿。

## Tasks / Subtasks

- [x] T1 初始化 `package.json`（`type: module`、devDep acorn、test 脚本）
- [x] T2 实现 `tools/lib/js-files.mjs`（递归收集 `.js`，跳过 `node_modules/.git/dist/reports/_bmad*`）
- [x] T3 实现 `tools/gates/m11a-syntax.mjs`（acorn `ecmaVersion: 2016`，`sourceType: script`）
- [x] T4 实现 `tools/gates/m11b-runtime-api.mjs`（AST 黑名单扫描）
- [x] T5 写 `tools/__tests__/m11.test.mjs` 覆盖 AC1–AC5
- [x] T6 跑 `node --test`，全绿

## Dev Notes

- 门禁脚本本身运行在 Node 23，用 ESM；**被扫描的运行时 JS 是 ES2016 script**，两者不可混淆。
- 黑名单（ERROR 级）：`Object.entries` / `Object.values` / `Object.fromEntries` / `.padStart` / `.padEnd` / `.flat` / `.flatMap` / `.matchAll` / `Promise.allSettled` / `.finally` / `globalThis` / `ResizeObserver` / `visualViewport`。
- `.finally` 存在误伤自定义方法的可能；资源代码量小，选择"报错并改名"而非放行。
- 退出码约定：`0` PASS / `1` FAIL / `2` ENV_NOT_READY。

## Dev Agent Record

### File List

**新增**

- `package.json`
- `.gitignore`
- `tools/lib/js-files.mjs`
- `tools/lib/report.mjs`
- `tools/gates/m11a-syntax.mjs`
- `tools/gates/m11b-runtime-api.mjs`
- `tools/__tests__/m11.test.mjs`
- `tools/__tests__/fixtures/bad-optional.js`
- `tools/__tests__/fixtures/ok-es2016.js`
- `package-lock.json`（npm install 生成）

### Completion Notes

- 测试：12/12 通过（`npm test`）。
- 冒烟：好文件 `RESULT=PASS` 退出码 0；坏文件 `RESULT=FAIL` 退出码 1；空目标 `ENV_NOT_READY` 退出码 2。
- 决策：`.padStart`/`.finally` 等按方法名全局拦截，自定义同名方法需改名（已在 Dev Notes 记录取舍）。
- 决策：M11a 报告里的 `Unexpected token` 原文带 0-based 位置，已剥离，避免与门禁自身 1-based 行列重复。
- 已知限制：M11b 只覆盖架构文档列出的黑名单，未做"全量 ES2017+ 特性"覆盖；新增 API 需在此文件补规则并补用例。
