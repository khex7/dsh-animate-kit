// Geometry helpers for Animate 2020's transformation-point semantics.
//
// setTransformationPoint expects a point in the symbol's local coordinate
// system, while plans record the desired joint in stage coordinates.  Passing
// stage coordinates directly makes the effective pivot = symbol center + plan
// pivot (a point hundreds of pixels away).  These helpers make the conversion
// explicit and let validators predict the center of a rotated symbol.

const DEG = Math.PI / 180;

export function rotatePointAround(point, pivot, angleDeg) {
  const theta = angleDeg * DEG;
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return {
    x: pivot.x + dx * Math.cos(theta) - dy * Math.sin(theta),
    y: pivot.y + dx * Math.sin(theta) + dy * Math.cos(theta),
  };
}

export function localTransformationPoint(stagePivot, restCenter) {
  return { x: stagePivot.x - restCenter.x, y: stagePivot.y - restCenter.y };
}

export function impliedStagePivot(restCenter, localPoint) {
  return { x: restCenter.x + localPoint.x, y: restCenter.y + localPoint.y };
}

export function predictedCenterAfterRotation(restCenter, stagePivot, angleDeg) {
  return rotatePointAround(restCenter, stagePivot, angleDeg);
}

// Solve a = p + R(c - p) for p from a rest center c, a rotated readback a,
// and the applied angle.  Returns null for zero rotation (the equation has no
// unique pivot then).
export function impliedRotationPivot(restCenter, actualCenter, angleDeg) {
  const theta = angleDeg * DEG;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const k = 1 - c;
  if (Math.abs(k) < 1e-9) return null;
  // R*c
  const rx = c * restCenter.x - s * restCenter.y;
  const ry = s * restCenter.x + c * restCenter.y;
  const vx = actualCenter.x - rx;
  const vy = actualCenter.y - ry;
  // (I - R) = [[k, s], [-s, k]], inverse = 1/(2k) [[k, -s], [s, k]]
  const det = 2 * k;
  return {
    x: (k * vx - s * vy) / det,
    y: (s * vx + k * vy) / det,
  };
}

export function pointDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// A 0.01px rounding of the readback center becomes a much larger apparent
// pivot error when the rotation angle is tiny (the lever arm 2*sin(theta/2)
// is small). Use the measured center residual to set a fair tolerance for the
// inverse-pivot diagnostic; the primary predicted-center check stays at 1px.
export function inversePivotTolerance(angleDeg, centerResidualPx = 0.06) {
  const lever = Math.abs(2 * Math.sin((angleDeg * DEG) / 2));
  if (lever < 1e-6) return null;
  return Math.min(50, Math.max(1.5, centerResidualPx / lever + 0.5));
}

// Resolve a named rigHint from a parts-manifest to runner layer names.
// rigHints part ids are manifest part ids; runner layers are P##_id strings.
export function resolveRigHint(rigHints, hintName, parts) {
  const hints = rigHints ?? {};
  const hint = hints[hintName];
  if (!hint) {
    const names = Object.keys(hints).join(', ') || '(none)';
    throw new Error(`rigHint "${hintName}" 不在 manifest.rigHints 中；可用：${names}`);
  }
  const ids = hint.layers ?? (hint.layer ? [hint.layer] : null);
  if (!Array.isArray(ids) || ids.length === 0) throw new Error(`rigHint "${hintName}" 没有声明 layers/layer`);
  const byId = new Map(parts.map((part) => [part.id, part]));
  const layers = ids.map((id) => {
    const part = byId.get(id);
    if (!part) throw new Error(`rigHint "${hintName}" 引用了不存在的部件 id "${id}"`);
    return part.layer;
  });
  return {
    name: hintName,
    layers,
    pivot: hint.pivot ? { x: hint.pivot.x, y: hint.pivot.y } : null,
  };
}

export function samePivot(a, b, tolerance = 1e-6) {
  return Boolean(a && b) && Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance;
}
