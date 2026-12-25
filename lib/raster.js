import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

// Compact 5x7 pixel font. Only the glyphs needed for QA sheet labels are kept.
const GLYPHS = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00110', '00110'],
  ',': ['00000', '00000', '00000', '00000', '00110', '00100', '01000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '%': ['11001', '11011', '00010', '00100', '01000', '11011', '10011'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
};

const BG = [17, 24, 39, 255];
const PANEL = [255, 255, 255, 255];
const TEXT = [229, 231, 235, 255];
const HEAD = [147, 197, 253, 255];
const WARN = [252, 165, 165, 255];

function fail(message) {
  throw new Error(message);
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function makePng(width, height, color = BG) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    fail(`无效的图片尺寸：${width}×${height}`);
  }
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data[i * 4] = color[0];
    png.data[i * 4 + 1] = color[1];
    png.data[i * 4 + 2] = color[2];
    png.data[i * 4 + 3] = color[3];
  }
  return png;
}

export function fillRect(png, x, y, width, height, color) {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(png.width, Math.round(x + width));
  const y1 = Math.min(png.height, Math.round(y + height));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * png.width + xx) * 4;
      png.data[i] = color[0];
      png.data[i + 1] = color[1];
      png.data[i + 2] = color[2];
      png.data[i + 3] = color[3];
    }
  }
}

function normalizeGlyphText(text) {
  return String(text).toUpperCase().replace(/[^\x20-\x7E]/g, '?');
}

export function textWidth(text, scale = 2) {
  const normalized = normalizeGlyphText(text);
  return Math.max(0, normalized.length * (5 * scale) + Math.max(0, normalized.length - 1) * scale);
}

export function drawText(png, text, x, y, color = TEXT, scale = 2) {
  const normalized = normalizeGlyphText(text);
  let cursor = x;
  for (const char of normalized) {
    const rows = GLYPHS[char] || GLYPHS['?'];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (rows[row][col] !== '1') continue;
        fillRect(png, cursor + col * scale, y + row * scale, scale, scale, color);
      }
    }
    cursor += (5 + 1) * scale;
  }
}

function drawTextFit(png, text, x, y, maxWidth, color = TEXT) {
  const scale = textWidth(text, 2) <= maxWidth ? 2 : 1;
  drawText(png, text, x, y, color, scale);
}

export function readPng(filePath) {
  const absolute = path.resolve(filePath);
  let raw;
  try {
    raw = fs.readFileSync(absolute);
  } catch {
    fail(`找不到 PNG：${absolute}`);
  }
  try {
    return PNG.sync.read(raw);
  } catch (error) {
    fail(`无法读取 PNG ${absolute}：${error.message}`);
  }
}

export function flattenOnColor(png, color = [255, 255, 255]) {
  const [backgroundR, backgroundG, backgroundB] = color;
  const out = new PNG({ width: png.width, height: png.height });
  for (let i = 0; i < png.width * png.height; i++) {
    const a = png.data[i * 4 + 3] / 255;
    out.data[i * 4] = Math.round(png.data[i * 4] * a + backgroundR * (1 - a));
    out.data[i * 4 + 1] = Math.round(png.data[i * 4 + 1] * a + backgroundG * (1 - a));
    out.data[i * 4 + 2] = Math.round(png.data[i * 4 + 2] * a + backgroundB * (1 - a));
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

export function flattenOnWhite(png) {
  return flattenOnColor(png, [255, 255, 255]);
}

export function loadFlattenedPng(filePath) {
  return flattenOnWhite(readPng(filePath));
}

export function resizeBilinear(src, width, height) {
  const out = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    const sy = ((y + 0.5) * src.height) / height - 0.5;
    const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < width; x++) {
      const sx = ((x + 0.5) * src.width) / width - 0.5;
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, sx - x0));
      for (let c = 0; c < 3; c++) {
        const p00 = src.data[(y0 * src.width + x0) * 4 + c];
        const p10 = src.data[(y0 * src.width + x1) * 4 + c];
        const p01 = src.data[(y1 * src.width + x0) * 4 + c];
        const p11 = src.data[(y1 * src.width + x1) * 4 + c];
        const top = p00 + (p10 - p00) * wx;
        const bottom = p01 + (p11 - p01) * wx;
        out.data[(y * width + x) * 4 + c] = clampByte(top + (bottom - top) * wy);
      }
      out.data[(y * width + x) * 4 + 3] = 255;
    }
  }
  return out;
}

