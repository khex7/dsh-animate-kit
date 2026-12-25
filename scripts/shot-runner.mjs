#!/usr/bin/env node
/**
 * Deterministic Animate 2020 shot runner for the pilot template.
 *
 * It talks to a local animate-mcp server over stdio (newline-delimited JSON-RPC)
 * and uses the same operations that were verified in pilot-01. It intentionally
 * supports only the template described in docs/AUTOMATION.md: a background
 * bitmap, one symbol with a motion tween, optional text, capture + contact sheet
 * + preview. It is not a general animation generator.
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
import { fileURLToPath } from 'node:url';
import { buildContactSheet } from '../lib/raster.js';

const TOOL_TIMEOUT_MS = 120_000;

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
    pushStep(name);
    return parsed.length === 1 ? parsed[0] : parsed;
  };
  const write = (name, args) => op('execute_write', name, args);
  const read = async (name, args) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = await op('execute_readonly', name, args);
      if (value !== undefined) return value;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    fail(`read-only operation ${name} still got EBUSY after three attempts`);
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
    const imported = await write('import_assets', { document: documentName, paths: Object.values(plan.assetPaths) });
    result.libraryItems = imported?.items ?? imported;

    const before = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
    const defaultLayer = before.layers?.find((layer) => layer.elements !== undefined)?.name ?? before.layers?.[0]?.name;
    if (!defaultLayer) fail('inspect_timeline 没有返回默认图层');
    const layerOps = [{ op: 'renameLayer', layer: defaultLayer, name: plan.layers[0] }];
    for (const layer of plan.layers.slice(1)) layerOps.push({ op: 'addLayer', name: layer });
    await write('edit_timeline', { document: documentName, timeline: 0, ops: layerOps });

    if (plan.background) {
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', item: plan.background.item, layer: plan.background.layer, frame: 1, x: plan.background.x, y: plan.background.y }],
      });
    }

    if (plan.hero) {
      const hero = plan.hero;
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', item: hero.item, layer: hero.layer, frame: 1, x: hero.addX, y: hero.addY }],
      });
      await write('convert_to_symbol', {
        document: documentName,
        timeline: 0,
        frame: 1,
        elements: [{ layer: hero.layer, element: 0 }],
        name: hero.symbolName,
        type: 'movie clip',
        registrationPoint: 'center',
      });
      const first = hero.keyframes[0];
      await write('edit_elements', {
        document: documentName,
        timeline: 0,
        ops: [{ layer: hero.layer, frame: 1, element: 0, set: { name: hero.instanceName, x: first.x, y: first.y } }],
      });
    }

    if (plan.title) {
      await write('edit_text', {
        document: documentName,
        timeline: 0,
        ops: [{ op: 'add', layer: plan.title.layer, frame: 1, rectangle: plan.title.rect, text: plan.title.text, style: plan.title.style }],
      });
    }

    await write('edit_timeline', {
      document: documentName,
      timeline: 0,
      ops: plan.layers.map((layer) => ({ op: 'setSpanLength', layer, frame: 1, length: plan.frameCount })),
    });

    if (plan.hero) {
      const hero = plan.hero;
      await write('edit_tween', {
        document: documentName,
        timeline: 0,
        ops: [{
          op: 'createTween',
          layer: hero.layer,
          instance: hero.instanceName,
          kind: hero.kind ?? 'motion',
          keyframes: hero.keyframes,
        }],
      });
      if (Array.isArray(hero.eases) && hero.eases.length > 0) {
        await write('edit_tween', {
          document: documentName,
          timeline: 0,
          ops: hero.eases.map((item) => ({ op: 'setEase', layer: hero.layer, frame: item.frame, ease: item.ease })),
        });
      }
    }

    // Verify interpolation endpoints from Animate's own read-back, not from assumptions.
    if (plan.hero) {
      const hero = plan.hero;
      const reads = [];
      for (const keyframe of hero.keyframes) {
        const view = await read('inspect_timeline', {
          document: documentName,
          timeline: 0,
          frame: keyframe.frame,
          layers: [hero.layer],
          geometry: true,
        });
        const element = view.layers?.[0]?.elements?.[0];
        reads.push({ frame: keyframe.frame, element: element ?? null });
        const ok = element && Math.abs(element.x - keyframe.x) <= 1 && Math.abs(element.y - keyframe.y) <= 1;
        addCheck(`keyframe ${keyframe.frame} position`, ok, element ? `x=${element.x}, y=${element.y}, expected x=${keyframe.x}, y=${keyframe.y}` : 'hero element missing');
      }
      result.keyframeReadback = reads;
    }

    const finalView = await read('inspect_timeline', { document: documentName, timeline: 0, frame: 1, geometry: true });
    const layerNames = finalView.layers?.map((layer) => layer.name) ?? [];
    result.finalLayerOrder = layerNames;
    addCheck('layer order', JSON.stringify(layerNames) === JSON.stringify([...plan.layers].reverse()), `top-to-bottom=${JSON.stringify(layerNames)}`);
    for (const layer of finalView.layers ?? []) {
      const maxEnd = Math.max(0, ...(layer.spans ?? []).map((span) => span.end ?? 0));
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
    if (plan.hero) {
      const heroLayer = finalView.layers?.find((layer) => layer.name === plan.hero.layer);
      addCheck('hero tween type', heroLayer?.spans?.some((span) => span.tweenType === 'motion'), JSON.stringify(heroLayer?.spans ?? []));
      addCheck('hero symbol instance', heroLayer?.elements?.[0]?.type === 'movie clip' && heroLayer.elements[0].name === plan.hero.instanceName, JSON.stringify({ type: heroLayer?.elements?.[0]?.type, name: heroLayer?.elements?.[0]?.name }));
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
          if (match) frames.push({ frame: Number(match[1]), path: path.join(captureDir, name), width: plan.stage.width, height: plan.stage.height });
        }
      }
      captured.push(...frames);
    }
    captured.sort((a, b) => a.frame - b.frame);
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
      const framesDir = path.resolve(plan.workDir, 'outputs/preview-frames');
      fs.mkdirSync(framesDir, { recursive: true });
      for (const item of captured) {
        fs.copyFileSync(item.path, path.join(framesDir, `frame-${String(item.frame).padStart(3, '0')}.png`));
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
