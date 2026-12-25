import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { buildContactSheet, buildCompareSheet, flattenOnColor } from '../lib/raster.js';

function solidPng(width, height, rgba) {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data[i * 4] = rgba[0];
    png.data[i * 4 + 1] = rgba[1];
    png.data[i * 4 + 2] = rgba[2];
    png.data[i * 4 + 3] = rgba[3];
  }
  return png;
}

function setPixel(png, x, y, rgba) {
  const i = (y * png.width + x) * 4;
  png.data[i] = rgba[0];
  png.data[i + 1] = rgba[1];
  png.data[i + 2] = rgba[2];
  png.data[i + 3] = rgba[3];
}

function save(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
}

test('an_contact_sheet builds a labeled PNG grid and refuses accidental overwrite', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-animate-kit-sheet-'));
  try {
    const framePaths = [];
    for (const [frame, color] of [[1, [200, 40, 40, 255]], [5, [40, 160, 80, 255]], [9, [40, 80, 200, 255]]]) {
      const file = path.join(tmp, 'in', `${frame}-sample.png`);
      save(file, solidPng(40, 20, color));
      framePaths.push(file);
    }
    const output = path.join(tmp, 'out', 'sheet.png');
    const result = buildContactSheet({ paths: framePaths, output, columns: 2, tileWidth: 96 });
    assert.equal(result.kind, 'contact-sheet');
    assert.equal(result.count, 3);
    assert.equal(result.columns, 2);
    assert.equal(result.rows, 2);
    assert.equal(result.width, 236);
    assert.equal(result.height, 192);
    assert.deepEqual(result.labels, ['F1', 'F5', 'F9']);
    const sheet = PNG.sync.read(fs.readFileSync(output));
    assert.equal(sheet.width, result.width);
    assert.equal(sheet.height, result.height);

    assert.throws(
      () => buildContactSheet({ paths: framePaths, output, columns: 2, tileWidth: 96 }),
      /output 已存在/,
    );
    const overwritten = buildContactSheet({ paths: framePaths, output, columns: 2, tileWidth: 96, overwrite: true });
    assert.equal(overwritten.count, 3);
    assert.throws(
      () => buildContactSheet({ paths: framePaths, output: path.join(tmp, 'bad.png'), columns: 2, labels: ['only one'] }),
      /labels 的长度/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('an_compare_frames reports MAE, changed pixels, bbox, sheet and report', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-animate-kit-compare-'));
  try {
    const reference = solidPng(10, 10, [30, 60, 90, 255]);
    const current = solidPng(10, 10, [30, 60, 90, 255]);
    setPixel(current, 0, 0, [45, 60, 90, 255]); // diff 15 > tolerance 8
    setPixel(current, 1, 1, [38, 60, 90, 255]); // diff 8: not changed at tolerance 8
    const referencePath = path.join(tmp, 'ref', '5-reference.png');
    const currentPath = path.join(tmp, 'cur', '5-current.png');
    save(referencePath, reference);
    save(currentPath, current);

    const output = path.join(tmp, 'compare.png');
    const result = buildCompareSheet({
      pairs: [{ reference: referencePath, current: currentPath, label: 'F5' }],
      output,
      tolerance: 8,
      tileWidth: 96,
    });
    const pair = result.pairs[0];
    assert.equal(pair.ok, true);
    assert.equal(pair.metrics.changedPixels, 1);
    assert.equal(pair.metrics.changedPercent, 1);
    assert.equal(pair.metrics.peakChannelDiff, 15);
    assert.deepEqual(pair.metrics.changedBoundingBox, { left: 0, top: 0, right: 0, bottom: 0 });
    assert.ok(Math.abs(pair.metrics.mae - 23 / 300) < 1e-12);
    assert.ok(Math.abs(pair.metrics.rmse - Math.sqrt(289 / 300)) < 1e-12);
    assert.equal(result.summary.allWithinTolerance, false);
    assert.equal(fs.existsSync(output), true);
    assert.equal(fs.existsSync(result.reportPath), true);
    assert.equal(JSON.parse(fs.readFileSync(result.reportPath, 'utf8')).pairs[0].metrics.changedPixels, 1);
    assert.equal(PNG.sync.read(fs.readFileSync(output)).width, 16 * 2 + 96 * 3 + 12 * 2);

    assert.throws(
      () => buildCompareSheet({ pairs: [{ reference: referencePath, current: currentPath }], output, tolerance: 8 }),
      /output 已存在/,
    );

    const tighter = buildCompareSheet({
      pairs: [{ reference: referencePath, current: currentPath, label: 'F5' }],
      output: path.join(tmp, 'compare-tight.png'),
      tolerance: 0,
      tileWidth: 96,
    });
    assert.equal(tighter.pairs[0].metrics.changedPixels, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('alpha is flattened to white and dimension mismatches are reported without aborting the batch', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-animate-kit-compare-edge-'));
  try {
    const transparent = solidPng(4, 4, [0, 0, 0, 0]);
    const white = solidPng(4, 4, [255, 255, 255, 255]);
    const small = solidPng(2, 2, [0, 0, 0, 255]);
    const paths = {
      transparent: path.join(tmp, 'transparent.png'),
      white: path.join(tmp, 'white.png'),
      small: path.join(tmp, 'small.png'),
    };
    save(paths.transparent, transparent);
    save(paths.white, white);
    save(paths.small, small);
    const result = buildCompareSheet({
      pairs: [
        { reference: paths.transparent, current: paths.white, label: 'alpha' },
        { reference: paths.small, current: paths.white, label: 'size' },
      ],
      output: path.join(tmp, 'edge.png'),
      tileWidth: 96,
    });
    assert.equal(result.pairs[0].ok, true);
    assert.equal(result.pairs[0].metrics.changedPixels, 0);
    assert.equal(result.pairs[0].metrics.identical, true);
    assert.equal(result.pairs[1].ok, false);
    assert.equal(result.pairs[1].error, 'dimension-mismatch');
    assert.equal(result.summary.sizeMismatchCount, 1);
    assert.equal(result.summary.allWithinTolerance, false);
    assert.equal(fs.existsSync(result.reportPath), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('flattenOnColor composites transparent capture pixels on the configured stage background', () => {
  const transparent = solidPng(2, 2, [0, 0, 0, 0]);
  const cream = flattenOnColor(transparent, [245, 241, 228]);
  assert.equal(cream.data[3], 255);
  assert.deepEqual([...cream.data.subarray(0, 3)], [245, 241, 228]);

  setPixel(transparent, 0, 0, [255, 0, 0, 128]);
  const half = flattenOnColor(transparent, [245, 241, 228]);
  const alpha = 128 / 255;
  assert.deepEqual([...half.data.subarray(0, 3)], [
    Math.round(255 * alpha + 245 * (1 - alpha)),
    Math.round(241 * (1 - alpha)),
    Math.round(228 * (1 - alpha)),
  ]);
});
