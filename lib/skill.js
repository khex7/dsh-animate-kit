import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EMBEDDED_SKILL_NAME = 'animate-xfl-workflow';
export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', EMBEDDED_SKILL_NAME);
export const SKILL_FILE = path.join(SKILL_DIR, 'SKILL.md');

function parseFrontmatterValue(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

export function parseEmbeddedSkill(raw) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error('内嵌 SKILL.md 缺少 YAML frontmatter。');
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line.trim());
    if (field) meta[field[1]] = parseFrontmatterValue(field[2]);
  }
  const name = typeof meta.name === 'string' ? meta.name : '';
  const description = typeof meta.description === 'string' ? meta.description : '';
  const content = (match[2] ?? '').trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`内嵌 skill 名称无效：${name}`);
  if (description.length === 0) throw new Error(`内嵌 skill ${name} 缺少 description。`);
  if (content.length === 0) throw new Error(`内嵌 skill ${name} 正文为空。`);
  return {
    name,
    description,
    ...(typeof meta.whenToUse === 'string' && meta.whenToUse.length > 0 ? { whenToUse: meta.whenToUse } : {}),
    content,
  };
}

export function loadEmbeddedSkill() {
  return parseEmbeddedSkill(readFileSync(SKILL_FILE, 'utf8'));
}

/** Build the registration object consumed by ctx.skills.register(). */
export function embeddedSkillRegistration() {
  const skill = loadEmbeddedSkill();
  return {
    ...skill,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'runtime',
    metadata: { plugin: 'dsh-animate-kit', delivery: 'embedded' },
    resourceBase: { kind: 'directory', path: SKILL_DIR },
  };
}

/**
 * Register the bundled workflow skill when the host has a skill registry.
 * A missing skills service or a bad skill file must not break the four tools.
 */
export function registerEmbeddedSkill(ctx) {
  const skills = typeof ctx.get === 'function' ? ctx.get('skills') : undefined;
  if (skills === undefined || typeof skills.register !== 'function') return false;
  try {
    ctx.effect(() => skills.register(embeddedSkillRegistration()), 'dsh-animate-kit: embedded skill');
    return true;
  } catch (error) {
    ctx.logger?.warn?.(`dsh-animate-kit: 内嵌 skill 注册失败：${error?.message ?? error}`);
    return false;
  }
}
