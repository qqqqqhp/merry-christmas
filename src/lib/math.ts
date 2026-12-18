export const TREE_BOTTOM_Y = -3.8;
export const TREE_TOP_Y = 6.4;
export const TREE_HEIGHT = TREE_TOP_Y - TREE_BOTTOM_Y;
export const TREE_BASE_RADIUS = 4.35;
export const STAR_POSITION: [number, number, number] = [0, TREE_TOP_Y + 0.34, 0];

/**
 * Deterministic 32-bit PRNG (Mulberry32) used across particle geometry builders.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function evaluateTreeProfileRadius(h: number): number {
  const t = Math.max(0, Math.min(1, 1 - h));
  return TREE_BASE_RADIUS * (0.26 * Math.pow(t, 0.72) + 0.74 * Math.pow(t, 1.44)) + 0.04;
}

export function evaluateSnowDriftHeight(
  x: number,
  z: number,
  r: number,
): { y: number; slopeLight: number; heightNorm: number } {
  // Low-relief grounded winter earth (max ~0.42 relief) with clean astrolabe clearing for r < 5.6
  const clearing = smoothstep(5.0, 9.6, r);
  const w1 = Math.sin(x * 0.21 + z * 0.14) * 0.5 + 0.5;
  const w2 = Math.cos(x * 0.13 - z * 0.24 + 0.8) * 0.5 + 0.5;
  const w3 = Math.sin(r * 0.34 - Math.atan2(z, x) * 2.0) * 0.5 + 0.5;
  const wave = w1 * 0.46 + w2 * 0.34 + w3 * 0.2;
  const y = TREE_BOTTOM_Y - 0.12 + clearing * (wave * 0.42 - 0.04);
  const slopeLight = Math.max(0.15, Math.min(1.0, 0.28 + wave * 0.62));
  return { y, slopeLight, heightNorm: wave };
}