export function blit(dst, src, x, y) {
  for (let sy = 0; sy < src.height; sy++) {
    const dy = y + sy;
    if (dy < 0 || dy >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = x + sx;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (dy * dst.width + dx) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
}

export function writePng(filePath, png) {
  const absolute = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, PNG.sync.write(png));
  return absolute;
}

function ensureOutputPng(output) {
  if (typeof output !== 'string' || output.trim() === '') fail('需要 output（PNG 输出路径）');
  const absolute = path.resolve(output);
  if (path.extname(absolute).toLowerCase() !== '.png') fail(`output 必须是 .png 文件：${absolute}`);
  return absolute;
}

function ensureOutputWritable(output, overwrite) {
  if (fs.existsSync(output) && overwrite !== true) {
    fail(`output 已存在，不会覆盖：${output}。传 overwrite: true，或换个文件名。`);
  }
}

function defaultLabel(filePath, index) {
  const match = path.basename(filePath).match(/^(\d+)[-_.]/);
  return match ? `F${match[1]}` : `F${index + 1}`;
}

export function buildContactSheet(args) {
  if (!args || typeof args !== 'object') fail('缺少工具参数');
  const { paths, output, labels, overwrite = false } = args;
  if (!Array.isArray(paths) || paths.length === 0) fail('paths 必须是非空的 PNG 路径数组。');
  if (paths.length > 64) fail('单张 contact sheet 最多放 64 帧；超过请分批。');
  const columns = args.columns === undefined ? Math.min(4, paths.length) : args.columns;
  const tileWidth = args.tileWidth === undefined ? 320 : args.tileWidth;
  if (!Number.isInteger(columns) || columns < 1 || columns > 12) fail('columns 必须是 1–12 的整数。');
  if (!Number.isInteger(tileWidth) || tileWidth < 96 || tileWidth > 1024) fail('tileWidth 必须是 96–1024 的整数。');
  if (labels !== undefined && (!Array.isArray(labels) || labels.length !== paths.length)) {
    fail('labels 的长度必须与 paths 一致。');
  }
  const outPath = ensureOutputPng(output);
  ensureOutputWritable(outPath, overwrite);
  const loaded = paths.map((item) => loadFlattenedPng(item));
  const scaledHeights = loaded.map((img) => Math.round((img.height * tileWidth) / img.width));
  const tileHeight = Math.max(...scaledHeights);
  const labelHeight = 26;
  const margin = 16;
  const gap = 12;
  const rows = Math.ceil(paths.length / columns);
  const width = margin * 2 + columns * tileWidth + (columns - 1) * gap;
  const height = margin * 2 + rows * (labelHeight + tileHeight) + (rows - 1) * gap;
  if (width > 10000 || height > 20000) fail(`contact sheet 过大（${width}×${height}）；请减小 tileWidth 或分批。`);

  const sheet = makePng(width, height);
  const frameLabels = paths.map((item, index) => {
    const value = labels?.[index] ?? defaultLabel(item, index);
    return String(value).slice(0, 48);
  });
  for (let i = 0; i < loaded.length; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x = margin + col * (tileWidth + gap);
    const y = margin + row * (labelHeight + tileHeight + gap);
    drawTextFit(sheet, frameLabels[i], x + 1, y + 2, tileWidth - 2, HEAD);
    fillRect(sheet, x, y + labelHeight, tileWidth, tileHeight, PANEL);
    const resized = resizeBilinear(loaded[i], tileWidth, scaledHeights[i]);
    blit(sheet, resized, x, y + labelHeight + Math.floor((tileHeight - scaledHeights[i]) / 2));
  }
  writePng(outPath, sheet);
  return {
    kind: 'contact-sheet',
    output: outPath,
    width,
    height,
    count: loaded.length,
    columns,
    rows,
    tileWidth,
    tileHeight,
    labels: frameLabels,
    frames: loaded.map((img, index) => ({
      path: path.resolve(paths[index]),
      label: frameLabels[index],
      width: img.width,
      height: img.height,
    })),
  };
}

function comparePair(referencePng, currentPng, tolerance) {
  if (referencePng.width !== currentPng.width || referencePng.height !== currentPng.height) {
    return {
      ok: false,
      error: 'dimension-mismatch',
      size: { reference: [referencePng.width, referencePng.height], current: [currentPng.width, currentPng.height] },
      diff: null,
    };
  }
  const width = referencePng.width;
  const height = referencePng.height;
  const diff = new PNG({ width, height });
  let sumAbs = 0;
  let sumSquares = 0;
  let changedPixels = 0;
  let peakDiff = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = referencePng.data[i], g = referencePng.data[i + 1], b = referencePng.data[i + 2];
      const rr = currentPng.data[i], gg = currentPng.data[i + 1], bb = currentPng.data[i + 2];
      const dr = Math.abs(r - rr), dg = Math.abs(g - gg), db = Math.abs(b - bb);
      const d = Math.max(dr, dg, db);
      sumAbs += dr + dg + db;
      sumSquares += dr * dr + dg * dg + db * db;
      if (d > peakDiff) peakDiff = d;
      if (d > tolerance) {
        changedPixels++;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        diff.data[i] = 220; diff.data[i + 1] = 38; diff.data[i + 2] = 38; diff.data[i + 3] = 255;
      } else {
        const gray = 240 - Math.min(90, Math.round(d * 1.5));
        diff.data[i] = gray; diff.data[i + 1] = gray; diff.data[i + 2] = gray; diff.data[i + 3] = 255;
      }
    }
  }
  const totalPixels = width * height;
  return {
    ok: true,
    width,
    height,
    diff,
    metrics: {
      tolerance,
      mae: sumAbs / (totalPixels * 3),
      rmse: Math.sqrt(sumSquares / (totalPixels * 3)),
      peakChannelDiff: peakDiff,
      changedPixels,
      changedPercent: (changedPixels / totalPixels) * 100,
      changedBoundingBox: changedPixels > 0 ? { left, top, right, bottom } : null,
      identical: changedPixels === 0 && peakDiff === 0,
    },
  };
}

