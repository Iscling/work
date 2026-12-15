#!/usr/bin/env node
/**
 * 跨平台素材科学复核拼图板启动器（自动探测 Windows python / py -3 与 macOS/Linux python3）
 * 用法：
 *   npm run review-assets -- <experiment-id> [--out <output.png>]
 */
import { resolve } from 'path';
import { spawnSync } from 'child_process';
import { platform } from 'os';
import { ROOT_DIR, detectPython3 } from './lib/common.mjs';

const py = detectPython3();
if (!py) {
  const installCmd = platform() === 'win32'
    ? 'winget install Python.Python.3.12  # 然后执行 python -m pip install pillow'
    : platform() === 'darwin'
      ? 'brew install python3 && python3 -m pip install pillow'
      : 'sudo apt-get update && sudo apt-get install -y python3 python3-pip && python3 -m pip install pillow';
  console.error('[环境未就绪] 未检测到 Python 3，无法生成红线 10 素材复核拼图板。');
  console.error('请先安装 Python 3 与 Pillow（或运行 npm run doctor 检查全套环境）：');
  console.error(`  ${installCmd}`);
  process.exit(2);
}

const scriptPath = resolve(ROOT_DIR, 'tools', 'make-asset-review-sheet.py');
const res = spawnSync(py.bin, [...py.prefixArgs, scriptPath, ...process.argv.slice(2)], {
  stdio: 'inherit'
});
if (res.error) {
  console.error('[执行失败]', res.error.message);
  process.exit(2);
}
process.exit(typeof res.status === 'number' ? res.status : 1);
