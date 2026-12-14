#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  ROOT_DIR,
  toFileUrl,
  loadPlaywright,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';

const SIM_AS_REAL_RE = /(实测数据|实测结果)/;
const ABSOLUTE_CLAIM_RE = /(绝对会|绝对不会|永远不会|百分百会|一定必然)/;
const BAD_UNIT_ML_RE = /(\d\s*ml)(?![a-zA-Z])/;
const PLACEHOLDER_RE = /(在此填写|待填写|请填写|占位符|\bTODO\b|\bTBD\b)/i;

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function loadSharedManifestIndex() {
  const manifestPath = resolve(ROOT_DIR, 'shared-assets', 'manifest.json');
  const index = new Map();
  if (!existsSync(manifestPath)) return index;

  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const registerEntry = (key, entry) => {
      if (!entry || typeof entry !== 'object') return;
      const keys = new Set();
      if (typeof key === 'string' && key) keys.add(key);
      for (const prop of ['asset', 'path', 'key', 'id', 'file']) {
        if (typeof entry[prop] === 'string' && entry[prop]) keys.add(entry[prop]);
      }
      for (const k of [...keys]) {
        const clean = k.replace(/^\.\//, '');
        if (clean.startsWith('@shared/')) {
          keys.add(clean.slice('@shared/'.length));
        } else {
          keys.add(`@shared/${clean}`);
        }
        keys.add(clean);
      }
      for (const k of keys) {
        if (!index.has(k)) index.set(k, entry);
      }
    };

    const collection = raw.assets || raw.items || raw;
    if (Array.isArray(collection)) {
      for (const entry of collection) registerEntry(null, entry);
    } else if (collection && typeof collection === 'object') {
      for (const [k, v] of Object.entries(collection)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          registerEntry(k, v);
        }
      }
    }
  } catch (e) {
    // 忽略损坏的 manifest，由具体资产复核状态判定
  }
  return index;
}

function collectTextFields(content) {
  const entries = [];
  const push = (field, val) => {
    if (typeof val === 'string' && val.trim().length > 0) {
      entries.push({ field, text: val });
    }
  };

  const meta = content.meta || {};
  push('meta.title', meta.title);
  push('meta.subtitle', meta.subtitle);

  if (Array.isArray(content.tasks)) {
    content.tasks.forEach((t, i) => {
      if (!t || typeof t !== 'object') return;
      const base = `tasks[${i}]`;
      push(`${base}.title`, t.title);
      push(`${base}.description`, t.description);
      if (Array.isArray(t.substeps)) {
        t.substeps.forEach((sub, j) => {
          if (!sub || typeof sub !== 'object') return;
          push(`${base}.substeps[${j}].title`, sub.title);
          push(`${base}.substeps[${j}].shortDesc`, sub.shortDesc);
        });
      }
      if (t.infoBlock && typeof t.infoBlock === 'object') {
        push(`${base}.infoBlock.title`, t.infoBlock.title);
        if (Array.isArray(t.infoBlock.items)) {
          t.infoBlock.items.forEach((it, k) => {
            if (!it || typeof it !== 'object') return;
            push(`${base}.infoBlock.items[${k}].label`, it.label);
            push(`${base}.infoBlock.items[${k}].value`, it.value);
          });
        }
      }
      if (t.tableBlock && typeof t.tableBlock === 'object') {
        push(`${base}.tableBlock.title`, t.tableBlock.title);
        if (Array.isArray(t.tableBlock.columns)) {
          t.tableBlock.columns.forEach((col, k) => {
            if (col && typeof col === 'object') push(`${base}.tableBlock.columns[${k}].label`, col.label);
          });
        }
        if (Array.isArray(t.tableBlock.rows)) {
          t.tableBlock.rows.forEach((row, r) => {
            if (!row || typeof row !== 'object') return;
            for (const [k, v] of Object.entries(row)) {
              push(`${base}.tableBlock.rows[${r}].${k}`, v);
            }
          });
        }
      }
    });
  }

  const summary = content.summary;
  if (summary && typeof summary === 'object') {
    for (const key of ['title', 'experimentName', 'purpose', 'phenomenon', 'conclusion', 'coreConclusion']) {
      push(`summary.${key}`, summary[key]);
    }
    if (typeof summary.notes === 'string') {
      push('summary.notes', summary.notes);
    } else if (Array.isArray(summary.notes)) {
      summary.notes.forEach((n, idx) => push(`summary.notes[${idx}]`, n));
    }
    if (typeof summary.processRecords === 'string') {
      push('summary.processRecords', summary.processRecords);
    } else if (Array.isArray(summary.processRecords)) {
      summary.processRecords.forEach((rec, idx) => {
        if (typeof rec === 'string') {
          push(`summary.processRecords[${idx}]`, rec);
        } else if (rec && typeof rec === 'object') {
          for (const [k, v] of Object.entries(rec)) {
            push(`summary.processRecords[${idx}].${k}`, v);
          }
        }
      });
    }
    if (Array.isArray(summary.conclusionCards)) {
      summary.conclusionCards.forEach((c, idx) => {
        if (!c || typeof c !== 'object') return;
        push(`summary.conclusionCards[${idx}].title`, c.title);
        push(`summary.conclusionCards[${idx}].content`, c.content);
      });
    }
    if (summary.teacherImage && typeof summary.teacherImage === 'object') {
      push('summary.teacherImage.alt', summary.teacherImage.alt);
    }
  }

  return entries;
}

