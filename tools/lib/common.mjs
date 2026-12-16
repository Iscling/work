import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { pathToFileURL, fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { spawnSync } from 'child_process';
import { platform } from 'os';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = resolve(HERE, '..', '..');

export const WORKFLOW_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, 'package.json'), 'utf8'));
    return String(pkg.version || '1.3.4');
  } catch (e) {
    return '1.3.4';
  }
})();

export function toFileUrl(filePath) {
  return pathToFileURL(resolve(filePath)).href;
}

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function sha256Text(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * 保留行号的注释剥离工具（防止注释中示例标签/语法/emoji 造成误报或漏报）
 */
function blankKeepLines(match) {
  return match.replace(/[^\n]/g, ' ');
}

export function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, blankKeepLines);
}

export function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, blankKeepLines);
}

export function stripJsComments(js) {
  // 跳过字符串与模板字面量，仅替换 // 和 /* */ 注释为空格并保持行号不变
  let out = '';
  let i = 0;
  const len = js.length;
  let state = 'code'; // code | sq | dq | tpl | line | block
  while (i < len) {
    const ch = js[i];
    const next = i + 1 < len ? js[i + 1] : '';
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        out += '  ';
        i += 2;
        state = 'line';
      } else if (ch === '/' && next === '*') {
        out += '  ';
        i += 2;
        state = 'block';
      } else if (ch === '\'') {
        out += ch;
        i++;
        state = 'sq';
      } else if (ch === '"') {
        out += ch;
        i++;
        state = 'dq';
      } else if (ch === '`') {
        out += ch;
        i++;
        state = 'tpl';
      } else {
        out += ch;
        i++;
      }
    } else if (state === 'line') {
      if (ch === '\n') {
        out += '\n';
        state = 'code';
      } else {
        out += ' ';
      }
      i++;
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        out += '  ';
        i += 2;
        state = 'code';
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i++;
      }
    } else if (state === 'sq') {
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
      } else {
        out += ch;
        i++;
        if (ch === '\'') state = 'code';
      }
    } else if (state === 'dq') {
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
      } else {
        out += ch;
        i++;
        if (ch === '"') state = 'code';
      }
    } else if (state === 'tpl') {
      if (ch === '\\' && i + 1 < len) {
        out += ch + next;
        i += 2;
      } else {
        out += ch;
        i++;
        if (ch === '`') state = 'code';
      }
    }
  }
  return out;
}

/**
 * 提取构建产物 HTML 中所有内联 <style> 与 <script> 块，并换算为整份 HTML 起始行号
 */
export function extractInlineBlocks(html) {
  const styles = [];
  const scripts = [];

  const styleRe = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = styleRe.exec(html)) !== null) {
    const startLine = html.slice(0, m.index).split('\n').length;
    const idMatch = m[1].match(/\bid\s*=\s*["']([^"']+)["']/i);
    styles.push({
      id: idMatch ? idMatch[1] : `style@${startLine}`,
      attrs: m[1],
      content: m[2],
      startLine
    });
  }

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1];
    if (/\btype\s*=\s*["']application\/json["']/i.test(attrs)) continue;
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const startLine = html.slice(0, m.index).split('\n').length;
    const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    scripts.push({
      id: idMatch ? idMatch[1] : `script@${startLine}`,
      attrs,
      content: m[2],
      startLine
    });
  }

  return { styles, scripts };
}

export function makeIssue(code, ruleId, field, message, fix) {
  return { code, ruleId, field, message, fix };
}

export function printGateResult(result, asJson) {
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const badge = result.status === 'PASS' ? 'PASS'
    : result.status === 'UNVERIFIED' ? 'UNVERIFIED'
    : result.status === 'REPORT_ONLY' ? 'REPORT'
    : 'FAIL';
  console.log(`[${result.gate}] ${badge}${result.summary ? ' - ' + result.summary : ''}`);
  if (Array.isArray(result.issues) && result.issues.length) {
    for (const iss of result.issues) {
      console.log(`  - [${iss.code || iss.ruleId}] (${iss.field || '-'}) ${iss.message}${iss.fix ? ' -> ' + iss.fix : ''}`);
    }
  }
}

export async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch (e) {}
  if (process.env.PLAYWRIGHT_PKG) {
    try {
      return await import(process.env.PLAYWRIGHT_PKG);
    } catch (e) {}
  }
  return null;
}

export function assertMinNodeVersion(minMajor = 18, minMinor = 17) {
  const m = String(process.versions.node || '').match(/^(\d+)\.(\d+)/);
  const major = m ? Number(m[1]) : 0;
  const minor = m ? Number(m[2]) : 0;
  if (major < minMajor || (major === minMajor && minor < minMinor)) {
    console.error(`[环境未就绪] 当前 Node.js 版本为 v${process.versions.node}，工作流要求 >= v${minMajor}.${minMinor}.0。`);
    console.error('请升级 Node.js（如 nvm install 20 && nvm use 20，或运行 npm run doctor 查看全部环境状态）。');
    process.exit(2);
  }
}

export function resolveDistHtml(targetArg) {
  if (!targetArg) return null;
  const p = resolve(targetArg);
  if (existsSync(p) && p.endsWith('.html')) return p;
  if (existsSync(resolve(p, 'index.html'))) return resolve(p, 'index.html');
  const distPath = resolve(ROOT_DIR, 'dist', targetArg, 'index.html');
  if (existsSync(distPath)) return distPath;
  return null;
}

/**
 * 跨平台 Python 3 可执行命令候选列表（Windows 优先 python / py -3，规避商店占位 python3.exe 误触发）
 */
export function getPythonCandidates(osPlatform = platform()) {
  if (osPlatform === 'win32') {
    return [
      { bin: 'python', prefixArgs: [] },
      { bin: 'py', prefixArgs: ['-3'] },
      { bin: 'python3', prefixArgs: [] }
    ];
  }
  return [{ bin: 'python3', prefixArgs: [] }];
}

/**
 * 探测当前机器可用的 Python 3 解释器（返回 { bin, prefixArgs, version } 或 null）
 */
export function detectPython3(osPlatform = platform()) {
  for (const cand of getPythonCandidates(osPlatform)) {
    const res = spawnSync(cand.bin, [...cand.prefixArgs, '--version'], { encoding: 'utf8', timeout: 5000 });
    if (!res.error && res.status === 0) {
      const text = (res.stdout || res.stderr || '').trim();
      if (/Python\s+3\./i.test(text)) {
        return { bin: cand.bin, prefixArgs: cand.prefixArgs, version: text };
      }
    }
  }
  return null;
}
