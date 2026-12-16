---
title: "Product Brief Distillate: science-lab-vendor-skill"
type: llm-distillate
source: "product-brief-science-lab-vendor-skill.md"
created: "2026-12-16T17:42:00+08:00"
purpose: "Token-efficient context for downstream PRD creation and Architecture design"
---

# Product Brief Distillate：`science-lab-vendor-skill`

## 1. Confirmed Strategic Decisions & Rejected Ideas
- **Core pivot**: Transitioned from internal locked-shell experiment production (`template/`, `content.json`, `stage.js`) to a standalone, shell-agnostic **Vendor Compliance Verification & Tracking Instrumentation Skill** for external vendors who build experiments using their own stacks.
- **Experiment type architecture**: Three total experiment types exist; currently only Type 1 (`task-experiment`) has published UI/interaction specs and 14 tracking events. Two additional experiment types have unpublished specs — Skill MUST isolate a universal base layer (WebView Cr94 + offline/tablet + JSBridge v1.0/Media) from pluggable per-type modules, blocking AI from forcing `task-experiment` UI or task opCodes onto Types 2 & 3.
- **Included (MVP)**: Lightweight `SKILL.md` progressive router + 1-page Day-0 Onboarding/Build防呆清单 + reconciled single-source UI/interaction spec (`task-experiment`) + localized/sanitized 14-event tracking spec + two-layer zero-dependency Reference Adapter + two-piece pure-Node zero-heavy-dependency verification tools (L1 static scanner CLI + L2/L3 merged local preview Mock injection proxy) + versioned/hashed 3-column verification report (Markdown + JSON).
- **Explicitly Rejected for MVP**:
  - Local Playwright/Chromium multi-viewport screenshot collage tool (rejected: heavy browser binary dependency kills vendor adoption on Windows/restricted networks; deferred to Phase 3 internal CI).
  - Bulk migration of legacy/existing vendor experiments & legacy `FunBridge` cleanup (rejected: scope creep; handled naturally later by same base).
  - Bundling internal locked shell (`template/shell.html`, `content.json`, `stage.js`, `init/build` pipeline).
  - Bundling pedagogy QA (`specs/pedagogy-and-qa-standard.md`) and photorealistic studio equipment rules (`specs/equipment-realism-standard.md`), EXCEPT 4 UX/perf overlaps retained: interaction response `<= 1s`, single deduction wait `<= 10s`, pure white `#FFFFFF` stage without full-width bench band, and no "自由探索" in summary modal.
- **Rollout strategy**: 2-week zero-penalty Pilot with 1–2 vendors (3–5 experiments spanning DOM frameworks + Canvas/engines) to calibrate L1 false-positive rate (`< 5%`), instrumentation effort baseline, and B2 multi-file size budget → then lock `v1.0` as mandatory vendor submission DoD credential.

## 2. Pre-MVP Blockers (Must Lock Before External Release)
- **B1 (Offline Loading Protocol & File Access)**: Internal `G1`/`C10` ban `<script type="module">` assuming `file://` CORS, whereas `specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md:17` specifies host provides `window.ExperimentHost` to **HTTPS top-level document**. Furthermore, `file://` breaks `fetch('./data.json')` and Canvas `getImageData()` (tainted canvas), whereas `WebViewAssetLoader` virtual `https://` allows them. **Owner**: Client APK team. **Dev default**: Require classic scripts (no ESM) + relative paths (works under both `file://` and virtual `https://`); must get written client confirmation before release.
- **B2 (Multi-file ZIP Size Budget)**: Internal single-file limit is `1500 KB` (`g8-resource-verify-budget.mjs:19,129-137`), likely too tight for vendor multi-file bundles with Vue/React/Canvas engines + audio. **Owner**: Platform + Client teams. **Dev default**: Make size limit configurable in L1 CLI; lock tiered limits after Pilot telemetry.
- **B3 (15 Common Fields Attachment Policy)**: `template/runtime/tx-bridge.js` attaches all 15 common fields to every `trackEvent`, whereas JSBridge protocol §4.2 says "select fields per event table, do not blindly expand full context". Also `i_achieve_task_info[].task_num` currently sends task title (`t.title`) instead of numeric index. **Owner**: Data/Analytics team. **Dev default**: Keep verified 15-field full attachment + existing `task_num` semantics; require written Data sign-off before external release.

