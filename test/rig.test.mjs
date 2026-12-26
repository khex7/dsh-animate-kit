import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localTransformationPoint,
  impliedStagePivot,
  predictedCenterAfterRotation,
  impliedRotationPivot,
  inversePivotTolerance,
  pointDistance,
  resolveRigHint,
  samePivot,
} from '../lib/rig.js';

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (±${tolerance})`);
};

test('2020 setTransformationPoint: stage pivot converts to local offset and predicts the real neck pivot', () => {
  // Values from the 银丝 秀兰 motion-test v1 readback (XiulanHeadTest, P19_mouth).
  const restCenter = { x: 467.45, y: 211.05 };
  const stagePivot = { x: 450, y: 286 };
  const local = localTransformationPoint(stagePivot, restCenter);
  near(local.x, -17.45);
  near(local.y, 74.95);
  assert.deepEqual(impliedStagePivot(restCenter, local), stagePivot);

  const minus = predictedCenterAfterRotation(restCenter, stagePivot, -2.8);
  near(minus.x, 463.7678768504268);
  near(minus.y, 210.28705152332606);
  const plus = predictedCenterAfterRotation(restCenter, stagePivot, 2.4);
  near(plus.x, 470.57327363222856);
  near(plus.y, 211.84647404166515);
  const minus13 = predictedCenterAfterRotation(restCenter, stagePivot, -1.3);
  near(minus13.x, 465.7450928814011);
  near(minus13.y, 210.67339746041876);
});

test('passing stage coordinates directly predicts the old far-pivot arc within 0.03px', () => {
  const restCenter = { x: 467.45, y: 211.05 };
  const passedAsLocal = { x: 450, y: 286 };
  const farPivot = impliedStagePivot(restCenter, passedAsLocal);
  assert.deepEqual(farPivot, { x: 917.45, y: 497.05 });
  const p = predictedCenterAfterRotation(restCenter, farPivot, -2.8);
  const actual = { x: 454, y: 233.4 };
  near(p.x, actual.x, 0.03);
  near(p.y, actual.y, 0.03);
  near(impliedRotationPivot(restCenter, actual, -2.8).x, 917.45, 0.8);
  near(impliedRotationPivot(restCenter, actual, -2.8).y, 497.05, 0.8);
});

test('scarf-tail readback also resolves to the far pivot from the mixed semantics', () => {
  const restCenter = { x: 412, y: 429.25 };
  const passedAsLocal = { x: 450, y: 300 };
  const farPivot = impliedStagePivot(restCenter, passedAsLocal);
  assert.deepEqual(farPivot, { x: 862, y: 729.25 });
  const p = predictedCenterAfterRotation(restCenter, farPivot, 2.8);
  assert.ok(pointDistance(p, { x: 427.2, y: 407.65 }) < 0.04);
});

test('zero rotation has no unique implied pivot', () => {
  assert.equal(impliedRotationPivot({ x: 1, y: 2 }, { x: 1, y: 2 }, 0), null);
  assert.equal(inversePivotTolerance(0), null);
});

test('inverse-pivot tolerance accounts for the small-angle lever arm', () => {
  assert.ok(inversePivotTolerance(2.8) < 3);
  assert.ok(inversePivotTolerance(0.4) > inversePivotTolerance(2.8));
  assert.ok(inversePivotTolerance(0.4) < 50);
});

test('rigHint resolves manifest part ids to runner layers and keeps the manifest pivot', () => {
  const parts = [
    { id: 'neck', layer: 'P08_neck' },
    { id: 'hair_back', layer: 'P09_hair_back' },
    { id: 'face_base', layer: 'P12_face_base' },
  ];
  const hints = { wholeHead: { layers: ['hair_back', 'face_base'], pivot: { x: 450, y: 286 } } };
  assert.deepEqual(resolveRigHint(hints, 'wholeHead', parts), {
    name: 'wholeHead',
    layers: ['P09_hair_back', 'P12_face_base'],
    pivot: { x: 450, y: 286 },
  });
  assert.throws(() => resolveRigHint(hints, 'noSuchHint', parts), /不在 manifest\.rigHints/);
  assert.throws(() => resolveRigHint({ bad: { layers: ['no_such_part'] } }, 'bad', parts), /不存在的部件/);
  assert.equal(samePivot({ x: 450, y: 286 }, { x: 450, y: 286 }), true);
  assert.equal(samePivot({ x: 450, y: 286 }, { x: 450, y: 286.1 }), false);
});
