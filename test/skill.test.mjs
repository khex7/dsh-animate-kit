import test from 'node:test';
import assert from 'node:assert/strict';
import {
  embeddedSkillRegistration,
  embeddedSkillRegistrations,
  listEmbeddedSkillNames,
  loadEmbeddedSkill,
  registerEmbeddedSkills,
} from '../lib/skill.js';

test('all bundled skills have valid frontmatter and kebab-case names', () => {
  const names = listEmbeddedSkillNames();
  assert.deepEqual(names, ['animate-shot-builder', 'animate-xfl-workflow']);
  const registrations = embeddedSkillRegistrations();
  assert.equal(registrations.length, 2);
  for (const name of names) {
    const skill = loadEmbeddedSkill(name);
    assert.equal(skill.name, name);
    assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(skill.description.length > 0);
    assert.ok(skill.whenToUse.length > 0);
    assert.ok(skill.content.length > 500);
  }
});

test('animate-xfl-workflow covers the XFL tools and its evidence boundaries', () => {
  const skill = loadEmbeddedSkill('animate-xfl-workflow');
  for (const tool of ['an_xfl_inspect', 'an_xfl_rotate_joint', 'an_contact_sheet', 'an_compare_frames']) {
    assert.match(skill.content, new RegExp(tool));
  }
  assert.match(skill.content, /warnings/);
  assert.match(skill.content, /不是美术质量/);
});

test('animate-shot-builder records the verified authoring sequence and pitfalls', () => {
  const skill = loadEmbeddedSkill('animate-shot-builder');
  for (const term of [
    'open_document',
    'set_document_properties',
    'import_assets',
    'edit_timeline',
    'edit_elements',
    'convert_to_symbol',
    'edit_tween',
    'capture_frame',
    'setEase',
    'EBUSY',
    'sineOut',
  ]) {
    assert.ok(skill.content.includes(term), `missing ${term}`);
  }
  assert.match(skill.content, /不能据此宣称整体 90% 自动化/);
  assert.match(skill.content, /x\/y/);
});

test('embedded skill registration uses the registry lifecycle for every skill and is optional', () => {
  const registered = [];
  const ctx = {
    get(name) {
      assert.equal(name, 'skills');
      return {
        register(skill) {
          registered.push(skill);
          return () => {};
        },
      };
    },
    effect(fn) {
      fn();
    },
  };
  assert.deepEqual(registerEmbeddedSkills(ctx), ['animate-shot-builder', 'animate-xfl-workflow']);
  assert.equal(registered.length, 2);
  assert.deepEqual(registered.map((skill) => skill.name), ['animate-shot-builder', 'animate-xfl-workflow']);
  const skill = registered.find((item) => item.name === 'animate-xfl-workflow');
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true });
  assert.equal(skill.source, 'runtime');
  assert.equal(skill.provider, undefined);
  assert.equal(skill.resourceBase.kind, 'directory');
  assert.deepEqual(registerEmbeddedSkills({ get: () => undefined }), []);
  assert.equal(embeddedSkillRegistration().name, 'animate-xfl-workflow');
  assert.equal(embeddedSkillRegistration('animate-shot-builder').name, 'animate-shot-builder');
});
