import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { inspectXfl, rotateJoint, animateBones } from '../lib/xfl.js';

// Synthetic fixture: no third-party artwork or sample FLA is shipped here.
function fixtureXml() {
  const state = (duration, angle) => `<State duration="${duration}" angle="${angle}" x="0" y="0"/>`;
  const states = (angles) =>
    `<states>${angles.map((a, i) => state(1, String(a))).join('')}</states>`;
  return [
    '<DOMDocument xmlns="http://ns.adobe.com/xfl/2008/" width="200" height="100"',
    '  frameRate="12" backgroundColor="#FFFFFF" xflVersion="2.971" versionInfo="fixture">',
    '  <timelines><DOMTimeline name="Scene 1" currentFrame="0"><layers>',
    '    <DOMLayer name="rig" animationType="IK pose"><frames>',
    '      <DOMFrame index="0" duration="3" tweenType="IK pose" keyMode="9732" isIKPose="true" poseLocations="0,1,2">',
    '        <elements>',
    '          <DOMSymbolInstance libraryItemName="arm" name="b1" referenceID="REF1">',
    '            <matrix><Matrix a="1" b="0" c="0" d="1" tx="50" ty="50"/></matrix>',
    '          </DOMSymbolInstance>',
    '          <DOMSymbolInstance libraryItemName="hand" name="b2" referenceID="REF2">',
    '            <matrix><Matrix a="1" b="0" c="0" d="1" tx="100" ty="50"/></matrix>',
    '          </DOMSymbolInstance>',
    '        </elements>',
    '        <betweenFrameMatrixList>',
    '          <Matrix a="1" d="1"/><Matrix a="1" d="1"/><Matrix a="1" d="1"/>',
    '          <Matrix a="1" d="1"/><Matrix a="1" d="1"/><Matrix a="1" d="1"/>',
    '        </betweenFrameMatrixList>',
    '        <IKTree name="rig" treeName="tree1" physicsEnabled="false">',
    '          <IKNode name="b1" boneName="bone1" referenceID="REF1">',
    '            <childNodes>',
    '              <ChildNode name="b1" boneName="bone1" referenceID="REF1"',
    '                angleArray="0,0.1,0.2" xArray="1000,1060,1100" yArray="1000,980,960"',
    '                rotationConstrained="true" rotationMin="-1" rotationMax="1">',
    `                ${states([0, 0.1, 0.2])}`,
    '                <childNodes>',
    '                  <ChildNode name="b2" boneName="bone2" referenceID="REF2"',
    '                    angleArray="0.5,0.7,0.9" xArray="2000,2000,2000" yArray="1000,1000,1000">',
    `                    ${states([0.5, 0.7, 0.9])}`,
    '                  </ChildNode>',
    '                </childNodes>',
    '              </ChildNode>',
    '            </childNodes>',
    '          </IKNode>',
    '        </IKTree>',
    '      </DOMFrame>',
    '    </frames></DOMLayer>',
    '    <DOMLayer name="background"><frames><DOMFrame index="0" duration="3"/></frames></DOMLayer>',
    '  </layers></DOMTimeline></timelines>',
    '</DOMDocument>',
  ].join('\n');
}

function makeFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-animate-kit-'));
  const source = path.join(tmp, 'fixture');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'DOMDocument.xml'), fixtureXml(), 'utf8');
  fs.writeFileSync(path.join(source, 'fixture.xfl'), 'PROXY-CS5', 'utf8');
  return { tmp, source };
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function findNode(nodes, name) {
  for (const node of nodes) {
    if (node.name === name) return node;
    const child = findNode(node.children || [], name);
    if (child) return child;
  }
  return null;
}

function matricesByReference(outFolder) {
  const xml = fs.readFileSync(path.join(outFolder, 'DOMDocument.xml'), 'utf8');
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const map = new Map();
  for (const instance of Array.from(doc.getElementsByTagName('DOMSymbolInstance'))) {
    const matrix = instance.getElementsByTagName('Matrix')[0];
    map.set(instance.getAttribute('referenceID'), {
      a: Number(matrix.getAttribute('a')),
      b: Number(matrix.getAttribute('b')),
      c: Number(matrix.getAttribute('c')),
      d: Number(matrix.getAttribute('d')),
      tx: Number(matrix.getAttribute('tx')),
      ty: Number(matrix.getAttribute('ty')),
    });
  }
  return map;
}

