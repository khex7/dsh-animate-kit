import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EMBEDDED_SKILL_NAME = 'animate-xfl-workflow';
export const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills');
export const SKILL_DIR = path.join(SKILLS_DIR, EMBEDDED_SKILL_NAME);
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

export function listEmbeddedSkillNames() {
  try {
    return readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(SKILLS_DIR, entry.name, 'SKILL.md')))
      .map((entry) => entry.name)
      .filter((name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
      .sort();
  } catch {
    return [];
  }
}

function skillDirectory(name) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`内嵌 skill 名称无效：${name}`);
  return path.join(SKILLS_DIR, name);
}

export function loadEmbeddedSkill(name = EMBEDDED_SKILL_NAME) {
  const directory = skillDirectory(name);
  const skill = parseEmbeddedSkill(readFileSync(path.join(directory, 'SKILL.md'), 'utf8'));
  if (skill.name !== name) throw new Error(`内嵌 skill 目录名与 name 不一致：${name} / ${skill.name}`);
  return skill;
}

/** Build the registration object consumed by ctx.skills.register(). */
export function embeddedSkillRegistration(name = EMBEDDED_SKILL_NAME) {
  const skill = loadEmbeddedSkill(name);
  return {
    ...skill,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'runtime',
    metadata: { plugin: 'dsh-animate-kit', delivery: 'embedded' },
    resourceBase: { kind: 'directory', path: skillDirectory(skill.name) },
  };
}

export function embeddedSkillRegistrations() {
  return listEmbeddedSkillNames().map((name) => embeddedSkillRegistration(name));
}

/**
 * Register every bundled skill when the host has a skill registry.
 * A missing skills service or one bad skill file must not break the tools or other skills.
 */
export function registerEmbeddedSkills(ctx) {
  const skills = typeof ctx.get === 'function' ? ctx.get('skills') : undefined;
  if (skills === undefined || typeof skills.register !== 'function') return [];
  const registered = [];
  for (const name of listEmbeddedSkillNames()) {
    try {
      const registration = embeddedSkillRegistration(name);
      ctx.effect(() => skills.register(registration), `dsh-animate-kit: embedded skill (${name})`);
      registered.push(name);
    } catch (error) {
      ctx.logger?.warn?.(`dsh-animate-kit: 内嵌 skill ${name} 注册失败：${error?.message ?? error}`);
    }
  }
  return registered;
}