export async function runG9(htmlPath, sharedBrowser, opts = {}) {
  const release = Boolean(opts && opts.release);
  const issues = [];
  const advisories = [];

  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G9-教研合规与口径',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G9_NO_HTML', 'G9', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')],
      advisories
    };
  }

  const rawHtml = readFileSync(htmlPath, 'utf8');
  const contentMatch = rawHtml.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!contentMatch) {
    return {
      gate: 'G9-教研合规与口径',
      status: 'FAIL',
      summary: '缺少内嵌配置块 #tx-content-data',
      issues: [makeIssue('G9_NO_CONTENT', 'G9', 'tx-content-data', '无法读取实验配置 JSON', '重新运行 build.mjs')],
      advisories
    };
  }

  let content;
  try {
    content = JSON.parse(contentMatch[1]);
  } catch (err) {
    return {
      gate: 'G9-教研合规与口径',
      status: 'FAIL',
      summary: '内嵌配置 JSON 解析失败',
      issues: [makeIssue('G9_CONTENT_PARSE', 'G9', 'tx-content-data', `JSON 解析失败: ${err.message}`, '修复 content.json 语法')],
      advisories
    };
  }

  const meta = content.meta || {};

  // 1. 反答案前置首屏检测（教研红线 07）
  const spoilerKeywords = Array.isArray(meta.spoilerKeywords)
    ? meta.spoilerKeywords.filter(isNonEmptyString).map(k => k.trim())
    : [];

  if (spoilerKeywords.length > 0) {
    const pw = sharedBrowser ? null : await loadPlaywright();
    if (!sharedBrowser && !pw) {
      return {
        gate: 'G9-教研合规与口径',
        status: 'ENV_NOT_READY',
        summary: '缺少 Playwright，无法执行反答案前置实屏检测',
        issues: [],
        advisories
      };
    }

    const browser = sharedBrowser || await pw.chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
      await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
      await page.waitForTimeout(80);

      const visibleText = await page.evaluate(() => {
        const root = document.getElementById('appShell') || document.body;
        if (!root) return '';
        const chunks = [];

        function isHiddenEl(el) {
          const tag = el.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return true;
          if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
          if (el.id === 'summaryModal' || el.id === 'resetModal') return true;
          const cl = el.classList;
          if (cl && (cl.contains('is-hidden') || cl.contains('sr-only') || cl.contains('visually-hidden') || cl.contains('modal-backdrop'))) {
            return true;
          }
          const cs = window.getComputedStyle(el);
          if (!cs) return false;
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return true;
          const rect = el.getBoundingClientRect();
          const isClippedSrOnly =
            cs.clip === 'rect(0px, 0px, 0px, 0px)' ||
            cs.clipPath === 'inset(50%)' ||
            (rect.width <= 1 && rect.height <= 1 && cs.overflow === 'hidden');
          if (isClippedSrOnly) return true;
          return false;
        }

        function walk(node) {
          if (node.nodeType === 3) {
            const t = (node.nodeValue || '').trim();
            if (t) chunks.push(t);
            return;
          }
          if (node.nodeType !== 1) return;
          if (isHiddenEl(node)) return;
          for (let i = 0; i < node.childNodes.length; i++) {
            walk(node.childNodes[i]);
          }
        }

        walk(root);
        return chunks.join(' ');
      });

      for (const kw of spoilerKeywords) {
        if (visibleText.includes(kw)) {
          issues.push(makeIssue(
            'G9_SPOILER_LEAK',
            'REDLINE-07',
            'meta.spoilerKeywords',
            `实验初始界面可见文本提前泄露核心答案关键词 "${kw}"（违反教研红线 07：反答案前置）`,
            '移除初始界面任务描述、默认值或舞台标签中的结论剧透词，仅在完成探究后的总结/反馈中呈现'
          ));
        }
      }

      await page.close();
    } catch (err) {
      issues.push(makeIssue('G9_SPOILER_CRASH', 'G9', 'runtime', `反答案前置检测异常: ${err.message}`, '检查页面初始化脚本'));
    } finally {
      if (!sharedBrowser) await browser.close();
    }
  }

  // 2. 红线术语与科学单位规范扫描（教研红线 04 / 05 / 01）
  const allowSimReal = meta.allowSimulationDataTerms === true;
  const textFields = collectTextFields(content);
  for (const { field, text } of textFields) {
    if (!allowSimReal) {
      const mSim = text.match(SIM_AS_REAL_RE);
      if (mSim) {
        issues.push(makeIssue(
          'G9_SIMULATION_AS_REAL',
          'REDLINE-05',
          field,
          `文案出现 "${mSim[1]}"（违反教研红线 05：严禁将模拟结果冒充真实“实测数据/实测结果”）`,
          '改用“模拟记录”“观察记录”或“实验记录”；若确系真实采样实验请显式声明 meta.allowSimulationDataTerms: true'
        ));
      }
    }

    const mAbs = text.match(ABSOLUTE_CLAIM_RE);
    if (mAbs) {
      issues.push(makeIssue(
        'G9_ABSOLUTE_CLAIM',
        'REDLINE-04',
        field,
        `文案出现绝对化表述 "${mAbs[1]}"（违反教研红线 04：严禁将条件性科学规律绝对化）`,
        '补充前提条件并改为严谨的科学表述（如“在……条件下通常会……”）'
      ));
    }

    const mUnit = text.match(BAD_UNIT_ML_RE);
    if (mUnit) {
      issues.push(makeIssue(
        'G9_UNIT_FORMAT',
        'REDLINE-01',
        field,
        `科学单位写法不规范："${mUnit[1]}"（毫升标准法定符号应为 "mL"）`,
        '将小写 "ml" 修正为标准 "mL"（例如 "250 mL"）'
      ));
    }
  }

  // 3. AI / 写实素材科学性复核签署检查（教研红线 10）
  if (Array.isArray(content.equipmentAssets) && content.equipmentAssets.length > 0) {
    const sharedIndex = loadSharedManifestIndex();
    for (const ea of content.equipmentAssets) {
      if (!ea || typeof ea !== 'object') continue;
      let status = ea.reviewStatus;
      if (status === undefined && typeof ea.asset === 'string' && ea.asset.startsWith('@shared/')) {
        const entry = sharedIndex.get(ea.asset) || sharedIndex.get(ea.asset.slice('@shared/'.length));
        if (entry && typeof entry.reviewStatus === 'string') {
          status = entry.reviewStatus;
        }
      }
      if (status !== 'approved') {
        const label = ea.id || ea.asset || 'unknown';
        const statusDesc = status || '未复核';
        if (release) {
          issues.push(makeIssue(
            'G9_ASSET_UNREVIEWED',
            'REDLINE-10',
            `equipmentAssets:${label}`,
            `素材 "${ea.asset || label}" 复核状态为 "${statusDesc}"（违反教研红线 10：未经科学性复核的 AI/写实素材不得上线）`,
            '经学科教研核对形制与科学准确性后，在 content.json 或 shared-assets/manifest.json 标注 reviewStatus: "approved"'
          ));
        } else {
          advisories.push(`素材科学性待复核（红线10）：${label} (${ea.asset || '-'}) 当前状态=${statusDesc}（--release 模式将强制阻断）`);
        }
      }
    }
  }

  // 4. 四段式实验报告单完整性与反占位检查
  const summary = content.summary;
  if (summary && summary.mode === 'report') {
    const expName = isNonEmptyString(summary.experimentName) ? summary.experimentName : meta.title;
    const purpose = isNonEmptyString(summary.purpose) ? summary.purpose : summary.phenomenon;
    const conclusion = isNonEmptyString(summary.conclusion) ? summary.conclusion : summary.coreConclusion;

    const reportChecks = [
      ['summary.experimentName', '实验名称', expName],
      ['summary.purpose', '实验目的/现象', purpose],
      ['summary.conclusion', '实验结论', conclusion]
    ];
    for (const [field, label, val] of reportChecks) {
      if (!isNonEmptyString(val)) {
        issues.push(makeIssue('G9_REPORT_INCOMPLETE', 'G9-REPORT', field, `四段式实验报告单缺少必填项：${label}`, `补全 ${field}`));
      } else if (PLACEHOLDER_RE.test(val)) {
        issues.push(makeIssue('G9_REPORT_PLACEHOLDER', 'G9-REPORT', field, `四段式实验报告单 ${label} 含未替换占位文案: "${val.slice(0, 40)}"`, `替换为真实的科学${label}内容`));
      }
    }

    const notes = summary.notes;
    if (isNonEmptyString(notes)) {
      if (PLACEHOLDER_RE.test(notes)) {
        issues.push(makeIssue('G9_REPORT_PLACEHOLDER', 'G9-REPORT', 'summary.notes', `四段式实验报告单注意事项含占位文案: "${notes.slice(0, 40)}"`, '替换为具体的实验规范与安全注意事项'));
      }
    } else if (Array.isArray(notes) && notes.length > 0 && notes.every(isNonEmptyString)) {
      notes.forEach((item, idx) => {
        if (PLACEHOLDER_RE.test(item)) {
          issues.push(makeIssue('G9_REPORT_PLACEHOLDER', 'G9-REPORT', `summary.notes[${idx}]`, `注意事项第 ${idx + 1} 条含占位文案: "${item.slice(0, 40)}"`, '替换为具体注意事项'));
        }
      });
    } else {
      issues.push(makeIssue('G9_REPORT_INCOMPLETE', 'G9-REPORT', 'summary.notes', '四段式实验报告单缺少有效的注意事项 notes', '补充非空字符串或字符串数组形式的注意事项'));
    }
  }

  return {
    gate: 'G9-教研合规与口径',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0
      ? (advisories.length > 0
        ? `教研红线与口径校验通过（另有 ${advisories.length} 项素材待复核提醒，--release 模式强拦）`
        : '教研红线、反答案前置、术语单位与报告单口径全部通过')
      : `发现 ${issues.length} 项教研合规/口径违规`,
    issues,
    advisories
  };
}

if (process.argv[1] && process.argv[1].endsWith('g9-pedagogical-compliance.mjs')) {
  const asJson = process.argv.includes('--json');
  const release = process.argv.includes('--release');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g9-pedagogical-compliance.mjs <实验ID或dist/index.html> [--release] [--json]');
    process.exit(2);
  }
  const res = await runG9(htmlPath, null, { release });
  printGateResult(res, asJson);
  if (!asJson && Array.isArray(res.advisories) && res.advisories.length) {
    for (const adv of res.advisories) {
      console.log(`  ! [ADVISORY] ${adv}`);
    }
  }
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