## 3. UI & Interaction Spec Reconciliation (Known Drifts to Fix in Single Source)
- **Source files**: `specs/task-experiment-design/SKILL.md`, `references/*.md` (6 files), `assets/tokens.css`, `assets/guide-hand.png`, `specs/spec-overrides.md` (C1–C14).
- **Mandatory token fixes** (currently drifted between `specs/task-experiment-design/assets/tokens.css` and `template/styles/tokens.css`):
  - `--task-column-gap`: fix `12px` → `10px` (C1, eliminates 2px overflow at `960×600`: `12+266+10+660+12=960`).
  - `--task-header-title-font-size`: fix typo `16px` → `13px` with `line-height: 16px` Bold (C2).
  - Add 5 missing tokens: `--task-state-idle-index`, `--task-state-idle-node-ring`, `--radius-badge: 2px 8px 2px 8px`, `--task-panel-collapsed-width: 32px`, `--transition-panel-ms: 320`.
- **Mandatory visual/behavior reconciliations (C3–C14 vs `references/*.md`)**:
  - Top bar title: absolute center + `max-width: calc(100% - 280px)` with ellipsis + `title` tooltip (C3).
  - Top-right `重做实验` capsule (`resetMode=experiment`): `88×30px`, `border-radius: 15px`, `padding: 5px 10px`, weight `600`, clockwise solid-arrow ring icon, `SystemGray3` enabled / muted disabled (C4).
  - `resetMode=none`: hide "重新实验" button inside summary modal (C5).
  - Top-left `<` back button: `48×48` hit area / `36×36` white circle, default visible; vendor MUST call `ExperimentHost.requestClose()` without clearing state/stopping media on ACK (C6 + JSBridge §6).
  - Flow / primary blocking button gradient: `linear-gradient(90deg, #46A0FF 0%, #2B87FF 52%, #146AFF 100%)`, shadow `0 4px 12px rgba(24,112,255,0.34)`, `96×32px`, radius `16px`, white round-cap `>` stroke `2.1` gap `4px` (C8).
  - `guide-hand.png`: MUST preserve official `188×153` RGBA PNG byte-exact (SHA-256 `3dfb75d58dbcb8dc51b8dafb922fa421f0841ade465fc6696307f022b24247ed`), rendered at `96×78px` with fingertip hotspot offset `(36px, 28px)` (C9).
  - Left panel header: single line strictly `步骤N/M：标题` (single-layer) or `任务 N / M：标题` (multi-step), **NO state badge capsule in header** (C11 overrides ambiguous `multi-step-mode.md:12`).
  - Card micro-specs (C12): `.state-tag` `min-width: 42px; height: 16px; border-radius: 2px 8px 2px 8px`; current card `padding: 12px` (net width `214px`); substep connector `1px dashed rgba(11,18,36,0.16)` (overrides `0.5px solid`); infoBlock line-height `18px` + full-width colon `：`; tableBlock left/right edge alignment, row height `26px`, divider `rgba(11,18,36,0.08)`.
  - Card module limit (C14): Single task card NEVER stacks both `infoBlock` and `tableBlock` simultaneously.
  - Bottom bar stability (hidden in `g4`/`shell.css`): reserve steady bottom slot (`>= 112px`, ref `120px`) so Toast / bottom button show/hide causes `<= 1.5px` (target `0px`) stage vertical jitter; Toast height `<= 42px` single line, max-width `min(620, stageWidth - 32)`.
  - Note: Fix two discovered internal doc/code defects if referencing them (`shell.css:2` outdated comment forbidding grid/gap/clamp; `shell.css:1021` undefined `--font-weight-medium`; `verify-harness.mjs:226` wrong `#topToggles` ID).

## 4. Device & WebView Environment Constraints (Extracted from G1/G2/G6/G8 & `tablet-guard.css`)
- **WebView Kernel**: Android Learning Tablet WebView, minimum **Chromium 94**.
- **Allowed Cr94 features**: ES2022 classic script (`async/await`, `?.`, `??`, `{...obj}`, class fields, `Object.values/entries/fromEntries/hasOwn`, `ResizeObserver`, `AbortController`, `PointerEvent`), CSS Grid, Flex `gap`, `clamp()`, `inset`, `aspect-ratio`, `backdrop-filter`, `:is()/:where()/:focus-visible`.
- **Banned JS (split into L1 Error vs Warning)**:
  - **Error (deterministic crash/violation)**: `<script type="module">`, ESM `import`/`export`, top-level `await`, RegExp `/v` flag (Cr112+), `structuredClone` (Cr98+), `Object.groupBy`/`Map.groupBy` (Cr117+), `Promise.withResolvers` (Cr119+), `AbortSignal.timeout` (Cr103+) / `AbortSignal.any` (Cr116+), `.inert` assignment (Cr102+), `.showPopover/.hidePopover/.togglePopover` (Cr114+), `.checkVisibility` (Cr105+), HTML5 DnD (`draggable="true"`/`dataTransfer`), dynamic `document.createElement('style')`, external `http://`/`https://` resources, any write/override/mock residue on `window.ExperimentHost`.
  - **Warning (potential vendor/library method collisions)**: instance methods `.findLast/.findLastIndex` (Cr97+), `.toSorted/.toReversed/.toSpliced/.with` (Cr110+), Set methods `.union/.intersection/.difference/.symmetricDifference/.isSubsetOf/.isSupersetOf/.isDisjointFrom` (Cr122+) — flag file/line for dev/AI confirmation rather than hard-blocking minified vendor bundles.
