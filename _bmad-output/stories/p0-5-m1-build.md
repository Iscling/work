# Story P0-5: 构建管线 + M1 交付结构门

## Status

Ready for Review

## Story

作为框架维护者，
我要一条 `validate → 内联 → 输出` 的构建命令和一条检查产物的结构门，
以便交付出去的东西一定是"离线能直接打开的单个 HTML"，而不是一堆相对路径和一份忘了注入的模板。

## 依据

- 架构 AD-01：构建时内联 `content.json`，`<` 替换为 Unicode 转义形式（反斜杠 + `u003c`）
- 架构 AD-13：`node tools/build.mjs` 单命令，产物目录即交付物，**不打包不压缩**
- 架构 M1（交付与结构）；C3（内联内容含 `</script>` 会截断）
- 架构 Project Structure：`dist/<id>/index.html` 是"骨架 + 内容 + 模型内联"的单文件

## Acceptance Criteria

1. **AC1** 合法内容包构建成功，产物中无 `<script src=>`、无 `<link rel="stylesheet">`，`window.__CONTENT__` 是对象字面量。
2. **AC2** 构建确定性：同一输入两次构建字节完全一致。
3. **AC3** 题干含 `</script><script>alert(1)</script>` 时，产物里不出现原始 `</script>`，转为 `</script`，且所有内联脚本都能被 acorn（ES2016）解析通过。
4. **AC4** 内容包校验不过时构建失败（`BuildError` 携带 issue 列表），且**不产出任何文件**。
5. **AC5** `assets/` 目录被复制到产物目录。
6. **AC6** M1 对合法产物零 issue；对模板原样交付、外链资源、`type="module"`、缺四区节点、缺 title/viewport、引用了不存在的本地素材，逐项报错并给出修复建议。
7. **AC7** 构建产物同时通过 M2 布局门（四视口）。
8. **AC8** `npm test` 全绿。

## Tasks / Subtasks

- [x] T1 写 `tools/build.mjs`（`serializeContent`、`buildResource`、`BuildError`、CLI）
- [x] T2 写 `tools/gates/m1-structure.mjs`（`assertStructure` + CLI 退出码）
- [x] T3 写 `tools/__tests__/build.test.mjs`（6 条构建 + 6 条 M1 反向用例）
- [x] T4 加 `build` / `gate:m1` 脚本
- [x] T5 端到端冒烟：构建 → M1 → M2

## Dev Notes

- **"单文件"的边界**：CSS/JS/内容全部内联，图片等二进制素材留在 `assets/`（内联成 base64 会让产物膨胀数倍且无法增量替换）。M1 只禁止外链和未内联的 css/js，不禁止本地素材 —— 素材存在性单独校验。
- **`<` 全量转义是安全的**：JSON 输出里的 `<` 只可能出现在字符串内部（结构字符是 `{}[]":,` 和数字），所以全局替换不会破坏 JSON 结构。
- **U+2028/U+2029 一起转义**：ES2019 之前这两个字符在字符串字面量里非法，Chromium 53 会直接 SyntaxError。资源标题由教研填写，可能从 Word 粘进来。
- **源码含 `</script>` 时构建直接失败**，不做自动改写：宁可报错让人改源码，也不要在运行时猜哪段是数据哪段是代码。
- **校验不过不落盘**：`buildResource` 先校验再 `mkdirSync`，失败时目标目录不会被创建（AC4 用 `existsSync` 断言）。
- **退出码分三档**：缺资源目录/缺模板 → 2（ENV_NOT_READY）；内容非法或内联失败 → 1。

## Dev Agent Record

### File List

**新增**

- `tools/build.mjs`
- `tools/gates/m1-structure.mjs`
- `tools/__tests__/build.test.mjs`

**修改**

- `package.json`（+ `build`、`gate:m1` 脚本）

### Completion Notes

- 测试：`npm test` → **81/81 通过**（本故事新增 12 条）。
- 端到端冒烟（真实产物，非单测）：

  ```
  [build] 输出 .../dist/index.html（13.0 KB）
  [M1] RESULT=PASS
  [M2] 720→240 · 960→280 · 1280→308 · 1920→468  RESULT=PASS
  ```

- 自纠一处实现瑕疵：`serializeContent` 里 U+2028/U+2029 的匹配正则最初写成裸字符，文件里落进不可见字符，肉眼无法维护。已改成 `\u2028` 转义写法。
- 已知限制：
  - M1 只做静态文本检查，不执行脚本。"产物真能跑起来"由 M2 的浏览器加载与后续 M13 行为断言覆盖。
  - 素材只校验"文件存在"，不校验引用与文件名一致性（hash、大小写敏感差异留在 M12 资源完整性）。
  - 产物是 `index.html + assets/` 目录，不是严格意义的单文件——图片无法内联，已在 Dev Notes 说明取舍。
