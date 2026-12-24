import test from 'node:test';
import assert from 'node:assert/strict';
import { embeddedSkillRegistration, loadEmbeddedSkill, registerEmbeddedSkill } from '../lib/skill.js';

test('embedded skill has valid frontmatter and covers the real tools', () => {
  const skill = loadEmbeddedSkill();
  assert.equal(skill.name, 'animate-xfl-workflow');
  assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(skill.description.length > 0);
  assert.ok(skill.whenToUse.length > 0);
  assert.ok(skill.content.length > 500);
  for (const tool of ['an_xfl_inspect', 'an_xfl_rotate_joint', 'an_contact_sheet', 'an_compare_frames']) {
    assert.match(skill.content, new RegExp(tool));
  }
  assert.match(skill.content, /warnings/);
  assert.match(skill.content, /不是美术质量/);
});

test('embedded skill registration uses the skill registry lifecycle and is optional', () => {
  const registered = [];
  const disposers = [];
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
      disposers.push(fn());
    },
  };
  assert.equal(registerEmbeddedSkill(ctx), true);
  assert.equal(registerEmbeddedSkill(ctx), true);
  assert.equal(registered.length, 2);
  assert.equal(typeof disposers[0], 'function');
  const skill = registered[0];
  assert.equal(skill.name, 'animate-xfl-workflow');
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true });
  assert.equal(skill.source, 'runtime');
  assert.equal(skill.provider, undefined);
  assert.equal(skill.resourceBase.kind, 'directory');
  assert.equal(registerEmbeddedSkill({ get: () => undefined }), false);
  assert.equal(embeddedSkillRegistration().name, 'animate-xfl-workflow');
});