- **Banned 10 Cr99+ CSS features (all L1 Error)**: `:has()`, `dvh/svh/lvh/dvw/svw/lvw`, `color-mix()`, `oklch()/oklab()/lch()/lab()/light-dark()`, `@container`/`container-type`/`container-name`/`cqw/cqh/cqi/cqb`, `@layer`, `subgrid`, native `&` nesting, `text-wrap: balance|pretty`, `@scope`/`:popover-open`. Also ban `@font-face` bundled fonts and `#FF00CC` annotation magenta.
- **Tablet & Input Guards**:
  - Viewport meta `width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no`.
  - 5 CSS guards: `-webkit-tap-highlight-color: transparent`, `user-select: none` + `-webkit-user-select: none`, `-webkit-touch-callout: none`, `overscroll-behavior: none`, `touch-action: manipulation` (global/buttons) + `touch-action: none` (draggables/draw canvases). Plus `-webkit-user-drag: none` on `img/svg/canvas`.
  - 3 JS guards: preventDefault on `contextmenu`, `dragstart`, `gesturestart`.
  - Ban `<input type="text|number|search|email|tel|password">` & `<textarea>` (soft keyboard breaks layout); ban nested `<button>`; ban decorative emoji except 8 whitelisted glyphs `★☆✓✔✗✘✕✖`.
  - Android touch drag pitfall: avoid `lostpointercapture` aborting drag before `touchend`; handle multi-touch cancel, 500ms ghost-mouse filter, `blur`/`visibilitychange` cleanup, keyboard/click fallback.
  - Reduced motion dual-track: honor `prefers-reduced-motion: reduce` (use `0s` transition, static guide hand `1200ms`).
- **Packaging & Runtime Budgets**:
  - Multi-file flat PKZIP (STORE/DEFLATE, UTF-8 flag `0x0800`): `index.html` MUST be at ZIP root; relative `js/`, `css/`, `assets/`, `audio/` allowed; ban wrapping top folder, `..`, `.DS_Store`, `Thumbs.db`, nested `.zip`.
  - Performance budgets: first load `<= 180s` (offline target `< 3s`), interaction response `<= 1s`, single deduction/animation wait `<= 10s`; DOM budget advisory `<= 800` nodes (Warning for complex vendor apps); ZIP size budget configurable pending B2.

## 5. JSBridge v1.0, 15 Common Fields, 14 Tracking Events & Media Rules
- **APK Status**: Current APK does NOT yet implement `ExperimentHost v1.0`; delivery order is new APK first, then switch H5. No fallback to legacy `FunBridge`.
- **Host Contract (`window.ExperimentHost`)**: `apiVersion === 1` strict check (if `!== 1`, call nothing); register `experimentHostReady` listener BEFORE checking `window.ExperimentHost` synchronously; 5,000ms host wait timeout (standalone playable if absent); 5,000ms RPC timeout per call, resolve `{ ok: false, error: { code } }` (never reject/throw), NO auto-retry.
- **6 APIs**: `getContext(options?)`, `trackEvent(opCode, fields)`, `notifyReady()`, `notifyError(code)`, `requestClose()`, `onBeforeClose(cb)` (sync, returns unsubscribe, 300ms window).
- **4 PageErrorCodes**: `init_failed`, `critical_asset_failed`, `runtime_fatal`, `unsupported_environment` (missing `Promise`/`PointerEvent`/`requestAnimationFrame`/`CustomEvent`). Optional asset/audio failure MUST degrade locally and NEVER trigger `notifyError`.
- **Payload rules**: `fields` flat `Record<string, string>`, UTF-8 byte length of `JSON.stringify({ opCode, fields }) <= 262,144 B` (256 KiB, reject whole message if over), preserve `'__proto__'` safely via `Object.create(null)` + `Object.defineProperty`.
- **15 Common Fields (H5-assembled from `getContext`)**:
  - User: `i_user_id`, `d_uc_phase_code`, `d_uc_grade_code`, `d_uc_area_code` (`''` if null, never fabricated).
  - Experiment: `i_experiment_id` (`''` if null, never fabricated), `i_experiment_name` (fallback metadata title), `d_subject` (fallback mapped subjectCode: `primary-science`/`science` -> `'19'`, `biology` -> `'13'`).
  - Entry: `i_tab_type`, `i_chapter_type`, `i_chapter_tab`.
  - Textbook (ONLY if `book && effectiveSubject && book.subjectCode === effectiveSubject`; otherwise omit all 5!): `d_version_code`, `d_book_code`, `d_book_name`, `i_gradecode`, `i_phasecode` (**note: no underscore vs `d_uc_grade_code`!**).
  - If `getContext` fails/times out/not yet returned on `onBeforeClose`: omit all 15 context fields (never fabricate identity).
