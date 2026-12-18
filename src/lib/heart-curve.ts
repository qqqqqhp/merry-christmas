export const HEART_SCALE = 0.17;
export const HEART_CENTER_Y = 1.55;
export const HEART_CENTROID_Y = -1.5;

/**
 * Builds a cumulative arc-length lookup table for the classic romantic heart curve
 * so particles and contour waves distribute uniformly without clumping at the top cleft or bottom tip.
 */
export function buildHeartArcTable(steps = 512): Float32Array {
  const table = new Float32Array(steps + 1);
  let total = 0;
  let prevX = 0;
  let prevY = 5;

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const sinT = Math.sin(t);
    const hx = 16 * sinT * sinT * sinT;
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    if (i > 0) {
      total += Math.hypot(hx - prevX, hy - prevY);
    }
    table[i] = total;
    prevX = hx;
    prevY = hy;
  }

  if (total > 0) {
    for (let i = 0; i <= steps; i++) {
      table[i] /= total;
    }
  }
  return table;
}

export function sampleUniformHeartOutline(arcTable: Float32Array, s: number): [number, number] {
  const steps = arcTable.length - 1;
  let lo = 0;
  let hi = steps;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arcTable[mid] < s) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const idx = Math.max(1, lo);
  const s0 = arcTable[idx - 1];
  const s1 = arcTable[idx];
  const frac = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
  const t = ((idx - 1 + frac) / steps) * Math.PI * 2;
  const sinT = Math.sin(t);
  return [
    16 * sinT * sinT * sinT,
    13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
  ];
}

export function evaluateHeartPoint(ox: number, oy: number, rScale = 1.0): [number, number] {
  return [
    ox * rScale * HEART_SCALE,
    ((oy - HEART_CENTROID_Y) * rScale + HEART_CENTROID_Y) * HEART_SCALE + HEART_CENTER_Y,
  ];
}
