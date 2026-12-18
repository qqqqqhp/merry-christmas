import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import type { ChaoticBurstStyle, PendingRocket } from "@/scene/fireworks/types.ts";

// Arcane & spectral secondary hues mixed with theme colors for mysterious chaotic bursts
const ARCANE_ACCENTS = [
  "#9d7bff", // astral violet
  "#4cf5d2", // northern emerald plasma
  "#ff87b2", // nebula rose
  "#70d8ff", // glacial cyan
  "#ffd98e", // molten gold ember
  "#c6b8ff", // moonlight lavender
];

export function pickChaoticBurstStyle(): ChaoticBurstStyle {
  return Math.floor(Math.random() * 5) as ChaoticBurstStyle;
}

export function pickArcanePaletteTriplet(): {
  colorA: THREE.Color;
  colorB: THREE.Color;
  colorC: THREE.Color;
} {
  const themePool = THEME.fireworkColors;
  const pickTheme = () => themePool[Math.floor(Math.random() * themePool.length)];
  const pickArcane = () => ARCANE_ACCENTS[Math.floor(Math.random() * ARCANE_ACCENTS.length)];

  return {
    colorA: new THREE.Color(pickTheme()),
    colorB: new THREE.Color(pickArcane()),
    colorC: new THREE.Color(Math.random() < 0.25 ? THEME.tip : pickArcane()),
  };
}

export function createCrookedRocket(options?: {
  isSalvo?: boolean;
  angleBias?: number;
}): PendingRocket {
  const angleBias = options?.angleBias ?? (Math.random() - 0.5) * (options?.isSalvo ? 2.1 : 1.75);
  const dist = options?.isSalvo ? 9.5 + Math.random() * 6.5 : 8.5 + Math.random() * 7.5;
  const targetX = Math.sin(angleBias) * dist;
  const targetZ = -Math.cos(angleBias) * (5.5 + Math.random() * 5.0) - 3.5;
  const targetY = options?.isSalvo ? 6.6 + Math.random() * 4.4 : 6.2 + Math.random() * 4.4;

  const { colorA, colorB, colorC } = pickArcanePaletteTriplet();

  return {
    active: true,
    age: 0,
    duration: 0.62 + Math.random() * 0.34,
    startX: targetX * (0.68 + Math.random() * 0.2),
    startY: -4.2,
    startZ: targetZ * 0.92,
    targetX,
    targetY,
    targetZ,
    wobbleFreq: 7.5 + Math.random() * 6.5,
    wobbleAmp: 0.28 + Math.random() * 0.35,
    wobblePhase: Math.random() * Math.PI * 2,
    style: pickChaoticBurstStyle(),
    seed: Math.random() * 1000,
    colorA,
    colorB,
    colorC,
  };
}

export function evaluateRocketPosition(
  rocket: PendingRocket,
  tNorm: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const eased = 1 - Math.pow(1 - Math.max(0, Math.min(1, tNorm)), 2.2);
  const envelope = Math.sin(Math.max(0, Math.min(1, tNorm)) * Math.PI);
  const wobbleX =
    Math.sin(tNorm * rocket.wobbleFreq + rocket.wobblePhase) * rocket.wobbleAmp * envelope;
  const wobbleZ =
    Math.cos(tNorm * rocket.wobbleFreq * 0.8 + rocket.wobblePhase) *
    rocket.wobbleAmp *
    0.7 *
    envelope;

  out.set(
    THREE.MathUtils.lerp(rocket.startX, rocket.targetX, eased) + wobbleX,
    THREE.MathUtils.lerp(rocket.startY, rocket.targetY, eased),
    THREE.MathUtils.lerp(rocket.startZ, rocket.targetZ, eased) + wobbleZ,
  );
  return out;
}