- **14 Task-Experiment opCodes (`FT64773401`–`FT64773414`) & Naming Traps**:
  - `401` 进入实验 (once, after mount & visible; never if首屏 errored; queued in FIFO before `getContext` settles)
  - `402` 完成任务/子步骤 (only on newly completed; uses **`i_sub_task_num`/`i_sub_task_name`**)
  - `403`/`404` 题目/证据辨析展示(去重)/作答(每次点击; `i_answer_result`: `'true'|'false'`; uses **`i_subtask_num`/`i_subtask_name`**)
  - `405` 点击下一步切换任务 (fires before index increments, reports leaving task)
  - `406`/`407`/`408` 猜想展示(去重)/选择/验证结果(单次猜想去重; `i_choice_result`: `'true'|'false'`; uses **`i_subtask_num`/`i_subtask_name`**)
  - `409` 重置实验/重置本步 (mutually exclusive with `413` `'1'` from summary modal; uses **`i_sub_task_num`/`i_sub_task_name`**)
  - `410` 原理标注点击 (`i_sub_task_*`) / `411` 步骤点击 (`i_sub_task_*`)
  - `412` 实验完成生成报告 (once per run; `i_achieve_task_info` + `i_time_cost` visible foreground seconds)
  - `413` 报告弹窗选择 (`i_choice_result`: `'1'`再做一次 / `'2'`留在本页 / `'3'`退出实验并先同步发413再调`requestClose()`)
  - `414` 实验过程中途退出 (inside `onBeforeClose`, max once; NEVER fire when completed/on report page/unmounted/errored; NEVER fake `413` when host closes report page).
  - **JSON quirks**: `i_achieve_task_info` = `[{ task_id, task_num/*actual task title!*/, sub_task_info: [{ subtask_id, subtask_name, subtask_state:'1'|'0' }], task_state:'1'|'0' }]`; `i_topic_content` = `{ title_content, option_content/*'|'-joined*/ }`.
- **Media Rules (`MEDIA-01..08`)**: v1 strictly forbids any audio/background methods on `ExperimentHost` or smuggling audio commands via `trackEvent`/`notifyError`. Use standard `<audio>`/`<video>`/WebAudio; pause on `visibilitychange` hidden without auto-resuming on foreground return; preserve playback on `requestClose` ACK; synchronously stop, reset time to 0, and clean WebAudio inside `onBeforeClose`.

## 6. Technical Architecture Hints (For PRD & Architecture Phase)
- **Two-layer Reference Adapter**: Layer 1 `experiment-bridge-adapter.js` (UMD/IIFE zero-dep, explicit `init({ subjectCode, experimentTitle })` fixing `#tx-content-data` race, includes 6 APIs + 15 fields + 128-entry FIFO + 256KiB/`__proto__` + media manager); Layer 2 optional thin task-experiment tracker (`task-experiment-tracker.js`) encapsulating `FT64773401–14` state/dedup so Types 2 & 3 never modify Layer 1.
- **Zero-Heavy-Dep Verification Duo**:
  - **L1 CLI** (`vendor-verify.mjs` or similar): Pure Node.js, scans built `dist/` or `.zip`, Error vs Warning tiering, blocks Mock/Host override residue, outputs JSON + 3-column Markdown report with Skill SemVer + artifact SHA-256 + timestamp.
  - **L2+L3 Local Preview Mock Injection Proxy** (`vendor-preview.mjs` or similar): Pure Node `http.createServer`, serves vendor's built output locally and injects `ExperimentHost v1.0` Mock + floating audit overlay into HTML response in-memory (zero source mutation, zero Mock leak). Auto-tests L2 protocol lifecycles on load; records & audits L3 14 events, FIFO ordering, media cleanup, and report-close edge cases during manual walkthrough; exports audit JSON into the 3-column report.
- **Two-Stage AI Instrumentation Workflow**: Stage A scan vendor source → output State-to-Event Mapping Table for human vendor dev confirmation → Stage B minimal-invasive injection using Reference Adapter → build → run L1 CLI + L2/L3 preview audit.
- **Sanitization & Single-Source Release**: Automated release script in this repo builds the distributable vendor Skill ZIP, strips/blocks all internal URLs (e.g. `yf2ljykclb.xfchat.iflytek.com`), internal paths, and stamps SemVer.
