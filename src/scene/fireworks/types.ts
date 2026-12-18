import type * as THREE from "three/webgpu";

export const FIREWORK_SLOTS = 10;
export const PARTICLES_PER_SLOT = 2400;
export const TOTAL_FIREWORK_PARTICLES = FIREWORK_SLOTS * PARTICLES_PER_SLOT;
export const ROCKET_TRAIL_STEPS = 14;

export type ChaoticBurstStyle = 0 | 1 | 2 | 3 | 4;

export interface PendingRocket {
  active: boolean;
  age: number;
  duration: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  wobbleFreq: number;
  wobbleAmp: number;
  wobblePhase: number;
  style: ChaoticBurstStyle;
  seed: number;
  colorA: THREE.Color;
  colorB: THREE.Color;
  colorC: THREE.Color;
}

export interface QueuedBurst {
  originX: number;
  originY: number;
  originZ: number;
  style: ChaoticBurstStyle;
  seed: number;
  colorA: THREE.Color;
  colorB: THREE.Color;
  colorC: THREE.Color;
}
