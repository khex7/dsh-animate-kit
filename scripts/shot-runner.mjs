#!/usr/bin/env node
/**
 * Deterministic Animate 2020 shot runner for the verified templates in docs/AUTOMATION.md.
 *
 * It talks to a local animate-mcp server over stdio (newline-delimited JSON-RPC)
 * and supports the validated pieces: background/title, actors[] and partActors[],
 * partGroups[] (one-level nested symbol groups), sequence and svgParts. It also
 * produces capture + contact sheet + flattened preview + decoded-frame QA. It is
 * still not a general animation generator, and its checks are structural — not
 * an artistic or narrative acceptance.
 *
 * Usage:
 *   node scripts/shot-runner.mjs <plan.json> [--server <animate-mcp/dist/index.js>]
 *
 * Otherwise set ANIMATE_MCP_SERVER to the path of animate-mcp's server/dist/index.js.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildContactSheet, flattenOnColor, readPng, writePng } from '../lib/raster.js';
import {
  localTransformationPoint,
  predictedCenterAfterRotation,
  impliedRotationPivot,
  impliedStagePivot,
  inversePivotTolerance,
  pointDistance,
  resolveRigHint,
  samePivot,
} from '../lib/rig.js';

const TOOL_TIMEOUT_MS = 120_000;
const ACTOR_TRANSFORM_KEYS = ['scaleX', 'scaleY', 'rotation'];
const ACTOR_TWEEN_KEYS = ['scaleX', 'scaleY', 'rotation', 'alpha'];
const MOTION_VALUE_BY_TWEEN_KEY = {
  scaleX: 'Scale_X',
  scaleY: 'Scale_Y',
  rotation: 'Rotation_Z',
  alpha: 'Alpha_Amount',
};

class McpStdioClient {
  constructor({ serverPath, cwd }) {
    this.serverPath = serverPath;
    this.cwd = cwd;
    this.nextId = 0;
    this.pending = new Map();
    this.buffer = '';
    this.stderr = '';
    this.child = null;
  }

  async start() {
    this.child = spawn(process.execPath, [this.serverPath], {
      cwd: this.cwd,
      env: { ...process.env, ANIMATE_MCP_TIMEOUT_MS: process.env.ANIMATE_MCP_TIMEOUT_MS ?? '60000' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk).slice(-8000);
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this._onData(chunk));
    this.child.on('exit', (code) => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error(`animate-mcp exited (${code}): ${this.stderr.slice(-1000)}`));
      }
      this.pending.clear();
    });
    const initialized = await this.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'dsh-animate-shot-runner', version: '0.4.0' },
    });
    this.notify('notifications/initialized', {});
    return initialized;
  }

  _onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id !== undefined && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(`${message.error.code ?? 'MCP error'}: ${message.error.message ?? JSON.stringify(message.error)}`));
        else pending.resolve(message.result);
      }
    }
  }

  request(method, params) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}`));
      }, TOOL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  async callTool(name, args) {
    return this.request('tools/call', { name, arguments: args });
  }

  async close() {
    if (!this.child) return;
    try {
      this.child.stdin.end();
      this.child.kill();
    } catch {
      // best-effort cleanup
    }
    this.child = null;
  }
}

function parseJsonTexts(result) {
  const values = [];
  for (const block of result?.content ?? []) {
    if (block.type !== 'text') continue;
    try {
      values.push(JSON.parse(block.text));
    } catch {
      values.push(block.text);
    }
  }
  return values;
}

function fail(message) {
  throw new Error(message);
}

function parseHexColor(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value));
  if (!match) fail(`无效的背景色（需要 #RRGGBB）：${value}`);
  const number = Number.parseInt(match[1], 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

function loadPlan(planPath) {
  const planDir = path.dirname(planPath);
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const resolve = (value, label) => {
    if (typeof value !== 'string' || value.length === 0) fail(`plan 缺少 ${label}`);
    return path.isAbsolute(value) ? value : path.resolve(planDir, value);
  };
  const stage = plan.stage ?? {};
  for (const key of ['width', 'height', 'frameRate', 'backgroundColor']) {
    if (stage[key] === undefined) fail(`plan.stage 缺少 ${key}`);
  }
  if (!Number.isInteger(plan.frameCount) || plan.frameCount < 2) fail('plan.frameCount 必须是 ≥2 的整数');
  if (!Array.isArray(plan.layers) || plan.layers.length < 2) fail('plan.layers 至少要有 background 层和 hero 层');
  const workDir = resolve(plan.workDir, 'workDir');
  const flaPath = path.resolve(workDir, plan.fla ?? `${plan.id}.fla`);
  const assets = plan.assets ?? {};
  const assetPaths = Object.fromEntries(Object.entries(assets).map(([key, value]) => [key, resolve(value, `assets.${key}`)]));
  return { ...plan, planDir, workDir, flaPath, assetPaths, resolve };
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function pngSignature(filePath) {
  const bytes = fs.readFileSync(filePath);
  return createHash('sha256').update(bytes).digest('hex');
}

async function run(planPath, options) {
  const plan = loadPlan(planPath);
  const actors = Array.isArray(plan.actors) && plan.actors.length > 0 ? plan.actors : plan.hero ? [plan.hero] : [];
  if (new Set(actors.map((actor) => actor.layer)).size !== actors.length) fail('actors 的 layer 必须唯一');
  for (const actor of actors) {
    if (!plan.layers.includes(actor.layer)) fail(`actor layer 不在 plan.layers 中：${actor.layer}`);
    if (!Array.isArray(actor.keyframes) || actor.keyframes.length < 2) fail(`actor ${actor.layer} 至少需要 2 个 keyframes`);
  }
  const sequence = plan.sequence ?? null;
  if (sequence) {
    if (!plan.layers.includes(sequence.layer)) fail(`sequence.layer 不在 plan.layers 中：${sequence.layer}`);
    if (actors.some((actor) => actor.layer === sequence.layer)) fail('sequence.layer 不能同时是 actor 层');
    if (!Array.isArray(sequence.frames) || sequence.frames.length < 2) fail('sequence.frames 至少需要 2 帧');
    if (sequence.frames.length !== plan.frameCount) fail('当前逐帧模板要求 sequence.frames.length === plan.frameCount');
    if (new Set(sequence.frames.map((frame) => frame.symbolName)).size !== sequence.frames.length) fail('sequence.frames 的 symbolName 必须唯一');
    for (const frame of sequence.frames) if (!frame.item || !frame.symbolName) fail('sequence frame 需要 item 和 symbolName');
  }
  let svgParts = null;
  if (plan.svgParts) {
    const manifestPath = plan.resolve(plan.svgParts.manifest, 'svgParts.manifest');
    const boundsPath = plan.resolve(plan.svgParts.bboxes, 'svgParts.bboxes');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const bboxes = JSON.parse(fs.readFileSync(boundsPath, 'utf8'));
    const prefix = plan.svgParts.layerPrefix ?? 'P';
    const parts = (manifest.parts ?? []).map((part) => {
      const file = path.basename(part.file);
      let sourcePath = path.resolve(path.dirname(manifestPath), part.file);
      if (!fs.existsSync(sourcePath)) sourcePath = path.resolve(path.dirname(path.dirname(manifestPath)), part.file);
      if (!fs.existsSync(sourcePath)) fail(`svgParts 源文件不存在：${part.file}`);
      const layer = `${prefix}${String(part.order).padStart(2, '0')}_${String(part.id).replace(/[^A-Za-z0-9_]/g, '_')}`;
      const bound = part.bbox ?? bboxes[file]?.bbox;
      if (!bound) fail(`svgParts 缺少 bbox：${file}`);
      return { order: part.order, id: part.id, file, path: sourcePath, layer, x: bound.x, y: bound.y };
    });
    if (parts.length === 0) fail('svgParts manifest.parts 为空');
    if (new Set(parts.map((part) => part.layer)).size !== parts.length) fail('svgParts layer 名不唯一');
    for (const part of parts) if (!plan.layers.includes(part.layer)) fail(`svgParts layer 不在 plan.layers 中：${part.layer}`);
    svgParts = { manifestPath, boundsPath, parts, manifest };
  }
  if (plan.partActors !== undefined && !Array.isArray(plan.partActors)) fail('plan.partActors 必须是数组');
  if (plan.partGroups !== undefined && !Array.isArray(plan.partGroups)) fail('plan.partGroups 必须是数组');
  const partActors = plan.partActors ?? [];
  const rigContracts = [];
  if (partActors.length > 0 && !svgParts) fail('partActors 需要配合 svgParts 使用');
  for (const actor of partActors) {
    if (!actor.rigHint) continue;
    const hint = resolveRigHint(svgParts.manifest.rigHints, actor.rigHint, svgParts.parts);
    if (hint.layers.length !== 1) fail(`partActor rigHint "${actor.rigHint}" 必须只解析出 1 个 layer，实际 ${hint.layers.length} 个`);
    if (actor.layer === undefined) actor.layer = hint.layers[0];
    else if (actor.layer !== hint.layers[0]) fail(`partActor rigHint "${actor.rigHint}" 的 layer 不一致：plan=${actor.layer}, hint=${hint.layers[0]}`);
    if (hint.pivot) {
      if (actor.pivot === undefined) actor.pivot = { ...hint.pivot };
      else if (!samePivot(actor.pivot, hint.pivot)) fail(`partActor rigHint "${actor.rigHint}" 的 pivot 不一致：plan=${JSON.stringify(actor.pivot)}, hint=${JSON.stringify(hint.pivot)}`);
    }
    rigContracts.push({ target: 'partActor', hint: hint.name, layer: actor.layer, layers: hint.layers, pivot: actor.pivot ?? null });
  }
  if (new Set(partActors.map((actor) => actor.layer)).size !== partActors.length) fail('partActors 的 layer 必须唯一');
  for (const actor of partActors) {
    if (!svgParts?.parts.some((part) => part.layer === actor.layer)) fail(`partActor layer 不是 svgParts 部件：${actor.layer}`);
    if (actors.some((other) => other.layer === actor.layer)) fail(`partActor layer 与 actor 冲突：${actor.layer}`);
    if (!Array.isArray(actor.keyframes) || actor.keyframes.length < 2) fail(`partActor ${actor.layer} 至少需要 2 个 keyframes`);
    if (!actor.symbolName || !actor.instanceName) fail(`partActor ${actor.layer} 需要 symbolName / instanceName`);
  }
  const partGroups = plan.partGroups ?? [];
  if (partGroups.length > 0 && !svgParts) fail('partGroups 需要配合 svgParts 使用');
  if (new Set(partGroups.map((group) => group.name)).size !== partGroups.length) fail('partGroups.name 必须唯一');
  const groupedLayers = new Set();
  for (const group of partGroups) {
    if (group.rigHint) {
      const hint = resolveRigHint(svgParts.manifest.rigHints, group.rigHint, svgParts.parts);
      if (group.layers === undefined) group.layers = hint.layers;
      else if (JSON.stringify(group.layers) !== JSON.stringify(hint.layers)) fail(`partGroup ${group.name} 与 rigHint "${group.rigHint}" 的 layers 不一致：plan=${JSON.stringify(group.layers)}, hint=${JSON.stringify(hint.layers)}`);
      if (hint.pivot) {
        if (group.pivot === undefined) group.pivot = { ...hint.pivot };
        else if (!samePivot(group.pivot, hint.pivot)) fail(`partGroup ${group.name} 与 rigHint "${group.rigHint}" 的 pivot 不一致：plan=${JSON.stringify(group.pivot)}, hint=${JSON.stringify(hint.pivot)}`);
      }
      rigContracts.push({ target: 'partGroup', hint: hint.name, name: group.name, layers: group.layers, pivot: group.pivot ?? null });
    }
    if (!group.name || !group.instanceName) fail('partGroup 需要 name / instanceName');
    if (!Array.isArray(group.layers) || group.layers.length < 2) fail(`partGroup ${group.name} 至少需要 2 个 layers`);
    if (new Set(group.layers).size !== group.layers.length) fail(`partGroup ${group.name} 的 layers 有重复`);
    if (!Array.isArray(group.keyframes) || group.keyframes.length < 2) fail(`partGroup ${group.name} 至少需要 2 个 keyframes`);
    const groupIndices = [...group.layers].map((layer) => plan.layers.indexOf(layer)).sort((a, b) => a - b);
    if (groupIndices.some((index, position) => index < 0 || index !== groupIndices[0] + position)) fail(`partGroup ${group.name} 的 layers 必须在 plan.layers 中连续`);
    for (const layer of group.layers) {
      if (!svgParts?.parts.some((part) => part.layer === layer)) fail(`partGroup layer 不是 svgParts 部件：${layer}`);
      if (groupedLayers.has(layer)) fail(`layer 出现在多个 partGroup：${layer}`);
      groupedLayers.add(layer);
      if (partActors.some((actor) => actor.layer === layer)) fail(`layer 同时出现在 partGroup 和 partActor：${layer}`);
      if (actors.some((actor) => actor.layer === layer)) fail(`layer 同时出现在 partGroup 和 actor：${layer}`);
      if (sequence?.layer === layer) fail(`layer 同时出现在 partGroup 和 sequence：${layer}`);
    }
  }
  const allSymbolNames = [
    ...actors.map((actor) => actor.symbolName),
    ...partActors.map((actor) => actor.symbolName),
    ...partGroups.map((group) => group.name),
    ...(sequence?.frames ?? []).map((frame) => frame.symbolName),
  ].filter(Boolean);
  if (new Set(allSymbolNames).size !== allSymbolNames.length) fail('actors / partActors / partGroups / sequence 的 symbolName 必须联合唯一');
  for (const actor of [...partActors, ...partGroups]) {
    if (!actor.pivot) continue;
    const label = actor.layer ?? actor.name;
    if (actor.keyframes.some((keyframe) => keyframe.rotation === undefined)) fail(`自定义 pivot actor ${label} 的每个 keyframe 都必须显式写 rotation（避免 createTween 继承上一帧）`);
    if (actor.keyframes.some((keyframe) => keyframe.scaleX !== undefined || keyframe.scaleY !== undefined)) fail(`自定义 pivot actor ${label} 暂不支持 scale 补间`);
  }
  const groupActors = [];
  if (!options.serverPath) fail('没有 animate-mcp server 路径：传 --server 或设置 ANIMATE_MCP_SERVER。');
  if (!fs.existsSync(options.serverPath)) fail(`找不到 animate-mcp server：${options.serverPath}`);
  if (fs.existsSync(plan.workDir) && fs.readdirSync(plan.workDir).length > 0) {
    fail(`workDir 已有文件，拒绝覆盖：${plan.workDir}`);
  }
  fs.mkdirSync(plan.workDir, { recursive: true });
  fs.copyFileSync(planPath, path.join(plan.workDir, 'shot-plan.json'));

  const result = {
    ok: false,
    kind: 'animate-shot-runner',
    planId: plan.id,
    startedAt: new Date().toISOString(),
    workDir: plan.workDir,
    steps: [],
    checks: [],
    files: {},
    errors: [],
  };
  result.rigContracts = rigContracts;
  const started = Date.now();
  const client = new McpStdioClient({ serverPath: options.serverPath, cwd: options.cwd ?? process.cwd() });
  let documentName = null;
  let finishedDocumentName = null;
  let docsBefore = [];
  const ebusyWarnings = [];

  const pushStep = (step, value) => {
    result.steps.push({ step, ok: true, at: new Date().toISOString() });
    if (value !== undefined) process.stdout.write(`  ok  ${step}\n`);
  };
  const op = async (entrance, name, args) => {
    const response = await client.callTool(entrance, { name, arguments: args });
    const parsed = parseJsonTexts(response);
    if (response.isError) {
      const message = parsed.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(' ').slice(0, 1500);
      if (message.includes('EBUSY')) {
        // The read already produced an on-disk result in some cases; only the
        // temporary .jsfl unlink failed. Recovering that result avoids losing a
        // successful read and avoids replaying a write.
        if (entrance === 'execute_readonly') {
          const pathMatch = /unlink\s+['"]([^'"]+\.(?:jsfl|result\.json))['"]/i.exec(message);
          if (pathMatch) {
            const resultPath = /\.result\.json$/i.test(pathMatch[1]) ? pathMatch[1] : pathMatch[1].replace(/\.jsfl$/i, '.result.json');
            try {
              const record = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
              if (Object.prototype.hasOwnProperty.call(record, 'result')) {
                let value = record.result;
                if (typeof value === 'string') value = JSON.parse(value);
                ebusyWarnings.push(`${name}:result-recovered`);
                result.steps.push({ step: name, ok: true, warning: 'EBUSY cleanup; recovered result from disk', recoveredFromDisk: true, at: new Date().toISOString() });
                process.stdout.write(`  warn ${name}: EBUSY cleanup, recovered result from disk\n`);
                return value;
              }
            } catch {
              // Fall through to the retry path below.
            }
          }
        }
        // Animate's JSFL launcher sometimes reports EBUSY while unlinking its
        // temporary file after the operation already ran. Do not retry here:
        // later read-back checks decide whether the effect is present.
        ebusyWarnings.push(name);
        result.steps.push({ step: name, ok: true, warning: 'EBUSY after call; verified by read-back', at: new Date().toISOString() });
        process.stdout.write(`  warn ${name}: EBUSY after call (continuing; read-back will verify)\n`);
        return undefined;
      }
      throw new Error(`${name} failed: ${message}`);
    }
    const parsedValue = parsed.length === 1 ? parsed[0] : parsed;
    const failure = Array.isArray(parsedValue)
      ? parsedValue.find((item) => item && item.failed)
      : parsedValue && parsedValue.failed;
    if (failure) throw new Error(`${name} reported failed: ${JSON.stringify(failure).slice(0, 1200)}`);
    pushStep(name);
    return parsedValue;
  };
  const write = (name, args) => op('execute_write', name, args);
  const read = async (name, args) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      let value;
      try {
        value = await op('execute_readonly', name, args);
      } catch (error) {
        if (!/timed out/i.test(String(error?.message ?? error))) throw error;
      }
      if (value !== undefined) return value;
      await new Promise((resolve) => setTimeout(resolve, Math.min(2500, 400 * 2 ** attempt)));
    }
    fail(`read-only operation ${name} still failed after six attempts`);
  };
  const runJsfl = async (code) => {
    const response = await client.callTool('run_jsfl', { code });
    const parsed = parseJsonTexts(response);
    if (response.isError) {
      const message = parsed.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(' ').slice(0, 1500);
      if (message.includes('EBUSY')) {
        const pathMatch = /unlink\s+['"]([^'"]+\.(?:jsfl|result\.json))['"]/i.exec(message);
        if (pathMatch) {
          try {
            const resultPath = /\.result\.json$/i.test(pathMatch[1]) ? pathMatch[1] : pathMatch[1].replace(/\.jsfl$/i, '.result.json');
            const record = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
            if (Object.prototype.hasOwnProperty.call(record, 'result')) {
              let value = record.result;
              if (typeof value === 'string') {
                try { value = JSON.parse(value); } catch {}
              }
              ebusyWarnings.push('run_jsfl:result-recovered');
              result.steps.push({ step: 'run_jsfl', ok: true, warning: 'EBUSY cleanup; recovered result from disk', recoveredFromDisk: true, at: new Date().toISOString() });
              process.stdout.write('  warn run_jsfl: EBUSY cleanup, recovered result from disk\n');
              return value;
            }
          } catch {}
        }
      }
      throw new Error(`run_jsfl failed: ${message}`);
    }
    pushStep('run_jsfl');
    return parsed.length === 1 ? parsed[0] : parsed;
  };

  const addCheck = (name, ok, detail) => {
    result.checks.push({ name, ok: Boolean(ok), detail });
    if (!ok) result.errors.push(`${name}: ${detail}`);
  };

  try {
    const initialized = await client.start();
    result.mcpProtocol = initialized?.protocolVersion ?? null;
    const status = await read('get_status', {});
    if (status.animate !== 'responding') fail(`Animate 未被 animate-mcp 识别：${JSON.stringify(status).slice(0, 400)}`);
    docsBefore = (status.documents ?? []).map((doc) => doc.name);

    let opened = await write('open_document', { type: 'timeline' });
    if (!opened) {
      const afterOpen = await read('get_status', {});
      const newDocument = (afterOpen.documents ?? []).find((doc) => !docsBefore.includes(doc.name));
      if (!newDocument) fail('open_document 未返回文档名，且没有发现新文档');
      opened = { name: newDocument.name };
    }
    documentName = opened.name;
    result.document = documentName;
    if (!documentName) fail('open_document 没有返回文档名');
    await write('set_document_properties', {
      document: documentName,
      width: plan.stage.width,
      height: plan.stage.height,
      frameRate: plan.stage.frameRate,
      backgroundColor: plan.stage.backgroundColor,
    });
    const assetPathsToImport = [...new Set(Object.values(plan.assetPaths))];
    result.libraryItems = [];
    if (assetPathsToImport.length > 0) {
      const imported = await write('import_assets', { document: documentName, paths: assetPathsToImport });
      result.libraryItems = imported?.items ?? imported;
    }
    if (svgParts) {
      // animate-mcp's import_assets is deliberately limited to raster/audio.
      // document.importFile handles SVG and turns each file into a Graphic.
      const importItems = svgParts.parts.map((part) => ({ uri: pathToFileURL(part.path).href, name: part.file }));
      const code = `(function () { var d=fl.getDocumentDOM(); var a=${JSON.stringify(importItems)}; var failed=[]; for(var i=0;i<a.length;i++){ try{ if(!d.importFile(a[i].uri,true,false)) failed.push(a[i].name); }catch(e){ failed.push(a[i].name+": "+String(e)); } } return failed.length ? "FAILED: "+failed.join(" | ") : "imported "+a.length; })()`;
      const outcome = await runJsfl(code);
      result.svgImport = { requested: importItems.length, outcome };
      if (typeof outcome === 'string' && outcome.startsWith('FAILED')) fail(`svgParts import failed: ${outcome}`);
    }

    const before = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
    const defaultLayer = before.layers?.find((layer) => layer.elements !== undefined)?.name ?? before.layers?.[0]?.name;
    if (!defaultLayer) fail('inspect_timeline 没有返回默认图层');
    const layerOps = [{ op: 'renameLayer', layer: defaultLayer, name: plan.layers[0] }];
    for (const layer of plan.layers.slice(1)) layerOps.push({ op: 'addLayer', name: layer });
    await write('edit_timeline', { document: documentName, timeline: 0, ops: layerOps });
    const layerSetupView = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
    const layerSetupNames = layerSetupView.layers?.map((layer) => layer.name) ?? [];
    result.layerSetup = layerSetupNames;
    addCheck('all plan layers exist after layer creation', layerSetupNames.length === plan.layers.length && plan.layers.every((name) => layerSetupNames.includes(name)), `got ${layerSetupNames.length}/${plan.layers.length}: ${layerSetupNames.join(', ')}`);
    if (layerSetupNames.length !== plan.layers.length || !plan.layers.every((name) => layerSetupNames.includes(name))) {
      fail(`layer setup incomplete: expected ${plan.layers.length}, got ${layerSetupNames.length}`);
    }

    if (plan.background) {
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', item: plan.background.item, layer: plan.background.layer, frame: 1, x: plan.background.x, y: plan.background.y }],
      });
    }

    if (svgParts) {
      // SVG import trims each file to its own bounding box, so add it at the
      // measured viewBox-space bbox offset to restore the original composition.
      // Use one edit_elements call per layer: a single 29-op add changed/stopped
      // after 7 operations in the real Animate 2020 test.
      const recoverableAddError = (error) => /Could not add Library item|EBUSY/i.test(String(error?.message ?? error));
      result.svgPartAddRetries = [];
      for (const part of svgParts.parts) {
        try {
          await write('edit_elements', {
            document: documentName,
            timeline: 0,
            ops: [{ op: 'add', item: part.file, layer: part.layer, frame: 1, x: part.x, y: part.y }],
          });
        } catch (error) {
          if (!recoverableAddError(error)) throw error;
          result.svgPartAddRetries.push({ layer: part.layer, firstTryError: String(error?.message ?? error).slice(0, 240) });
        }
      }
      const readPlaced = () => read('inspect_timeline', {
        document: documentName,
        timeline: 0,
        frame: 1,
        layers: svgParts.parts.map((part) => part.layer),
        geometry: true,
      });
      let placedView = await readPlaced();
      let placedLayers = new Map((placedView.layers ?? []).map((layer) => [layer.name, layer]));
      let missingPlaced = svgParts.parts.filter((part) => {
        const layer = placedLayers.get(part.layer);
        return !(layer?.elements?.length === 1 && layer.elements[0]?.libraryItem === part.file);
      });
      for (let attempt = 1; attempt <= 4 && missingPlaced.length > 0; attempt++) {
        for (const part of missingPlaced) {
          try {
            await write('edit_elements', {
              document: documentName,
              timeline: 0,
              ops: [{ op: 'add', item: part.file, layer: part.layer, frame: 1, x: part.x, y: part.y }],
            });
          } catch (error) {
            if (!recoverableAddError(error)) throw error;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        placedView = await readPlaced();
        placedLayers = new Map((placedView.layers ?? []).map((layer) => [layer.name, layer]));
        missingPlaced = svgParts.parts.filter((part) => {
          const layer = placedLayers.get(part.layer);
          return !(layer?.elements?.length === 1 && layer.elements[0]?.libraryItem === part.file);
        });
        result.svgPartAddRetries.push({ attempt, stillMissing: missingPlaced.map((part) => part.layer) });
      }
      result.svgPartsReadback = [];
      for (const part of svgParts.parts) {
        const layer = placedLayers.get(part.layer);
        const element = layer?.elements?.[0];
        result.svgPartsReadback.push({ layer: part.layer, libraryItem: element?.libraryItem ?? null, elementCount: layer?.elements?.length ?? 0 });
        addCheck(`svg part ${part.layer}`, layer?.elements?.length === 1 && element?.libraryItem === part.file, `elements=${layer?.elements?.length ?? 0}, libraryItem=${element?.libraryItem ?? 'missing'}, expected=${part.file}`);
      }
    }

    if (partGroups.length > 0) {
      // Selecting instances from several layers and convertToSymbol leaves the
      // new parent movie clip on the topmost selected layer and empties the
      // other source layers. It keeps 29 layer slots and gives a real nested
      // symbol whose children can move as one parent.
      const specs = partGroups.map((group) => ({ name: group.name, layers: group.layers }));
      const code = `(function () { var d=fl.getDocumentDOM(); var tl=d.getTimeline(); var gs=${JSON.stringify(specs)}; var done=0; var missing=[]; for(var gi=0;gi<gs.length;gi++){ var g=gs[gi]; var sel=[]; for(var li=0;li<g.layers.length;li++){ var L=null; for(var k=0;k<tl.layers.length;k++) if(tl.layers[k].name===g.layers[li]) L=tl.layers[k]; if(!L || !L.frames[0] || !L.frames[0].elements || L.frames[0].elements.length!==1){ missing.push(g.layers[li]); continue; } sel.push(L.frames[0].elements[0]); } if(sel.length!==g.layers.length) continue; d.selectNone(); d.selection=sel; try { d.convertToSymbol("movie clip",g.name,"center"); done++; } catch(e) { missing.push(g.name+":"+String(e)); } } d.selectNone(); return "groups="+done+"; missing="+missing.join(","); })()`;
      const outcome = await runJsfl(code);
      result.partGroupsCreate = outcome;
      if (typeof outcome !== 'string' || !outcome.endsWith('missing=')) fail(`partGroups conversion failed: ${outcome}`);
      const groupLayerNames = [...new Set(partGroups.flatMap((group) => group.layers))];
      const groupView = await read('inspect_timeline', {
        document: documentName,
        timeline: 0,
        frame: 1,
        layers: groupLayerNames,
        geometry: true,
      });
      const internalCode = `(function () { var d=fl.getDocumentDOM(); var names=${JSON.stringify(partGroups.map((group) => group.name))}; var out=[]; for(var i=0;i<names.length;i++){ var it=null; for(var j=0;j<d.library.items.length;j++) if(d.library.items[j].name===names[i]) it=d.library.items[j]; if(!it){ out.push(names[i]+"|MISSING"); continue; } var tl=it.timeline; if(!tl){ out.push(names[i]+"|NO_TIMELINE"); continue; } var children=[]; var layers=tl.layers.length; for(var l=0;l<layers;l++){ var els=(tl.layers[l].frames&&tl.layers[l].frames[0]&&tl.layers[l].frames[0].elements)||[]; for(var e=0;e<els.length;e++) children.push(els[e].libraryItem?els[e].libraryItem.name:"-"); } out.push([names[i],it.itemType,layers,tl.frameCount,children.length,children.join("~")].join("|")); } return out.join("\\n"); })()`;
      const internalOut = await runJsfl(internalCode);
      const internalMap = new Map();
      for (const line of String(internalOut).split(/\r?\n/).filter(Boolean)) {
        const [name, type, layers, frames, count, children] = line.split('|');
        internalMap.set(name, { name, type, layers: Number(layers), frames: Number(frames), count: Number(count), children: children ? children.split('~') : [] });
      }
      result.partGroupInternals = [];
      for (const group of partGroups) {
        const candidates = group.layers.map((name) => groupView.layers?.find((layer) => layer.name === name)).filter(Boolean);
        const host = candidates.find((layer) => layer.elements?.some((element) => element.libraryItem === group.name));
        if (!host) fail(`partGroup ${group.name} 没有产生父 symbol element`);
        const orderedLayers = [...group.layers].sort((a, b) => plan.layers.indexOf(a) - plan.layers.indexOf(b));
        const expectedHost = orderedLayers[orderedLayers.length - 1];
        const expectedChildren = orderedLayers.map((layer) => svgParts.parts.find((part) => part.layer === layer)?.file);
        const internal = internalMap.get(group.name) ?? { type: 'MISSING', layers: 0, frames: 0, count: 0, children: [] };
        const otherLayers = candidates.filter((layer) => layer.name !== host.name);
        addCheck(`${group.name} parent symbol`, host.elements.length === 1 && host.elements[0].libraryItem === group.name, `elements=${host.elements.length}, libraryItem=${host.elements[0]?.libraryItem ?? 'unknown'}`);
        addCheck(`${group.name} child layers consumed`, otherLayers.every((layer) => (layer.elements?.length ?? 0) === 0), otherLayers.map((layer) => `${layer.name}:${layer.elements?.length ?? 0}`).join(', '));
        addCheck(`${group.name} host is topmost selected layer`, host.name === expectedHost, `host=${host.name}, expected=${expectedHost}`);
        addCheck(`${group.name} internal type`, internal.type === 'movie clip', `type=${internal.type}`);
        addCheck(`${group.name} internal layers/frames`, internal.layers === 1 && internal.frames === 1, `layers=${internal.layers}, frames=${internal.frames}`);
        addCheck(`${group.name} internal child count`, internal.count === expectedChildren.length, `count=${internal.count}, expected=${expectedChildren.length}`);
        addCheck(`${group.name} internal children order`, JSON.stringify(internal.children) === JSON.stringify(expectedChildren), `children=${JSON.stringify(internal.children)}, expected=${JSON.stringify(expectedChildren)}`);
        result.partGroupInternals.push({ ...internal, expectedChildren });
        group.hostLayer = host.name;
        result.partGroupHosts = [...(result.partGroupHosts ?? []), { name: group.name, hostLayer: host.name, layers: group.layers.length }];
        groupActors.push({
          layer: host.name,
          symbolName: group.name,
          instanceName: group.instanceName,
          pivot: group.pivot,
          keyframes: group.keyframes.map((keyframe) => ({ ...keyframe })),
          eases: group.eases,
        });
      }
    }

    if (sequence) {
      // Each source image is converted to its own symbol via a temporary layer,
      // then a single instance per frame swaps to the matching symbol. This
      // avoids duplicate stacked instances that adding directly to later
      // keyframes would create.
      for (const [index, spec] of sequence.frames.entries()) {
        const tempLayer = `__seq_tmp_${String(index + 1).padStart(2, '0')}`;
        const x = spec.x ?? sequence.x ?? 315;
        const y = spec.y ?? sequence.y ?? 175;
        await write('edit_timeline', { document: documentName, timeline: 0, ops: [{ op: 'addLayer', name: tempLayer }] });
        await write('edit_elements', { document: documentName, timeline: 0, ops: [{ op: 'add', item: spec.item, layer: tempLayer, frame: 1, x, y }] });
        await write('convert_to_symbol', {
          document: documentName,
          timeline: 0,
          frame: 1,
          elements: [{ layer: tempLayer, element: 0 }],
          name: spec.symbolName,
          type: 'movie clip',
          registrationPoint: 'center',
        });
        await write('edit_timeline', { document: documentName, timeline: 0, ops: [{ op: 'deleteLayer', layer: tempLayer, confirm: true }] });
      }
      const first = sequence.frames[0];
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{
          op: 'add',
          item: first.symbolName,
          layer: sequence.layer,
          frame: 1,
          x: first.x ?? sequence.x ?? 315,
          y: first.y ?? sequence.y ?? 175,
          set: { name: sequence.instanceName ?? 'fx_mc' },
        }],
      });
      await write('edit_timeline', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'setSpanLength', layer: sequence.layer, frame: 1, length: plan.frameCount }],
      });
      await write('edit_timeline', {
        document: documentName,
        timeline: 0,
        ops: sequence.frames.slice(1).map((_, index) => ({ op: 'insertKeyframe', layer: sequence.layer, frame: index + 2 })),
      });
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: sequence.frames.slice(1).map((spec, index) => ({
          layer: sequence.layer,
          frame: index + 2,
          element: 0,
          set: { swapSymbol: spec.symbolName },
        })),
      });
    }

    for (const actor of actors) {
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', item: actor.item, layer: actor.layer, frame: 1, x: actor.addX ?? actor.keyframes[0].x, y: actor.addY ?? actor.keyframes[0].y }],
      });
      await write('convert_to_symbol', {
        document: documentName,
        timeline: 0,
        frame: 1,
        elements: [{ layer: actor.layer, element: 0 }],
        name: actor.symbolName,
        type: 'movie clip',
        registrationPoint: 'center',
      });
      const first = actor.keyframes[0];
      const initialSet = { name: actor.instanceName, x: first.x, y: first.y };
      for (const key of ACTOR_TRANSFORM_KEYS) if (first[key] !== undefined) initialSet[key] = first[key];
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ layer: actor.layer, frame: 1, element: 0, set: initialSet }],
      });
    }

    for (const partActor of partActors) {
      await write('convert_to_symbol', {
        document: documentName,
        timeline: 0,
        frame: 1,
        elements: [{ layer: partActor.layer, element: 0 }],
        name: partActor.symbolName,
        type: 'movie clip',
        registrationPoint: 'center',
      });
    }
    const rigActors = [...partActors, ...groupActors];
    const pivotActors = rigActors.filter((actor) => actor.pivot);
    if (pivotActors.length > 0) {
      // Animate 2020's document.setTransformationPoint expects the point in the
      // symbol's local coordinates. Plans specify a desired joint in stage
      // coordinates, so first read each symbol's rest center and convert:
      // local = stagePivot - restCenter. Passing the stage pivot directly makes
      // the effective pivot center + stagePivot (hundreds of pixels away).
      const prePivotView = await read('inspect_timeline', {
        document: documentName,
        timeline: 0,
        frame: 1,
        layers: pivotActors.map((actor) => actor.layer),
        geometry: true,
      });
      for (const actor of pivotActors) {
        const layerView = prePivotView.layers?.find((layer) => layer.name === actor.layer);
        const element = layerView?.elements?.[0];
        if (!element) fail(`pivot rest center missing：${actor.layer}`);
        actor.restCenter = { x: element.x, y: element.y };
        actor.localPivot = localTransformationPoint(actor.pivot, actor.restCenter);
      }
      result.pivotMappings = pivotActors.map((actor) => ({
        layer: actor.layer,
        requestedStagePivot: actor.pivot,
        restCenter: actor.restCenter,
        localTransformationPoint: actor.localPivot,
      }));
      const pivots = pivotActors.map((actor) => ({ layer: actor.layer, x: actor.localPivot.x, y: actor.localPivot.y }));
      const code = `(function () { var d=fl.getDocumentDOM(); var tl=d.getTimeline(); var a=${JSON.stringify(pivots)}; var done=0; var missing=[]; for(var i=0;i<a.length;i++){ var layer=null; for(var j=0;j<tl.layers.length;j++) if(tl.layers[j].name===a[i].layer) layer=tl.layers[j]; if(!layer || !layer.frames[0] || !layer.frames[0].elements[0]){ missing.push(a[i].layer); continue; } var e=layer.frames[0].elements[0]; d.selectNone(); e.selected=true; d.setTransformationPoint({x:a[i].x,y:a[i].y}); d.selectNone(); done++; } return "pivots="+done+"; missing="+missing.join(","); })()`;
      const outcome = await runJsfl(code);
      result.pivots = outcome;
      if (typeof outcome === 'string' && /missing=[^;]/.test(outcome) && !outcome.endsWith('missing=')) fail(`partActor/partGroup pivot setup failed: ${outcome}`);
    }
    if (rigActors.length > 0) {
      const partView = await read('inspect_timeline', {
        document: documentName,
        timeline: 0,
        frame: 1,
        layers: rigActors.map((actor) => actor.layer),
        geometry: true,
      });
      for (const partActor of rigActors) {
        const layerView = partView.layers?.find((layer) => layer.name === partActor.layer);
        const element = layerView?.elements?.[0];
        if (!element) fail(`partActor conversion produced no element：${partActor.layer}`);
        for (const keyframe of partActor.keyframes) {
          if (keyframe.x === undefined) keyframe.x = element.x;
          if (keyframe.y === undefined) keyframe.y = element.y;
        }
        if (partActor.pivot) {
          const point = element.transformationPoint ?? {};
          const localOk = Math.abs(point.x - partActor.localPivot.x) <= 1.0 && Math.abs(point.y - partActor.localPivot.y) <= 1.0;
          addCheck(`${partActor.layer} local pivot`, localOk, `transformationPoint=${JSON.stringify(point)}, expectedLocal=${JSON.stringify(partActor.localPivot)}`);
          const impliedPivot = impliedStagePivot(partActor.restCenter, point);
          const globalOk = pointDistance(impliedPivot, partActor.pivot) <= 1.0;
          addCheck(`${partActor.layer} pivot resolves to stage target`, globalOk, `restCenter=${JSON.stringify(partActor.restCenter)}, local=${JSON.stringify(point)}, impliedStagePivot=${JSON.stringify(impliedPivot)}, expected=${JSON.stringify(partActor.pivot)}`);
        }
        const first = partActor.keyframes[0];
        const initialSet = { name: partActor.instanceName, x: first.x, y: first.y };
        for (const key of ACTOR_TRANSFORM_KEYS) if (first[key] !== undefined) initialSet[key] = first[key];
        await write('edit_elements', {
          document: documentName,
          timeline: 0,
          ops: [{ layer: partActor.layer, frame: 1, element: 0, set: initialSet }],
        });
      }
    }

    if (plan.title) {
      await write('edit_text', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', layer: plan.title.layer, frame: 1, rectangle: plan.title.rect, text: plan.title.text, style: plan.title.style }],
      });
    }

    const spanOps = plan.layers
      .filter((layer) => !sequence || layer !== sequence.layer)
      .map((layer) => ({ op: 'setSpanLength', layer, frame: 1, length: plan.frameCount }));
    if (spanOps.length > 0) {
      await write('edit_timeline', { document: documentName, timeline: 0, ops: spanOps });
    }

    const motionActors = [...actors, ...rigActors];
    for (const actor of motionActors) {
      await write('edit_tween', {
        document: documentName,
        timeline: 0,
        ops: [{
          op: 'createTween',
          layer: actor.layer,
          instance: actor.instanceName,
          kind: actor.kind ?? 'motion',
          keyframes: actor.keyframes,
        }],
      });
      if (Array.isArray(actor.eases) && actor.eases.length > 0) {
        await write('edit_tween', {
          document: documentName,
          timeline: 0,
          ops: actor.eases.map((item) => ({ op: 'setEase', layer: actor.layer, frame: item.frame, ease: item.ease })),
        });
      }
    }

    // Verify interpolation endpoints from Animate's own read-back, not from assumptions.
    if (motionActors.length > 0) {
      const reads = [];
      for (const actor of motionActors) {
        for (const keyframe of actor.keyframes) {
          const view = await read('inspect_timeline', {
            document: documentName,
            timeline: 0,
            frame: keyframe.frame,
            layers: [actor.layer],
            geometry: true,
          });
          const element = view.layers?.[0]?.elements?.[0];
          const motion = view.layers?.[0]?.motionKeyframes?.find((item) => item.frame === keyframe.frame)?.values ?? null;
          let poseReadback = null;
          if (actor.pivot) {
            const actualAngle = Number(motion?.Rotation_Z ?? keyframe.rotation ?? 0);
            const actualCenter = element ? { x: element.x, y: element.y } : null;
            const predictedCenter = predictedCenterAfterRotation(actor.restCenter, actor.pivot, actualAngle);
            const impliedPivot = actualCenter ? impliedRotationPivot(actor.restCenter, actualCenter, actualAngle) : null;
            poseReadback = {
              actualAngle,
              predictedCenter,
              actualCenter,
              centerErrorPx: actualCenter ? pointDistance(predictedCenter, actualCenter) : Number.POSITIVE_INFINITY,
              impliedPivot,
            };
          }
          reads.push({ actor: actor.layer, frame: keyframe.frame, element: element ?? null, motionKeyframes: motion, poseReadback });
          if (actor.pivot) {
            // The pivot readback is in symbol-local coordinates. Predict where
            // the actual symbol center must land when rotated around the
            // requested stage pivot and compare with Animate's readback, then
            // invert the rotation to recover the effective pivot. This catches
            // stage/local pivot confusion even though all motion properties
            // (Motion_X/Y/Rotation_Z) look correct.
            const point = element?.transformationPoint ?? null;
            addCheck(`${actor.layer} keyframe ${keyframe.frame} pivot`, point && Math.abs(point.x - actor.localPivot.x) <= 1.0 && Math.abs(point.y - actor.localPivot.y) <= 1.0, point ? `transformationPoint=${JSON.stringify(point)}, expectedLocal=${JSON.stringify(actor.localPivot)}` : 'missing transformationPoint');
            const pose = poseReadback;
            const inferredTolerance = inversePivotTolerance(pose.actualAngle, Math.max(0.06, pose.centerErrorPx));
            const impliedOk = pose.impliedPivot
              ? pointDistance(pose.impliedPivot, actor.pivot) <= inferredTolerance
              : Math.abs(pose.actualAngle) <= 0.01;
            addCheck(`${actor.layer} keyframe ${keyframe.frame} rotated center`, pose.centerErrorPx <= 1.0 && impliedOk, `center=${JSON.stringify(pose.actualCenter)}, predicted=${JSON.stringify(pose.predictedCenter)}, error=${pose.centerErrorPx.toFixed(3)}px, impliedPivot=${JSON.stringify(pose.impliedPivot)}, expectedPivot=${JSON.stringify(actor.pivot)}, inverseTolerance=${inferredTolerance == null ? 'n/a' : inferredTolerance.toFixed(2)}px`);
            if (!keyframe.rotation) {
              const ok = element && pointDistance(element, actor.restCenter) <= 1;
              addCheck(`${actor.layer} keyframe ${keyframe.frame} rest position`, ok, element ? `x=${element.x}, y=${element.y}, expected restCenter=${JSON.stringify(actor.restCenter)}` : 'actor element missing');
            }
          } else {
            const ok = element && Math.abs(element.x - keyframe.x) <= 1 && Math.abs(element.y - keyframe.y) <= 1;
            addCheck(`${actor.layer} keyframe ${keyframe.frame} position`, ok, element ? `x=${element.x}, y=${element.y}, expected x=${keyframe.x}, y=${keyframe.y}` : 'actor element missing');
          }
          for (const key of ACTOR_TWEEN_KEYS) {
            if (keyframe[key] === undefined) continue;
            const expected = key === 'scaleX' || key === 'scaleY' ? keyframe[key] * 100 : keyframe[key];
            const motionKey = MOTION_VALUE_BY_TWEEN_KEY[key];
            const actual = Number(motion?.[motionKey]);
            const propertyOk = Number.isFinite(actual) && Math.abs(actual - expected) <= 1.1;
            addCheck(`${actor.layer} keyframe ${keyframe.frame} ${key}`, propertyOk, `motion ${motionKey}=${motion?.[motionKey] ?? 'missing'}, expected ${expected}`);
          }
          const expectedMotionX = keyframe.x - actor.keyframes[0].x;
          const expectedMotionY = keyframe.y - actor.keyframes[0].y;
          const actualMotionX = Number(motion?.Motion_X);
          const actualMotionY = Number(motion?.Motion_Y);
          const offsetOk = Number.isFinite(actualMotionX) && Number.isFinite(actualMotionY)
            && Math.abs(actualMotionX - expectedMotionX) <= 1.1
            && Math.abs(actualMotionY - expectedMotionY) <= 1.1;
          addCheck(`${actor.layer} keyframe ${keyframe.frame} motion offset`, offsetOk, `Motion_X=${motion?.Motion_X ?? 'missing'}, Motion_Y=${motion?.Motion_Y ?? 'missing'}, expected=(${expectedMotionX}, ${expectedMotionY})`);
        }
      }
      result.keyframeReadback = reads;
    }

    if (sequence) {
      const sequenceReadback = [];
      for (const [index, spec] of sequence.frames.entries()) {
        const frame = index + 1;
        const view = await read('inspect_timeline', {
          document: documentName,
          timeline: 0,
          frame,
          layers: [sequence.layer],
          geometry: true,
        });
        const layer = view.layers?.[0];
        const elements = layer?.elements ?? [];
        const actual = elements[0]?.libraryItem ?? null;
        sequenceReadback.push({ frame, libraryItem: actual, elementCount: elements.length });
        addCheck(`sequence frame ${frame} symbol`, elements.length === 1 && actual === spec.symbolName, `elements=${elements.length}, libraryItem=${actual ?? 'missing'}, expected=${spec.symbolName}`);
      }
      result.sequenceReadback = sequenceReadback;
    }

    const finalView = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
    const layerNames = finalView.layers?.map((layer) => layer.name) ?? [];
    result.finalLayerOrder = layerNames;
    addCheck('layer order', JSON.stringify(layerNames) === JSON.stringify([...plan.layers].reverse()), `top-to-bottom=${JSON.stringify(layerNames)}`);
    for (const layer of finalView.layers ?? []) {
      const maxEnd = Math.max(layer.frameCount ?? 0, ...(layer.spans ?? []).map((span) => span.end ?? 0));
      addCheck(`layer ${layer.name} spans to final frame`, maxEnd === plan.frameCount, `maxEnd=${maxEnd}, expected=${plan.frameCount}`);
    }
    if (plan.background) {
      const backgroundLayer = finalView.layers?.find((layer) => layer.name === plan.background.layer);
      const element = backgroundLayer?.elements?.[0];
      addCheck('background element present', element?.type === 'bitmap', element ? `type=${element.type}` : 'missing');
      addCheck('background position', element && Math.abs(element.x - plan.background.x) <= 1 && Math.abs(element.y - plan.background.y) <= 1, element ? `x=${element.x}, y=${element.y}` : 'missing');
    }
    if (plan.title) {
      const titleLayer = finalView.layers?.find((layer) => layer.name === plan.title.layer);
      addCheck('title text present', titleLayer?.elements?.[0]?.text === plan.title.text, titleLayer?.elements?.[0]?.text ?? 'missing');
    }
    for (const actor of motionActors) {
      const actorLayer = finalView.layers?.find((layer) => layer.name === actor.layer);
      addCheck(`${actor.layer} tween type`, actorLayer?.spans?.some((span) => span.tweenType === 'motion'), JSON.stringify(actorLayer?.spans ?? []));
      addCheck(`${actor.layer} symbol instance`, actorLayer?.elements?.[0]?.type === 'movie clip' && actorLayer.elements[0].name === actor.instanceName, JSON.stringify({ type: actorLayer?.elements?.[0]?.type, name: actorLayer?.elements?.[0]?.name }));
    }

    const saved = await write('save_document', {
      document: documentName,
      path: plan.flaPath,
      ...(fs.existsSync(plan.flaPath) ? { confirm: true } : {}),
    });
    result.saved = saved;
    result.files.fla = plan.flaPath;
    addCheck('fla exists', fs.existsSync(plan.flaPath), plan.flaPath);
    finishedDocumentName = path.basename(plan.flaPath);
    documentName = finishedDocumentName;

    const active = await read('get_status', {});
    addCheck('active document is the shot after save', active.activeDocument?.name === finishedDocumentName, JSON.stringify(active.activeDocument ?? null).slice(0, 300));

    if (plan.publish) {
      const published = await write('publish', { document: documentName });
      if (published === undefined) {
        const swf = plan.flaPath.replace(/\.fla$/i, '.swf');
        result.publish = { ebusyAfterCall: true, swfExists: fs.existsSync(swf) };
        addCheck('publish produced swf', fs.existsSync(swf), swf);
      } else {
        result.publish = published;
        addCheck('publish returned ok', published?.ok === true, JSON.stringify(published ?? null).slice(0, 400));
      }
    }

    const capture = plan.capture ?? {};
    const captureStart = capture.start ?? 1;
    const captureEnd = capture.end ?? plan.frameCount;
    const captureDir = path.resolve(plan.workDir, capture.dir ?? 'outputs/raw-v1');
    fs.mkdirSync(captureDir, { recursive: true });
    const captured = [];
    for (let start = captureStart; start <= captureEnd; start += 24) {
      const end = Math.min(captureEnd, start + 23);
      const beforeFiles = new Set(fs.readdirSync(captureDir));
      const blocks = await write('capture_frame', { range: { start, end }, dir: captureDir });
      let frames = (Array.isArray(blocks) ? blocks : [blocks]).filter((item) => item && typeof item.path === 'string' && Number.isInteger(item.frame));
      if (frames.length === 0) {
        // EBUSY was swallowed by op(); recover frame metadata from the actual files
        // written into the (initially empty) capture directory.
        for (const name of fs.readdirSync(captureDir)) {
          if (beforeFiles.has(name) || !name.endsWith('.png')) continue;
          const match = /^(\d+)-/.exec(name);
          if (match) {
            const recoveredPath = path.join(captureDir, name);
            const recoveredImage = readPng(recoveredPath);
            frames.push({ frame: Number(match[1]), path: recoveredPath, width: recoveredImage.width, height: recoveredImage.height });
          }
        }
      }
      captured.push(...frames);
    }
    captured.sort((a, b) => a.frame - b.frame);
    for (const item of captured) {
      // Check the PNG's real metadata, not a width/height copied from the plan.
      const image = readPng(item.path);
      item.width = image.width;
      item.height = image.height;
    }
    result.captures = captured.map((item) => ({ frame: item.frame, path: item.path, width: item.width, height: item.height }));
    addCheck('capture frame count', captured.length === captureEnd - captureStart + 1, `got ${captured.length}, expected ${captureEnd - captureStart + 1}`);
    addCheck('capture frame numbers', captured.every((item, index) => item.frame === captureStart + index), `expected ${captureStart}..${captureEnd}`);
    addCheck('capture dimensions', captured.every((item) => item.width === plan.stage.width && item.height === plan.stage.height), `expected ${plan.stage.width}x${plan.stage.height}`);
    const distinct = new Set(captured.map((item) => pngSignature(item.path))).size;
    addCheck('captures are not a frozen frame', distinct > 1, `${distinct} distinct PNG hashes among ${captured.length}`);
    addCheck('all capture files exist', captured.every((item) => fs.existsSync(item.path)), captureDir);

    if (plan.contact) {
      const contact = plan.contact;
      const wanted = contact.frames ?? [captureStart, ...(captured.length > 4 ? [median(captured.map((item) => item.frame))] : []), captureEnd];
      const map = new Map(captured.map((item) => [item.frame, item]));
      const paths = wanted.map((frame) => map.get(frame)?.path ?? fail(`contact frame ${frame} 没有抓到`));
      const output = path.resolve(plan.workDir, contact.output ?? 'outputs/contact-sheet.png');
      const built = buildContactSheet({
        paths,
        output,
        columns: contact.columns ?? 3,
        tileWidth: contact.tileWidth ?? 300,
        labels: contact.labels ?? wanted.map((frame) => `F${frame}`),
      });
      result.contactSheet = built;
      result.files.contactSheet = output;
      addCheck('contact sheet exists', fs.existsSync(output), output);
    }

    if (plan.preview) {
      const preview = plan.preview;
      const ffmpeg = preview.ffmpegPath ?? process.env.FFMPEG_PATH;
      if (!ffmpeg) fail('plan.preview 需要 ffmpegPath 或 FFMPEG_PATH');
      const previewBackground = parseHexColor(plan.stage.backgroundColor);
      result.previewBackground = `#${previewBackground.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
      const framesDir = path.resolve(plan.workDir, 'outputs/preview-frames');
      fs.mkdirSync(framesDir, { recursive: true });
      for (const item of captured) {
        // capture_frame emits RGBA PNGs with alpha even when the FLA has a stage
        // background color. libx264 yuv420p drops alpha to black unless the
        // pixels are composited first; use the same stage color as the plan.
        const flattened = flattenOnColor(readPng(item.path), previewBackground);
        writePng(path.join(framesDir, `frame-${String(item.frame).padStart(3, '0')}.png`), flattened);
      }
      const output = path.resolve(plan.workDir, preview.output ?? 'outputs/preview.mp4');
      const runFfmpeg = spawnSync(ffmpeg, [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-framerate', String(plan.stage.frameRate),
        '-i', path.join(framesDir, 'frame-%03d.png'),
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart',
        output,
      ], { encoding: 'utf8' });
      if (runFfmpeg.status !== 0) fail(`ffmpeg failed: ${runFfmpeg.stderr?.slice(0, 1000)}`);
      result.files.preview = output;
      const ffprobe = preview.ffprobePath ?? ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
      if (fs.existsSync(ffprobe)) {
        const probe = spawnSync(ffprobe, [
          '-v', 'error', '-select_streams', 'v:0',
          '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_frames,duration',
          '-of', 'json', output,
        ], { encoding: 'utf8' });
        try {
          result.previewProbe = JSON.parse(probe.stdout).streams?.[0] ?? null;
        } catch {
          result.previewProbe = null;
        }
      }
      addCheck('preview exists', fs.existsSync(output), output);
      if (result.previewProbe) {
        addCheck('preview frame count', Number(result.previewProbe.nb_frames) === captured.length, `probe=${result.previewProbe.nb_frames}, captured=${captured.length}`);
        addCheck('preview dimensions', result.previewProbe.width === plan.stage.width && result.previewProbe.height === plan.stage.height, JSON.stringify(result.previewProbe));
      }
      const decodeIndices = [...new Set([0, Math.floor((captured.length - 1) / 2), captured.length - 1])];
      const decodeDir = path.resolve(plan.workDir, 'outputs/preview-decode-qa');
      fs.mkdirSync(decodeDir, { recursive: true });
      result.previewDecodeQa = [];
      for (const index of decodeIndices) {
        const extracted = path.join(decodeDir, `frame-${String(index + 1).padStart(3, '0')}.png`);
        const decoded = spawnSync(ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error', '-i', output,
          '-vf', `select=eq(n\\,${index})`, '-frames:v', '1', extracted,
        ], { encoding: 'utf8' });
        if (decoded.status !== 0 || !fs.existsSync(extracted)) {
          addCheck(`preview decode frame ${index + 1}`, false, decoded.stderr?.slice(0, 400) ?? 'no decoded frame');
          continue;
        }
        const source = readPng(path.join(framesDir, `frame-${String(index + 1).padStart(3, '0')}.png`));
        const actual = readPng(extracted);
        let diff = 0;
        const pixels = Math.min(source.width * source.height, actual.width * actual.height);
        for (let i = 0; i < pixels; i++) {
          for (let channel = 0; channel < 3; channel++) diff += Math.abs(source.data[i * 4 + channel] - actual.data[i * 4 + channel]);
        }
        const mae = pixels === 0 ? 999 : diff / (pixels * 3);
        const entry = { frame: captured[index].frame, decodedPath: extracted, mae, backgroundRgb: [...actual.data.slice(0, 3)] };
        result.previewDecodeQa.push(entry);
        addCheck(`preview decoded frame ${entry.frame} matches composited capture`, mae <= 8, `mae=${mae.toFixed(3)} (threshold 8), decoded=${extracted}`);
        if (!plan.background) {
          const bg = previewBackground;
          addCheck(`preview decoded frame ${entry.frame} background`, Math.abs(entry.backgroundRgb[0] - bg[0]) <= 4 && Math.abs(entry.backgroundRgb[1] - bg[1]) <= 4 && Math.abs(entry.backgroundRgb[2] - bg[2]) <= 4, `corner rgb=${JSON.stringify(entry.backgroundRgb)}, expected=${JSON.stringify(bg)}`);
        }
      }
    }

    if (plan.coldOpen && documentName) {
      // Cold-open acceptance: close the saved FLA (not just a document switch),
      // reopen it from disk, read the timeline again and recapture the frames.
      // This catches unsaved in-memory state, unreliable persistence and capture
      // differences that all pre-close checks cannot see.
      const cold = plan.coldOpen;
      const coldStart = cold.start ?? captureStart;
      const coldEnd = cold.end ?? captureEnd;
      const coldDir = path.resolve(plan.workDir, cold.dir ?? 'outputs/raw-cold-open');
      fs.mkdirSync(coldDir, { recursive: true });
      result.coldOpen = { close: null, reopened: null, captures: [], compare: [] };
      try {
        result.coldOpen.close = await write('close_document', { document: documentName, discardUnsavedChanges: true });
      } catch (error) {
        if (!String(error?.message ?? error).includes('EBUSY')) throw error;
        result.coldOpen.close = { afterEbusy: true };
      }
      const closedState = await read('get_status', {});
      const stillOpen = (closedState.documents ?? []).some((doc) => doc.name === documentName);
      addCheck('cold open: document closed before reopen', !stillOpen, JSON.stringify(closedState.documents ?? []).slice(0, 400));
      if (stillOpen) fail('coldOpen: close_document left the source document open');

      if (cold.restartAnimate) {
        // Animate 2020 keeps the just-closed original FLA path locked inside
        // the same process (observed: open_document fails repeatedly while a
        // byte-identical copy opens). A real process restart releases that
        // lock and proves the saved file can be opened by a fresh Animate.
        if (!cold.animateExe || !fs.existsSync(cold.animateExe)) fail(`coldOpen.restartAnimate 需要存在的 animateExe：${cold.animateExe}`);
        result.coldOpen.processRestart = { animateExe: cold.animateExe, kill: null, restarted: false };
        const killed = spawnSync('taskkill', ['/IM', 'Animate.exe', '/F'], { encoding: 'utf8' });
        result.coldOpen.processRestart.kill = { status: killed.status, stdout: killed.stdout ?? '', stderr: killed.stderr ?? '' };
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const animateProcess = spawn(cold.animateExe, [], { detached: true, stdio: 'ignore' });
        animateProcess.unref();
        for (let attempt = 0; attempt < 75; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          try {
            const state = await read('get_status', {});
            if (state?.animate === 'responding') {
              result.coldOpen.processRestart.restarted = true;
              break;
            }
          } catch {
            // Animate is still starting; retry get_status.
          }
        }
        addCheck('cold open: Animate restarted and responding', result.coldOpen.processRestart.restarted, JSON.stringify(result.coldOpen.processRestart.kill ?? null).slice(0, 300));
        if (!result.coldOpen.processRestart.restarted) fail('coldOpen: Animate did not become responsive after restart');
      }

      let reopened = null;
      let openLastError = null;
      result.coldOpen.openAttempts = [];
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const candidate = await write('open_document', { path: plan.flaPath });
          if (candidate?.name) {
            reopened = candidate;
            break;
          }
          result.coldOpen.openAttempts.push({ attempt, error: 'open_document returned no name' });
        } catch (error) {
          openLastError = error;
          result.coldOpen.openAttempts.push({ attempt, error: String(error?.message ?? error).slice(0, 300) });
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (!reopened?.name) throw openLastError ?? new Error('coldOpen: open_document did not return a document name');
      documentName = reopened.name;
      result.coldOpen.reopened = reopened;
      const reopenedStatus = await read('get_status', {});
      result.coldOpen.status = { activeDocument: reopenedStatus.activeDocument ?? null, documents: reopenedStatus.documents ?? [] };
      addCheck('cold open: reopened FLA is active', reopenedStatus.activeDocument?.name === documentName, JSON.stringify(reopenedStatus.activeDocument ?? null).slice(0, 300));
      addCheck('cold open: reopened filename matches', documentName === finishedDocumentName, `documentName=${documentName}, expected=${finishedDocumentName}`);
      const reopenedView = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
      const reopenedNames = reopenedView.layers?.map((layer) => layer.name) ?? [];
      addCheck('cold open: layer order preserved', JSON.stringify(reopenedNames) === JSON.stringify(layerNames), `reopened=${JSON.stringify(reopenedNames)}`);
      addCheck('cold open: timeline readback matches pre-close view', JSON.stringify(reopenedView.layers) === JSON.stringify(finalView.layers), 'first-frame inspect_timeline layers differ after reopen');
      result.coldOpen.layerOrder = reopenedNames;

      const coldCaptured = [];
      for (let start = coldStart; start <= coldEnd; start += 24) {
        const end = Math.min(coldEnd, start + 23);
        const beforeFiles = new Set(fs.readdirSync(coldDir));
        const blocks = await write('capture_frame', { range: { start, end }, dir: coldDir });
        let frames = (Array.isArray(blocks) ? blocks : [blocks]).filter((item) => item && typeof item.path === 'string' && Number.isInteger(item.frame));
        if (frames.length === 0) {
          for (const name of fs.readdirSync(coldDir)) {
            if (beforeFiles.has(name) || !name.endsWith('.png')) continue;
            const match = /^(\d+)-/.exec(name);
            if (match) {
              const recoveredPath = path.join(coldDir, name);
              const recoveredImage = readPng(recoveredPath);
              frames.push({ frame: Number(match[1]), path: recoveredPath, width: recoveredImage.width, height: recoveredImage.height });
            }
          }
        }
        coldCaptured.push(...frames);
      }
      coldCaptured.sort((a, b) => a.frame - b.frame);
      for (const item of coldCaptured) {
        const image = readPng(item.path);
        item.width = image.width;
        item.height = image.height;
      }
      result.coldOpen.captures = coldCaptured.map((item) => ({ frame: item.frame, path: item.path, width: item.width, height: item.height }));
      addCheck('cold open: capture count', coldCaptured.length === captured.length, `got ${coldCaptured.length}, expected ${captured.length}`);
      addCheck('cold open: capture frame numbers', JSON.stringify(coldCaptured.map((item) => item.frame)) === JSON.stringify(captured.map((item) => item.frame)), 'reopened capture frames differ');
      const coldTolerance = cold.tolerance ?? 0;
      const requestedFrames = cold.compareFrames ? new Set(cold.compareFrames) : null;
      for (const before of captured) {
        if (requestedFrames && !requestedFrames.has(before.frame)) continue;
        const after = coldCaptured.find((item) => item.frame === before.frame);
        if (!after) {
          addCheck(`cold open frame ${before.frame} matches pre-close`, false, 'no capture after reopen');
          continue;
        }
        const a = readPng(before.path);
        const b = readPng(after.path);
        if (a.width !== b.width || a.height !== b.height) {
          addCheck(`cold open frame ${before.frame} matches pre-close`, false, `size ${a.width}x${a.height} vs ${b.width}x${b.height}`);
          continue;
        }
        let changedPixels = 0;
        let sum = 0;
        for (let i = 0; i < a.width * a.height; i++) {
          let changed = false;
          for (let channel = 0; channel < 4; channel++) {
            const diff = Math.abs(a.data[i * 4 + channel] - b.data[i * 4 + channel]);
            sum += diff;
            if (diff > coldTolerance) changed = true;
          }
          if (changed) changedPixels += 1;
        }
        const mae = sum / (a.width * a.height * 4);
        const entry = { frame: before.frame, changedPixels, changedPercent: changedPixels / (a.width * a.height) * 100, mae, tolerance: coldTolerance };
        result.coldOpen.compare.push(entry);
        addCheck(`cold open frame ${before.frame} matches pre-close`, changedPixels === 0 && mae <= (cold.maxMae ?? 0), `changed=${changedPixels}, mae=${mae.toFixed(4)}, tolerance=${coldTolerance}`);
      }
    }

    if (documentName) {
      try {
        result.closed = await write('close_document', { document: documentName, discardUnsavedChanges: true });
      } catch (error) {
        if (!String(error?.message ?? error).includes('EBUSY')) throw error;
        const afterClose = await read('get_status', {});
        result.closed = { afterEbusy: true, activeDocument: afterClose.activeDocument ?? null };
        if ((afterClose.documents ?? []).some((doc) => doc.name === documentName)) throw error;
      }
    }

    result.ok = result.checks.every((check) => check.ok);
    result.ebusyWarnings = ebusyWarnings;
    result.finishedAt = new Date().toISOString();
    result.elapsedMs = Date.now() - started;
  } catch (error) {
    result.ebusyWarnings = ebusyWarnings;
    result.errors.push(String(error?.stack ?? error));
    try {
      if (documentName) {
        await write('close_document', { document: documentName, discardUnsavedChanges: true });
        result.closedAfterError = true;
      }
    } catch {
      // keep original error
    }
  } finally {
    await client.close();
    fs.writeFileSync(path.join(plan.workDir, 'run-result.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
  }
  return result;
}

function parseArgs(argv) {
  let planFile;
  let serverPath = process.env.ANIMATE_MCP_SERVER;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--server') serverPath = argv[++i];
    else if (arg.startsWith('--server=')) serverPath = arg.slice('--server='.length);
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: node scripts/shot-runner.mjs <plan.json> [--server <animate-mcp/server/dist/index.js>]\n');
      process.exit(0);
    } else if (arg.startsWith('--')) fail(`未知参数：${arg}`);
    else if (!planFile) planFile = path.resolve(arg);
    else fail(`多余的参数：${arg}`);
  }
  if (!planFile) fail('需要 plan.json 路径');
  if (!serverPath) fail('需要 --server 或 ANIMATE_MCP_SERVER');
  return { planFile, serverPath: path.resolve(serverPath), cwd: process.cwd() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  (async () => {
    const options = parseArgs(process.argv.slice(2));
    const result = await run(options.planFile, options);
    process.stdout.write(`\n${result.ok ? 'PASS' : 'FAIL'} ${result.planId}  elapsed=${result.elapsedMs ?? '-'}ms\n`);
    if (!result.ok) {
      for (const error of result.errors) process.stderr.write(error + '\n');
      process.exitCode = 1;
    }
  })().catch((error) => {
    process.stderr.write((error?.stack ?? error) + '\n');
    process.exitCode = 1;
  });
}

export { McpStdioClient, run };
