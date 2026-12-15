import { deflateRawSync, inflateRawSync } from 'zlib';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join, posix } from 'path';

// 固定 DOS 时间戳（1980-01-01 00:00:00），确保相同输入二次打包产出的 .zip 字节级 100% 确定性一致
const FIXED_DOS_TIME = 0x0000;
const FIXED_DOS_DATE = 0x0021;
const UTF8_FLAG = 0x0800;
const UNIX_FILE_ATTR = (0o100644 << 16) >>> 0;

// 标准 IEEE 802.3 CRC-32 查找表
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function normalizeEntryName(name) {
  const norm = String(name || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..') || norm.endsWith('/')) {
    throw new Error(`非法 ZIP 条目路径: "${name}"`);
  }
  return norm;
}

/**
 * 确定性构建标准 PKZIP（STORE / DEFLATE）内存缓冲，零外部依赖，跨平台通用
 * @param {Array<{name: string, data: Buffer|string}>} entries
 */
export function createZipBuffer(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('ZIP 条目列表不能为空');
  }

  const normalized = entries
    .map((e) => ({
      name: normalizeEntryName(e.name),
      data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8')
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const seen = new Set();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of normalized) {
    if (seen.has(entry.name)) {
      throw new Error(`ZIP 存在重复条目: ${entry.name}`);
    }
    seen.add(entry.name);

    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const checksum = crc32(raw);

    const deflated = deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : raw;

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(UTF8_FLAG, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(FIXED_DOS_TIME, 10);
    lfh.writeUInt16LE(FIXED_DOS_DATE, 12);
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localChunks.push(lfh, nameBuf, payload);

    // Central Directory File Header (46 bytes + name)
    const cdfh = Buffer.alloc(46);
    cdfh.writeUInt32LE(0x02014b50, 0);
    cdfh.writeUInt16LE(0x0314, 4);
    cdfh.writeUInt16LE(20, 6);
    cdfh.writeUInt16LE(UTF8_FLAG, 8);
    cdfh.writeUInt16LE(method, 10);
    cdfh.writeUInt16LE(FIXED_DOS_TIME, 12);
    cdfh.writeUInt16LE(FIXED_DOS_DATE, 14);
    cdfh.writeUInt32LE(checksum, 16);
    cdfh.writeUInt32LE(payload.length, 20);
    cdfh.writeUInt32LE(raw.length, 24);
    cdfh.writeUInt16LE(nameBuf.length, 28);
    cdfh.writeUInt16LE(0, 30);
    cdfh.writeUInt16LE(0, 32);
    cdfh.writeUInt16LE(0, 34);
    cdfh.writeUInt16LE(0, 36);
    cdfh.writeUInt32LE(UNIX_FILE_ATTR, 38);
    cdfh.writeUInt32LE(offset, 42);

    centralChunks.push(cdfh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(normalized.length, 8);
  eocd.writeUInt16LE(normalized.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

/**
 * 完整解析并校验 PKZIP 文件（中央目录 + 本地头 + 解压 + CRC-32 与解压长度）
 * @param {Buffer} buf
 * @returns {Map<string, {name: string, method: number, compressedSize: number, uncompressedSize: number, crc32: number, data: Buffer}>}
 */
export function readZipBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('ZIP 文件过短或非有效缓冲区');
  }

  // 从末尾向前查找 EOCD (0x06054b50)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let p = buf.length - 22; p >= minPos; p--) {
    if (buf.readUInt32LE(p) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(p + 20);
      if (p + 22 + commentLen === buf.length) {
        eocdPos = p;
        break;
      }
    }
  }
  if (eocdPos < 0) {
    throw new Error('未找到有效的 ZIP 中央目录结束记录 (EOCD)');
  }

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);

  if (cdOffset + cdSize > eocdPos) {
    throw new Error('ZIP 中央目录偏移或大小越界');
  }

  const entries = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > cdOffset + cdSize) {
      throw new Error(`ZIP 中央目录条目 #${i} 截断`);
    }
    if (buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error(`ZIP 中央目录条目 #${i} 魔数非法`);
    }

    const method = buf.readUInt16LE(ptr + 10);
    const expectedCrc = buf.readUInt32LE(ptr + 16);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);

    const nameStart = ptr + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error(`ZIP 中央目录条目 #${i} 元数据越界`);
    }
    const name = buf.toString('utf8', nameStart, nameEnd);
    ptr = nameEnd + extraLen + commentLen;

    if (entries.has(name)) {
      throw new Error(`ZIP 存在重复条目: ${name}`);
    }

    // 校验对应的 Local File Header
    if (localOffset + 30 > cdOffset) {
      throw new Error(`ZIP 本地文件头偏移越界: ${name}`);
    }
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`ZIP 本地文件头魔数非法: ${name}`);
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const lName = buf.toString('utf8', localOffset + 30, localOffset + 30 + lNameLen);
    if (lName !== name) {
      throw new Error(`ZIP 本地头与中央目录文件名不一致: ${lName} vs ${name}`);
    }

    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) {
      throw new Error(`ZIP 压缩数据体越界: ${name}`);
    }
    const compSlice = buf.subarray(dataStart, dataEnd);

    let data;
    if (method === 0) {
      data = Buffer.from(compSlice);
    } else if (method === 8) {
      data = inflateRawSync(compSlice);
    } else {
      throw new Error(`不支持的 ZIP 压缩算法 (${method}): ${name}`);
    }

    if (data.length !== uncompSize) {
      throw new Error(`ZIP 解压字节数不匹配 (${name}): 预期 ${uncompSize}, 实得 ${data.length}`);
    }
    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new Error(`ZIP CRC-32 校验失败 (${name}): 预期 0x${expectedCrc.toString(16)}, 实得 0x${actualCrc.toString(16)}`);
    }

    entries.set(name, {
      name,
      method,
      compressedSize: compSize,
      uncompressedSize: uncompSize,
      crc32: actualCrc,
      data
    });
  }

  return entries;
}

function collectAssetsFiles(assetsRoot, relPrefix = 'assets') {
  const out = [];
  if (!existsSync(assetsRoot)) return out;
  const names = readdirSync(assetsRoot).sort();
  for (const name of names) {
    if (name.startsWith('.') || name === 'Thumbs.db' || name.toLowerCase().endsWith('.zip')) continue;
    const full = join(assetsRoot, name);
    const st = statSync(full);
    const rel = posix.join(relPrefix, name);
    if (st.isDirectory()) {
      out.push(...collectAssetsFiles(full, rel));
    } else if (st.isFile()) {
      out.push({ name: rel, data: readFileSync(full) });
    }
  }
  return out;
}

/**
 * 将 dist/<id>/ 根目录平铺打包为 dist/<id>/<id>.zip
 * 包内结构：index.html 位于根目录（若存在外置 assets/ 则同级包含 assets/...）
 */
export function packDistDirectory(outDir, zipFileName) {
  const indexPath = join(outDir, 'index.html');
  if (!existsSync(indexPath)) {
    throw new Error(`打包失败，缺少入口文件: ${indexPath}`);
  }
  const entries = [{ name: 'index.html', data: readFileSync(indexPath) }];
  const assetsDir = join(outDir, 'assets');
  if (existsSync(assetsDir) && statSync(assetsDir).isDirectory()) {
    entries.push(...collectAssetsFiles(assetsDir, 'assets'));
  }

  const zipBuf = createZipBuffer(entries);
  const zipPath = join(outDir, zipFileName);
  writeFileSync(zipPath, zipBuf);
  return {
    zipPath,
    bytes: zipBuf.length,
    entryNames: entries.map((e) => e.name).sort()
  };
}