test('an_xfl_inspect reads a synthetic IK pose chain', () => {
  const { tmp, source } = makeFixture();
  try {
    const info = inspectXfl(source);
    assert.equal(info.document.path, path.join(source, 'DOMDocument.xml'));
    assert.equal(info.document.width, 200);
    assert.equal(info.counts.armatures, 1);
    assert.equal(info.counts.layers, 2);
    assert.equal(info.counts.joints, 2);
    assert.equal(info.layers[0].name, 'rig');
    assert.equal(info.layers[0].animationType, 'IK pose');
    assert.deepEqual(info.armatures[0].poseLocations, [0, 1, 2]);
    assert.equal(info.armatures[0].treeName, 'tree1');
    assert.equal(info.armatures[0].betweenFrameMatrixCount, 6);
    const root = info.armatures[0].roots[0];
    assert.equal(root.name, 'b1');
    assert.equal(root.libraryItemName, 'arm');
    assert.equal(root.constraint.minRad, -1);
    assert.equal(root.children[0].name, 'b2');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('an_xfl_rotate_joint rotates the subtree and base matrices without touching the source', () => {
  const { tmp, source } = makeFixture();
  const sourceDoc = path.join(source, 'DOMDocument.xml');
  const output = path.join(tmp, 'caseA');
  try {
    const before = sha256(sourceDoc);
    const baseline = inspectXfl(source, { includeArrays: true });
    const old = baseline.armatures[0].roots[0];
    const oldChild = old.children[0];
    const delta = 0.1;
    const result = rotateJoint({ source, output, layer: 'rig', node: 'b1', rotationRad: delta });

    assert.equal(result.ok, true);
    assert.deepEqual(result.movedJoints, ['b1', 'b2']);
    assert.equal(result.sampleCount, 3);
    assert.equal(result.basePoseUpdated, true);
    assert.equal(fs.existsSync(path.join(output, 'caseA.xfl')), true);
    assert.equal(sha256(sourceDoc), before);

    const after = inspectXfl(output, { includeArrays: true });
    const root = after.armatures[0].roots[0];
    const child = root.children[0];
    assert.ok(Math.abs(root.sampleAnglesRad[0] - old.sampleAnglesRad[0] - delta) < 1e-8);
    assert.ok(Math.abs(child.sampleAnglesRad[0] - oldChild.sampleAnglesRad[0] - delta) < 1e-8);

    // Child pivot rotates around the parent joint's pivot, in twips (1px = 20 twips).
    const c = Math.cos(delta);
    const s = Math.sin(delta);
    const expectedX = (50 + c * (100 - 50) - s * (50 - 50)) * 20;
    const expectedY = (50 + s * (100 - 50) + c * (50 - 50)) * 20;
    assert.ok(Math.abs(child.xArray[0] - expectedX) < 1e-5);
    assert.ok(Math.abs(child.yArray[0] - expectedY) < 1e-5);

    const matrices = matricesByReference(output);
    assert.ok(Math.abs(matrices.get('REF1').a - c) < 1e-8);
    assert.ok(Math.abs(matrices.get('REF1').b - s) < 1e-8);
    assert.ok(Math.abs(matrices.get('REF1').tx - 50) < 1e-8);
    assert.ok(Math.abs(matrices.get('REF2').tx - expectedX / 20) < 1e-6);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('rotationRadSeries changes only the listed samples and skips zero first delta', () => {
  const { tmp, source } = makeFixture();
  const output = path.join(tmp, 'caseB');
  try {
    const baseline = inspectXfl(source);
    const old = baseline.armatures[0].roots[0];
    const result = rotateJoint({
      source,
      output,
      layer: 'rig',
      node: 'b1',
      rotationRadSeries: [0, 0.05, 0.1],
    });
    assert.equal(result.basePoseUpdated, false);
    assert.equal(result.deltaDegRange[0], 0);
    assert.ok(Math.abs(result.deltaDegRange[1] - 5.73) < 0.01);
    const after = inspectXfl(output);
    const root = after.armatures[0].roots[0];
    assert.ok(Math.abs(root.sampleAnglesRad[0] - old.sampleAnglesRad[0]) < 1e-8);
    assert.ok(Math.abs(root.sampleAnglesRad[1] - old.sampleAnglesRad[1] - 0.05) < 1e-8);
    assert.ok(Math.abs(root.sampleAnglesRad[2] - old.sampleAnglesRad[2] - 0.1) < 1e-8);
    const matrices = matricesByReference(output);
    assert.equal(matrices.get('REF1').a, 1);
    assert.equal(matrices.get('REF1').b, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('invalid edits fail without writing and constraint violations warn', () => {
  const { tmp, source } = makeFixture();
  const sourceDoc = path.join(source, 'DOMDocument.xml');
  const output = path.join(tmp, 'caseC');
  try {
    const before = sha256(sourceDoc);
    assert.throws(
      () => rotateJoint({ source, output, layer: 'rig', node: 'missing', rotationRad: 0.1 }),
      /找不到带 angleArray 的关节/,
    );
    assert.equal(fs.existsSync(output), false);
    assert.throws(
      () => rotateJoint({ source, output, layer: 'rig', node: 'b1' }),
      /必须且只能提供/,
    );
    assert.equal(sha256(sourceDoc), before);

    const warning = rotateJoint({ source, output, layer: 'rig', node: 'b1', rotationRad: 2 });
    assert.ok(warning.warnings.length > 0);
    assert.match(warning.warnings[0], /超出原有旋转约束/);
    assert.throws(
      () => rotateJoint({ source, output, layer: 'rig', node: 'b1', rotationRad: 0.1 }),
      /output 已存在/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('an_xfl_animate_bones drives a parent and child joint into ONE revision', () => {
  const { tmp, source } = makeFixture();
  const output = path.join(tmp, 'multi-joint-animation');
  const sequential = path.join(tmp, 'sequential-reference');
  try {
    const beforeHash = sha256(path.join(source, 'DOMDocument.xml'));
    const baseline = inspectXfl(source, { includeArrays: true });
    const oldRoot = baseline.armatures[0].roots[0];
    const oldChild = oldRoot.children[0];
    const rootDeg = [0, 8, 14];
    const childDeg = [0, -12, -5];
    const rootRad = rootDeg.map((v) => v * Math.PI / 180);
    const childRad = childDeg.map((v) => v * Math.PI / 180);

    const result = animateBones({
      source,
      output,
      layer: 'rig',
      tracks: [
        { node: 'b1', rotationDegSeries: rootDeg },
        { node: 'b2', rotationRadSeries: childRad },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.trackCount, 2);
    assert.equal(result.sampleCount, 3);
    assert.equal(result.tracks[0].inputUnit, 'deg');
    assert.equal(result.tracks[1].inputUnit, 'rad');
    assert.equal(fs.existsSync(path.join(output, 'multi-joint-animation.xfl')), true);
    assert.equal(sha256(path.join(source, 'DOMDocument.xml')), beforeHash);

    // A sequential pair of old rotateJoint calls is the reference for this composition.
    rotateJoint({ source, output: sequential, layer: 'rig', node: 'b1', rotationRadSeries: rootRad });
    rotateJoint({ source: sequential, output: path.join(tmp, 'sequential-step2'), layer: 'rig', node: 'b2', rotationRadSeries: childRad });
    const after = inspectXfl(output, { includeArrays: true });
    const ref = inspectXfl(path.join(tmp, 'sequential-step2'), { includeArrays: true });
    assert.deepEqual(after.armatures, ref.armatures);

    const root = after.armatures[0].roots[0];
    const child = root.children[0];
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(root.sampleAnglesRad[i] - oldRoot.sampleAnglesRad[i] - rootRad[i]) < 1e-8);
      assert.ok(Math.abs(child.sampleAnglesRad[i] - (oldChild.sampleAnglesRad[i] + rootRad[i] + childRad[i])) < 1e-7);
    }
    assert.equal(after.document.sha256 === baseline.document.sha256, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('an_xfl_animate_bones rejects malformed tracks and leaves no output behind', () => {
  const { tmp, source } = makeFixture();
  const output = path.join(tmp, 'bad-multi');
  try {
    assert.throws(
      () => animateBones({ source, output, layer: 'rig', tracks: [] }),
      /至少一条/,
    );
    assert.throws(
      () => animateBones({
        source, output, layer: 'rig',
        tracks: [{ node: 'b1', rotationDegSeries: [0, 1, 2], rotationRadSeries: [0, 0.1, 0.2] }],
      }),
      /必须且只能提供/,
    );
    assert.throws(
      () => animateBones({
        source, output, layer: 'rig',
        tracks: [{ node: 'b1', rotationDegSeries: [0, 1, 2] }, { node: 'b1', rotationDegSeries: [0, 0, 0] }],
      }),
      /重复关节/,
    );
    assert.throws(
      () => animateBones({
        source, output, layer: 'rig',
        tracks: [{ node: 'b1', rotationDegSeries: [0, 1] }],
      }),
      /失败/,
    );
    assert.equal(fs.existsSync(output), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