export function buildCompareSheet(args) {
  if (!args || typeof args !== 'object') fail('缺少工具参数');
  const { pairs, output, overwrite = false } = args;
  if (!Array.isArray(pairs) || pairs.length === 0) fail('pairs 必须是非空数组，每项 { reference, current, label? }。');
  if (pairs.length > 48) fail('一次最多比较 48 对帧；超过请分批。');
  const tolerance = args.tolerance === undefined ? 8 : args.tolerance;
  const tileWidth = args.tileWidth === undefined ? 240 : args.tileWidth;
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) fail('tolerance 必须是 0–255 的整数。');
  if (!Number.isInteger(tileWidth) || tileWidth < 96 || tileWidth > 1024) fail('tileWidth 必须是 96–1024 的整数。');
  const outPath = ensureOutputPng(output);
  const reportPath = outPath.replace(/\.png$/i, '.metrics.json');
  ensureOutputWritable(outPath, overwrite);
  if (fs.existsSync(reportPath) && overwrite !== true) fail(`report 文件已存在，不会覆盖：${reportPath}`);

  const loadedPairs = pairs.map((pair, index) => {
    if (!pair || typeof pair !== 'object' || typeof pair.reference !== 'string' || typeof pair.current !== 'string') {
      fail(`pairs[${index}] 需要字符串 reference 和 current。`);
    }
    const referencePath = path.resolve(pair.reference);
    const currentPath = path.resolve(pair.current);
    const reference = loadFlattenedPng(pair.reference);
    const current = loadFlattenedPng(pair.current);
    const compared = comparePair(reference, current, tolerance);
    return {
      index,
      label: String(pair.label ?? defaultLabel(referencePath, index)).slice(0, 48),
      referencePath,
      currentPath,
      reference,
      current,
      ...compared,
    };
  });

  const allPngs = loadedPairs.flatMap((p) => [p.reference, p.current, ...(p.diff ? [p.diff] : [])]);
  const tileHeight = Math.max(...allPngs.map((img) => Math.round((img.height * tileWidth) / img.width)));
  const margin = 16;
  const gap = 12;
  const headerHeight = 30;
  const rowLabelHeight = 24;
  const rowHeight = rowLabelHeight + tileHeight + gap;
  const width = margin * 2 + tileWidth * 3 + gap * 2;
  const height = margin * 2 + headerHeight + loadedPairs.length * rowHeight - gap;
  if (width > 10000 || height > 30000) fail(`comparison sheet 过大（${width}×${height}）；请减小 tileWidth 或分批。`);
  const sheet = makePng(width, height);
  const colX = [margin, margin + tileWidth + gap, margin + (tileWidth + gap) * 2];
  drawText(sheet, 'REFERENCE', colX[0], margin, HEAD, 2);
  drawText(sheet, 'CURRENT', colX[1], margin, HEAD, 2);
  drawText(sheet, 'DIFFERENCE', colX[2], margin, HEAD, 2);

  const results = loadedPairs.map((pair, row) => {
    const y = margin + headerHeight + row * rowHeight;
    const summary = pair.ok
      ? `${pair.label}  MAE ${pair.metrics.mae.toFixed(3)}  CHANGED ${pair.metrics.changedPixels} PX (${pair.metrics.changedPercent.toFixed(2)}%)`
      : `${pair.label}  SIZE MISMATCH  REF ${pair.size.reference[0]}X${pair.size.reference[1]}  CURRENT ${pair.size.current[0]}X${pair.size.current[1]}`;
    drawTextFit(sheet, summary, margin, y + 1, width - margin * 2, pair.ok ? TEXT : WARN);
    const tileY = y + rowLabelHeight;
    for (const [col, img, isPlaceholder] of [
      [0, pair.reference, false],
      [1, pair.current, false],
      [2, pair.diff, !pair.ok],
    ]) {
      fillRect(sheet, colX[col], tileY, tileWidth, tileHeight, isPlaceholder ? [31, 41, 55, 255] : PANEL);
      if (isPlaceholder) {
        drawTextFit(sheet, 'SIZE MISMATCH', colX[col] + 10, tileY + tileHeight / 2 - 8, tileWidth - 20, WARN);
        continue;
      }
      const scaledHeight = Math.round((img.height * tileWidth) / img.width);
      const resized = resizeBilinear(img, tileWidth, scaledHeight);
      blit(sheet, resized, colX[col], tileY + Math.floor((tileHeight - scaledHeight) / 2));
    }
    return {
      index: pair.index,
      label: pair.label,
      reference: pair.referencePath,
      current: pair.currentPath,
      ok: pair.ok,
      error: pair.ok ? null : pair.error,
      size: pair.ok ? { width: pair.width, height: pair.height } : pair.size,
      metrics: pair.ok ? pair.metrics : null,
    };
  });

  const valid = results.filter((pair) => pair.ok);
  const avg = (values) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);
  const summary = {
    pairCount: results.length,
    allWithinTolerance: results.every((pair) => pair.ok && pair.metrics.changedPixels === 0),
    sizeMismatchCount: results.filter((pair) => !pair.ok).length,
    maxMae: valid.length ? Math.max(...valid.map((pair) => pair.metrics.mae)) : null,
    maxChangedPercent: valid.length ? Math.max(...valid.map((pair) => pair.metrics.changedPercent)) : null,
    averageMae: avg(valid.map((pair) => pair.metrics.mae)),
  };

  writePng(outPath, sheet);
  const report = { kind: 'frame-comparison', tolerance, tileWidth, sheet: { width, height }, summary, pairs: results };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return {
    ...report,
    output: outPath,
    reportPath,
  };
}
