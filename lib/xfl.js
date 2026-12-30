import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

const TAU = Math.PI * 2;

function fail(message) {
  throw new Error(message);
}

function localName(node) {
  return node.localName || String(node.nodeName || '').split(':').pop();
}

function isElement(node) {
  return Boolean(node) && node.nodeType === 1;
}

function childElements(node, name = null) {
  if (!node || !node.childNodes) return [];
  const out = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (isElement(child) && (!name || localName(child) === name)) out.push(child);
  }
  return out;
}

function firstChild(node, name) {
  return childElements(node, name)[0] || null;
}

function allElements(root, name) {
  return Array.from(root.getElementsByTagName('*')).filter((node) => localName(node) === name);
}

function numberAttr(node, name, fallback = null) {
  if (!node) return fallback;
  const raw = node.getAttribute(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function parseNumberList(raw, label) {
  if (typeof raw !== 'string' || raw.trim() === '') fail(`缺少 ${label}`);
  const values = raw.split(',').map((item) => Number(item.trim()));
  if (values.length === 0 || values.some((value) => !Number.isFinite(value))) {
    fail(`${label} 不是有效的数字数组`);
  }
  return values;
}

function toDegrees(radians) {
  return (radians * 180) / Math.PI;
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function formatNumber(value, digits) {
  return value.toFixed(digits);
}

function parseXflDocument(docPath) {
  const xml = fs.readFileSync(docPath, 'utf8');
  const problems = [];
  const parser = new DOMParser({
    onError(level, message) {
      if (level === 'error' || level === 'fatalError') problems.push(`${level}: ${message}`);
    },
  });
  let doc;
  try {
    doc = parser.parseFromString(xml, 'text/xml');
  } catch (error) {
    fail(`XFL 的 DOMDocument.xml 无法解析：${error.message}`);
  }
  if (problems.length || !doc || !doc.documentElement || localName(doc.documentElement) !== 'DOMDocument') {
    fail(`XFL 的 DOMDocument.xml 无效：${problems[0] || '根元素不是 DOMDocument'}`);
  }
  return {
    doc,
    sha256: crypto.createHash('sha256').update(xml).digest('hex'),
  };
}

/**
 * Accept an XFL folder, its DOMDocument.xml, or the top-level .xfl marker file.
 */
export function resolveXfl(input) {
  if (typeof input !== 'string' || input.trim() === '') fail('需要 XFL 路径');
  const absolute = path.resolve(input);
  let stat;
  try {
    stat = fs.statSync(absolute);
  } catch {
    fail(`找不到 XFL 路径：${absolute}`);
  }

  if (stat.isDirectory()) {
    const docPath = path.join(absolute, 'DOMDocument.xml');
    if (!fs.existsSync(docPath)) fail(`这个文件夹里没有 DOMDocument.xml：${absolute}`);
    return { folder: absolute, docPath };
  }

  if (stat.isFile()) {
    if (path.basename(absolute).toLowerCase() === 'domdocument.xml') {
      return { folder: path.dirname(absolute), docPath: absolute };
    }
    if (absolute.toLowerCase().endsWith('.xfl')) {
      const folder = path.dirname(absolute);
      const docPath = path.join(folder, 'DOMDocument.xml');
      if (fs.existsSync(docPath)) return { folder, docPath };
    }
  }

  fail(`不是可读取的未压缩 XFL：${absolute}。请从 Animate 2020 另存为未压缩 XFL（文件夹）。`);
}

function timelineElements(doc) {
  const root = doc.documentElement;
  const timelinesNode = firstChild(root, 'timelines');
  return timelinesNode ? childElements(timelinesNode, 'DOMTimeline') : [];
}

function layerElements(timeline) {
  const layersNode = firstChild(timeline, 'layers');
  return layersNode ? childElements(layersNode, 'DOMLayer') : [];
}

function framesOfLayer(layer) {
  const framesNode = firstChild(layer, 'frames');
  return framesNode ? childElements(framesNode, 'DOMFrame') : [];
}

function layerFrameCount(layer) {
  return framesOfLayer(layer).reduce((max, frame) => {
    const index = numberAttr(frame, 'index', 0);
    const duration = numberAttr(frame, 'duration', 1);
    return Math.max(max, index + duration);
  }, 0);
}

function instanceMapForFrame(frame) {
  const map = new Map();
  const elements = firstChild(frame, 'elements');
  if (!elements) return map;
  for (const instance of childElements(elements, 'DOMSymbolInstance')) {
    const referenceId = instance.getAttribute('referenceID');
    if (!referenceId) continue;
    map.set(referenceId, {
      libraryItemName: instance.getAttribute('libraryItemName') || null,
      instanceName: instance.getAttribute('name') || null,
    });
  }
  return map;
}

function describeConstraint(node) {
  if (node.getAttribute('rotationConstrained') !== 'true') return null;
  const min = numberAttr(node, 'rotationMin');
  const max = numberAttr(node, 'rotationMax');
  if (min === null || max === null) return null;
  return {
    minRad: min,
    maxRad: max,
    minDeg: round(toDegrees(min), 3),
    maxDeg: round(toDegrees(max), 3),
  };
}

function describeBoneNode(node, instanceMap, includeArrays) {
  const name = node.getAttribute('name') || '';
  const referenceId = node.getAttribute('referenceID') || '';
  const angle = parseNumberList(node.getAttribute('angleArray') || '', `${name}.angleArray`);
  const instance = instanceMap.get(referenceId) || {};
  const statesNode = firstChild(node, 'states');
  const states = childElements(statesNode, 'State').map((state) => ({
    duration: numberAttr(state, 'duration', 1),
    angleRad: numberAttr(state, 'angle', 0),
    angleDeg: round(toDegrees(numberAttr(state, 'angle', 0)), 3),
  }));
  const childrenNode = firstChild(node, 'childNodes');
  const children = childElements(childrenNode, 'ChildNode').map((child) =>
    describeBoneNode(child, instanceMap, includeArrays),
  );
  const info = {
    name,
    boneName: node.getAttribute('boneName') || null,
    referenceID: referenceId || null,
    instanceName: instance.instanceName || null,
    libraryItemName: instance.libraryItemName || null,
    sampleCount: angle.length,
    angleSamplesDeg: angle.map((value) => round(toDegrees(value), 2)),
    stateAnglesDeg: states.map((state) => state.angleDeg),
    sampleAnglesRad: angle,
    states,
    constraint: describeConstraint(node),
    children,
  };
  if (includeArrays) {
    info.xArray = parseNumberList(node.getAttribute('xArray') || '', `${name}.xArray`);
    info.yArray = parseNumberList(node.getAttribute('yArray') || '', `${name}.yArray`);
  }
  return info;
}

function countJoints(nodes) {
  return nodes.reduce((sum, node) => sum + 1 + countJoints(node.children || []), 0);
}

function findArmatureRoots(tree) {
  const roots = [];
  const visit = (node) => {
    if (node.getAttribute('angleArray')) {
      roots.push(node);
      return;
    }
    for (const child of childElements(node)) visit(child);
  };
  visit(tree);
  return roots;
}

function summarizeArmature({ timeline, timelineIndex, layer, layerIndex, frame, frameIndex, includeArrays }) {
  const tree = firstChild(frame, 'IKTree');
  if (!tree) return null;
  const instances = instanceMapForFrame(frame);
  const roots = findArmatureRoots(tree).map((node) => describeBoneNode(node, instances, includeArrays));
  const warnings = [];
  if (roots.length === 0) warnings.push('IKTree 中没有找到带 angleArray 的关节。');
  const poseLocations = (frame.getAttribute('poseLocations') || '')
    .split(',')
    .filter((item) => item !== '')
    .map((item) => Number(item));
  return {
    timeline: timeline.getAttribute('name') || '',
    timelineIndex,
    layer: layer.getAttribute('name') || '',
    layerIndex,
    frameIndex,
    duration: numberAttr(frame, 'duration', 1),
    poseLocations,
    treeName: tree.getAttribute('treeName') || null,
    physicsEnabled: tree.getAttribute('physicsEnabled') === 'true',
    betweenFrameMatrixCount: (() => {
      const list = firstChild(frame, 'betweenFrameMatrixList');
      return list ? childElements(list, 'Matrix').length : 0;
    })(),
    jointCount: countJoints(roots),
    roots,
    warnings,
  };
}

/**
 * Read-only summary of an uncompressed XFL document.
 */
export function inspectXfl(source, options = {}) {
  const includeArrays = options.includeArrays === true;
  const src = resolveXfl(source);
  const parsed = parseXflDocument(src.docPath);
  const doc = parsed.doc;
  const root = doc.documentElement;
  const timelines = timelineElements(doc);
  const layers = [];
  const armatures = [];
  const warnings = [];

  timelines.forEach((timeline, timelineIndex) => {
    layerElements(timeline).forEach((layer, layerIndex) => {
      const animationType = layer.getAttribute('animationType') || 'none';
      const frames = framesOfLayer(layer);
      layers.push({
        timeline: timeline.getAttribute('name') || '',
        timelineIndex,
        index: layerIndex,
        name: layer.getAttribute('name') || '',
        animationType,
        frameCount: layerFrameCount(layer),
        keyframeSpanCount: frames.length,
      });
      frames.forEach((frame, frameIndex) => {
        const summary = summarizeArmature({
          timeline,
          timelineIndex,
          layer,
          layerIndex,
          frame,
          frameIndex,
          includeArrays,
        });
        if (summary) armatures.push(summary);
      });
    });
  });

  if (armatures.length === 0) warnings.push('没有找到 IK pose 骨骼；可能该文档没有骨骼或使用了别的结构。');
  if (timelines.length === 0) warnings.push('XFL 中没有 DOMTimeline。');

  return {
    kind: 'xfl',
    document: {
      path: src.docPath,
      folder: src.folder,
      sha256: parsed.sha256,
      versionInfo: root.getAttribute('versionInfo') || '',
      xflVersion: root.getAttribute('xflVersion') || '',
      width: numberAttr(root, 'width'),
      height: numberAttr(root, 'height'),
      frameRate: numberAttr(root, 'frameRate'),
      backgroundColor: root.getAttribute('backgroundColor') || null,
      timelineName: timelines[0]?.getAttribute('name') || null,
    },
    counts: {
      timelines: timelines.length,
      layers: layers.length,
      armatures: armatures.length,
      joints: armatures.reduce((sum, item) => sum + item.jointCount, 0),
    },
    layers,
    armatures,
    warnings,
    notes: [
      'sample index 0 is the first angleArray sample; poseLocations are zero-based sample/frame indices.',
      'XFL is Animate 2020 uncompressed project format; this tool does not read FLA directly.',
    ],
  };
}

function findIkLayer(doc, layerName) {
  const matches = [];
  const ikLayers = [];
  timelinesOf(doc).forEach((timeline) => {
    layerElements(timeline).forEach((layer, layerIndex) => {
      if (layer.getAttribute('animationType') === 'IK pose') {
        ikLayers.push(layer.getAttribute('name') || '');
        if ((layer.getAttribute('name') || '') === layerName) {
          matches.push({ timeline, layer, layerIndex });
        }
      }
    });
  });
  if (matches.length === 0) {
    fail(`找不到名为“${layerName}”的 IK pose 层。可用的 IK pose 层：${ikLayers.join('、') || '（无）'}`);
  }
  if (matches.length > 1) {
    fail(`有多个名为“${layerName}”的 IK pose 层，无法确定目标。请先用 an_xfl_inspect 查看时间轴与层名。`);
  }
  return matches[0];
}

function timelinesOf(doc) {
  return timelineElements(doc);
}

function angleWithinConstraint(angle, min, max) {
  const normalize = (radians) => ((radians % TAU) + TAU) % TAU;
  const value = normalize(angle);
  const low = normalize(min);
  const high = normalize(max);
  const epsilon = 1e-7;
  if (low <= high) return value >= low - epsilon && value <= high + epsilon;
  return value >= low - epsilon || value <= high + epsilon;
}

function parseAngleConstraint(node) {
  if (node.getAttribute('rotationConstrained') !== 'true') return null;
  const min = numberAttr(node, 'rotationMin');
  const max = numberAttr(node, 'rotationMax');
  return min === null || max === null ? null : { min, max };
}

function setAngleArray(node, values) {
  node.setAttribute('angleArray', values.map((value) => formatNumber(value, 9)).join(','));
}

function setXYArrays(node, xs, ys) {
  node.setAttribute('xArray', xs.map((value) => formatNumber(value, 6)).join(','));
  node.setAttribute('yArray', ys.map((value) => formatNumber(value, 6)).join(','));
}

function readJointArrays(node) {
  const angle = parseNumberList(node.getAttribute('angleArray') || '', `${node.getAttribute('name')}.angleArray`);
  const xs = parseNumberList(node.getAttribute('xArray') || '', `${node.getAttribute('name')}.xArray`);
  const ys = parseNumberList(node.getAttribute('yArray') || '', `${node.getAttribute('name')}.yArray`);
  if (angle.length !== xs.length || angle.length !== ys.length) {
    fail(`关节 ${node.getAttribute('name')} 的 angleArray/xArray/yArray 长度不一致。`);
  }
  return { angle, xs, ys };
}

function descendantsOf(node) {
  const out = [];
  const childrenNode = firstChild(node, 'childNodes');
  for (const child of childElements(childrenNode, 'ChildNode')) {
    out.push(child);
    out.push(...descendantsOf(child));
  }
  return out;
}

/**
 * Copy an XFL folder, rotate one IK joint subtree (and its frame-1 base
 * matrices when requested), and write the revised DOMDocument.xml.
 *
 * The caller supplies either rotationRad (constant) or rotationRadSeries
 * (one delta per angleArray sample). The source folder is never modified.
 */
export function rotateJoint(args) {
  if (!args || typeof args !== 'object') fail('缺少工具参数');
  const { source, output, layer: layerName, node: nodeName } = args;
  if (!output || typeof output !== 'string') fail('需要 output 作为新 XFL 的文件夹路径');
  const src = resolveXfl(source);
  const outFolder = path.resolve(output);
  if (outFolder === src.folder || outFolder.startsWith(src.folder + path.sep)) {
    fail('output 必须是 source 之外的新路径，不能写回源 XFL 或它的子目录。');
  }
  if (fs.existsSync(outFolder)) {
    fail(`output 已存在，工具不会覆盖：${outFolder}。请给一个新路径（例如加版本号）。`);
  }
  if (typeof layerName !== 'string' || layerName === '') fail('需要 layer（IK pose 层名称，例如 骨架_35）。');
  if (typeof nodeName !== 'string' || nodeName === '') fail('需要 node（关节名，例如 ikNode_96）。');

  const parsed = parseXflDocument(src.docPath);
  const doc = parsed.doc;
  const { layer, layerIndex, timeline } = findIkLayer(doc, layerName);
  const ikFrames = framesOfLayer(layer).filter((frame) => firstChild(frame, 'IKTree'));
  if (ikFrames.length !== 1) {
    fail(`v0.1 只支持一个 IK 姿势区间；层“${layerName}”里找到 ${ikFrames.length} 个 IKTree。`);
  }
  const frame = ikFrames[0];
  const candidates = allElements(frame, 'ChildNode').filter((n) => n.getAttribute('angleArray'));
  const targets = candidates.filter((n) => n.getAttribute('name') === nodeName);
  if (targets.length === 0) {
    fail(`层“${layerName}”的骨骼树里找不到带 angleArray 的关节“${nodeName}”。可用关节：${candidates.map((n) => n.getAttribute('name')).join('、')}`);
  }
  if (targets.length > 1) fail(`找到多个名为“${nodeName}”的关节，无法确定目标。`);
  const target = targets[0];
  const descendants = descendantsOf(target);
  const subtree = [target, ...descendants];

  const arrays = new Map(subtree.map((node) => [node, readJointArrays(node)]));
  const base = arrays.get(target);
  const sampleCount = base.angle.length;

  let deltas;
  const hasConstant = args.rotationRad !== undefined && args.rotationRad !== null;
  const hasSeries = args.rotationRadSeries !== undefined && args.rotationRadSeries !== null;
  if (hasConstant === hasSeries) fail('必须且只能提供 rotationRad 或 rotationRadSeries 之一。');
  if (hasConstant) {
    if (!Number.isFinite(args.rotationRad)) fail('rotationRad 必须是有限数字。');
    deltas = Array(sampleCount).fill(args.rotationRad);
  } else {
    if (!Array.isArray(args.rotationRadSeries) || args.rotationRadSeries.length !== sampleCount) {
      fail(`rotationRadSeries 必须是长度为 ${sampleCount} 的数组（与 angleArray 的采样数一致）。`);
    }
    if (args.rotationRadSeries.some((value) => !Number.isFinite(value))) {
      fail('rotationRadSeries 的每一项都必须是有限数字。');
    }
    deltas = args.rotationRadSeries.slice();
  }

  const warnings = [];
  const newArrays = new Map();
  for (const node of subtree) {
    const value = arrays.get(node);
    newArrays.set(node, {
      angle: value.angle.slice(),
      xs: value.xs.slice(),
      ys: value.ys.slice(),
    });
  }

  // Rigidly rotate every descendant's registration point about this joint's pivot.
  for (const descendant of descendants) {
    const arr = arrays.get(descendant);
    const newer = newArrays.get(descendant);
    for (let k = 0; k < sampleCount; k++) {
      const delta = deltas[k];
      const c = Math.cos(delta);
      const s = Math.sin(delta);
      const px = base.xs[k] / 20;
      const py = base.ys[k] / 20;
      const qx = arr.xs[k] / 20;
      const qy = arr.ys[k] / 20;
      newer.xs[k] = (px + c * (qx - px) - s * (qy - py)) * 20;
      newer.ys[k] = (py + s * (qx - px) + c * (qy - py)) * 20;
      newer.angle[k] = arr.angle[k] + delta;
    }
  }
  const baseNew = newArrays.get(target);
  for (let k = 0; k < sampleCount; k++) baseNew.angle[k] = base.angle[k] + deltas[k];

  for (const node of subtree) {
    const newer = newArrays.get(node);
    setAngleArray(node, newer.angle);
    if (node !== target) setXYArrays(node, newer.xs, newer.ys);
  }

  // Keep the gesture-level State angles consistent with the edited samples.
  const poseLocations = (frame.getAttribute('poseLocations') || '')
    .split(',')
    .filter((item) => item !== '')
    .map((item) => Number(item));
  const statesNode = firstChild(target, 'states');
  const states = childElements(statesNode, 'State');
  if (poseLocations.length !== states.length) {
    fail(`关节“${nodeName}”的 states 数量（${states.length}）和 poseLocations（${poseLocations.join(',')}）不一致，v0.1 无法安全修改。`);
  }
  const constraint = parseAngleConstraint(target);
  states.forEach((state, index) => {
    const poseIndex = poseLocations[index];
    if (!Number.isInteger(poseIndex) || poseIndex < 0 || poseIndex >= sampleCount) {
      fail(`poseLocations 中的索引 ${poseIndex} 超出 angleArray 采样范围。`);
    }
    const oldAngle = numberAttr(state, 'angle', 0);
    const newAngle = oldAngle + deltas[poseIndex];
    state.setAttribute('angle', String(newAngle));
    if (constraint && !angleWithinConstraint(newAngle, constraint.min, constraint.max)) {
      warnings.push(
        `关节 ${nodeName} 的 State[${index}] 新角度 ${round(toDegrees(newAngle), 2)}° 超出原有旋转约束；Animate 如何处理尚未验证。`,
      );
    }
  });

  // The first XFL pose also carries frame-1 DOMSymbolInstance matrices.
  const initialDelta = deltas[0];
  let basePoseUpdated = false;
  if (args.includeInitialPose !== false && Math.abs(initialDelta) > 1e-12) {
    const elementsNode = firstChild(frame, 'elements');
    const instances = elementsNode ? childElements(elementsNode, 'DOMSymbolInstance') : [];
    const c = Math.cos(initialDelta);
    const s = Math.sin(initialDelta);
    for (const node of subtree) {
      const referenceId = node.getAttribute('referenceID');
      const instance = instances.find((item) => item.getAttribute('referenceID') === referenceId);
      if (!instance) fail(`找不到关节 ${node.getAttribute('name')}（referenceID ${referenceId}）对应的 DOMSymbolInstance。`);
      const matrix = firstChild(firstChild(instance, 'matrix'), 'Matrix');
      if (!matrix) fail(`关节 ${node.getAttribute('name')} 的 DOMSymbolInstance 没有 matrix。`);
      const a = numberAttr(matrix, 'a', 1);
      const b = numberAttr(matrix, 'b', 0);
      const cc = numberAttr(matrix, 'c', 0);
      const d = numberAttr(matrix, 'd', 1);
      const newer = newArrays.get(node);
      matrix.setAttribute('a', String(c * a - s * b));
      matrix.setAttribute('b', String(s * a + c * b));
      matrix.setAttribute('c', String(c * cc - s * d));
      matrix.setAttribute('d', String(s * cc + c * d));
      matrix.setAttribute('tx', String(newer.xs[0] / 20));
      matrix.setAttribute('ty', String(newer.ys[0] / 20));
    }
    basePoseUpdated = true;
  }

  const serialized = new XMLSerializer().serializeToString(doc);
  let copied = false;
  try {
    fs.mkdirSync(path.dirname(outFolder), { recursive: true });
    fs.cpSync(src.folder, outFolder, { recursive: true, force: false, errorOnExist: true });
    copied = true;
    const outDoc = path.join(outFolder, 'DOMDocument.xml');
    fs.writeFileSync(outDoc, serialized, 'utf8');

    // Animate requires the top-level .xfl marker to match its enclosing folder.
    const rootEntries = fs.readdirSync(outFolder, { withFileTypes: true });
    const markers = rootEntries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.xfl'));
    if (markers.length === 1) {
      const current = markers[0].name;
      const wanted = `${path.basename(outFolder)}.xfl`;
      if (current !== wanted) fs.renameSync(path.join(outFolder, current), path.join(outFolder, wanted));
    } else if (markers.length === 0) {
      warnings.push('输出副本里没有 .xfl 标记文件；Animate 可能无法直接打开这个文件夹。');
    } else {
      warnings.push(`输出副本里有 ${markers.length} 个 .xfl 标记文件，未自动重命名；Animate 可能要求标记名与文件夹同名。`);
    }
  } catch (error) {
    if (copied) {
      try {
        fs.rmSync(outFolder, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of the new output only.
      }
    }
    throw error;
  }

  return {
    ok: true,
    source: src.folder,
    output: outFolder,
    openPath: path.join(outFolder, `${path.basename(outFolder)}.xfl`),
    layer: layerName,
    node: nodeName,
    timeline: timeline.getAttribute('name') || '',
    sampleCount,
    movedJoints: subtree.map((node) => node.getAttribute('name')),
    poseLocations,
    deltaRadRange: [Math.min(...deltas), Math.max(...deltas)],
    deltaDegRange: [round(toDegrees(Math.min(...deltas)), 3), round(toDegrees(Math.max(...deltas)), 3)],
    basePoseUpdated,
    warnings,
    nextStep: '在 Animate 2020 打开 openPath；Animate 会按修改后的关节数据重算并显示。确认后另存即可把重算矩阵写回。',
  };
}

/**
 * Animate several joints of ONE existing IK armature in one revision.
 *
 * This is intentionally a multi-joint *pose driver*, not an auto-rigger and
 * not an IK solver: start from an XFL whose bones were made with Animate's
 * Bone tool, then give each joint a rotation delta per angleArray sample.
 * Every track is applied in memory-backed XFL copies, so the source is
 * never modified and consumers get a single output folder.
 */
export function animateBones(args) {
  if (!args || typeof args !== 'object') fail('缺少工具参数');
  const { source, output, layer: layerName } = args;
  if (!output || typeof output !== 'string') fail('需要 output 作为新 XFL 的文件夹路径');
  const src = resolveXfl(source);
  const outFolder = path.resolve(output);
  if (outFolder === src.folder || outFolder.startsWith(src.folder + path.sep)) {
    fail('output 必须是 source 之外的新路径，不能写回源 XFL 或它的子目录。');
  }
  if (fs.existsSync(outFolder)) fail(`output 已存在，工具不会覆盖：${outFolder}。请给一个新路径（例如加版本号）。`);
  if (typeof layerName !== 'string' || layerName === '') fail('需要 layer（IK pose 层名称，例如 骨架_35）。');
  if (!Array.isArray(args.tracks) || args.tracks.length === 0) {
    fail('需要 tracks：至少一条 { node, rotationRadSeries | rotationDegSeries }。');
  }
  if (args.includeInitialPose !== undefined && typeof args.includeInitialPose !== 'boolean') {
    fail('includeInitialPose 必须是布尔值。');
  }

  const seenNodes = new Set();
  const tracks = args.tracks.map((track, index) => {
    if (!track || typeof track !== 'object') fail(`tracks[${index}] 必须是对象。`);
    const node = track.node;
    if (typeof node !== 'string' || node === '') fail(`tracks[${index}].node 必须是非空关节名。`);
    if (seenNodes.has(node)) fail(`tracks 里有重复关节：${node}；同一关节请合并为一条序列。`);
    seenNodes.add(node);
    const hasRad = track.rotationRadSeries !== undefined && track.rotationRadSeries !== null;
    const hasDeg = track.rotationDegSeries !== undefined && track.rotationDegSeries !== null;
    if (hasRad === hasDeg) fail(`tracks[${index}] 必须且只能提供 rotationRadSeries 或 rotationDegSeries 之一。`);
    const raw = hasRad ? track.rotationRadSeries : track.rotationDegSeries;
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((value) => !Number.isFinite(value))) {
      fail(`tracks[${index}] 的${hasRad ? 'rotationRadSeries' : 'rotationDegSeries'} 必须是非空有限数字数组。`);
    }
    if (track.includeInitialPose !== undefined && typeof track.includeInitialPose !== 'boolean') {
      fail(`tracks[${index}].includeInitialPose 必须是布尔值。`);
    }
    return {
      node,
      rotationRadSeries: hasRad ? raw.slice() : raw.map((value) => value * Math.PI / 180),
      includeInitialPose: track.includeInitialPose !== undefined ? track.includeInitialPose : args.includeInitialPose,
      inputUnit: hasRad ? 'rad' : 'deg',
    };
  });

  let tempRoot = null;
  const report = [];
  try {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-animate-bones-'));
    let current = src.folder;
    let expectedSamples = null;
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      const isLast = i === tracks.length - 1;
      const destination = isLast ? outFolder : path.join(tempRoot, `stage-${i}`);
      let result;
      try {
        result = rotateJoint({
          source: current,
          output: destination,
          layer: layerName,
          node: track.node,
          rotationRadSeries: track.rotationRadSeries,
          includeInitialPose: track.includeInitialPose,
        });
      } catch (error) {
        fail(`tracks[${i}] (${track.node}) 失败：${error.message}`);
      }
      if (expectedSamples === null) expectedSamples = result.sampleCount;
      if (result.sampleCount !== expectedSamples) {
        fail(`tracks[${i}] 的采样数 ${result.sampleCount} 与其他关节 ${expectedSamples} 不一致。`);
      }
      report.push({
        node: track.node,
        inputUnit: track.inputUnit,
        includeInitialPose: track.includeInitialPose !== false,
        sampleCount: result.sampleCount,
        deltaRadRange: result.deltaRadRange,
        deltaDegRange: result.deltaDegRange,
        movedJoints: result.movedJoints,
        warnings: result.warnings.map((warning) => `${track.node}: ${warning}`),
      });
      current = destination;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
    tempRoot = null;
    const first = report[0];
    return {
      ok: true,
      source: src.folder,
      output: outFolder,
      openPath: path.join(outFolder, `${path.basename(outFolder)}.xfl`),
      layer: layerName,
      trackCount: report.length,
      sampleCount: expectedSamples,
      tracks: report,
      warnings: report.flatMap((item) => item.warnings),
      nextStep: '在 Animate 2020 打开 openPath 重算并显示；确认后另存写回矩阵，抽帧并做视觉验收。',
    };
  } catch (error) {
    if (tempRoot) {
      try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    if (fs.existsSync(outFolder)) {
      try { fs.rmSync(outFolder, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    throw error;
  }
}
