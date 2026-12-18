import type Node from "three/src/nodes/core/Node.js";
import {
  abs,
  atan,
  clamp,
  dot,
  exp,
  float,
  max,
  modelViewMatrix,
  mx_noise_vec3,
  pow,
  smoothstep,
  uv,
  vec3,
  vec4,
} from "three/tsl";

/**
 * Divergence-free 3D Curl Noise derived via finite differences of mx_noise_vec3.
 * Produces organic swirling eddies for blizzard wind, rising embers, and chaotic fireworks.
 */
export function curlNoise3D(p: Node<"vec3">) {
  const eps = float(0.08);
  const nPx = mx_noise_vec3(p.add(vec3(eps, 0.0, 0.0)));
  const nNx = mx_noise_vec3(p.sub(vec3(eps, 0.0, 0.0)));
  const nPy = mx_noise_vec3(p.add(vec3(0.0, eps, 0.0)));
  const nNy = mx_noise_vec3(p.sub(vec3(0.0, eps, 0.0)));
  const nPz = mx_noise_vec3(p.add(vec3(0.0, 0.0, eps)));
  const nNz = mx_noise_vec3(p.sub(vec3(0.0, 0.0, eps)));

  const dFdy = nPy.sub(nNy);
  const dFdz = nPz.sub(nNz);
  const dFdx = nPx.sub(nNx);

  const x = dFdy.z.sub(dFdz.y);
  const y = dFdz.x.sub(dFdx.z);
  const z = dFdx.y.sub(dFdy.x);
  return vec3(x, y, z).div(eps.mul(2.0));
}

/**
 * Circular sprite mask with crisp glowing pinpoint core and soft ambient halo.
 */
export function softDiscMask() {
  const c = uv().sub(0.5);
  const d = c.length();
  const edge = float(1.0).sub(smoothstep(0.32, 0.5, d));
  const core = exp(d.mul(d).mul(-22.0));
  const halo = exp(d.mul(d).mul(-5.2)).mul(0.32);
  return core.add(halo).mul(edge);
}

/**
 * High-contrast pinpoint diamond sprite mask for dark-luxury pine needles & stardust.
 * Eliminates muddy additive stacking while keeping crisp luminous jewel needles.
 */
export function pinpointDiscMask() {
  const c = uv().sub(0.5);
  const d = c.length();
  const edge = float(1.0).sub(smoothstep(0.28, 0.48, d));
  const core = exp(d.mul(d).mul(-38.0));
  const halo = exp(d.mul(d).mul(-10.0)).mul(0.18);
  return core.add(halo).mul(edge);
}

/**
 * Crisp 4-point diffraction star glint for focal jewels, lanterns, and bright stars.
 */
export function starGlintMask() {
  const c = uv().sub(0.5);
  const d = c.length();
  const edge = float(1.0).sub(smoothstep(0.38, 0.5, d));
  const core = exp(d.mul(d).mul(-28.0));
  const spikeH = exp(abs(c.y).mul(38.0).negate()).mul(exp(abs(c.x).mul(5.2).negate()));
  const spikeV = exp(abs(c.x).mul(38.0).negate()).mul(exp(abs(c.y).mul(5.2).negate()));
  return core.add(spikeH.add(spikeV).mul(0.65)).mul(edge);
}

/**
 * Crisp miniature crystal diamond/hex ice flake SDF (never a blurry cloud puff).
 */
export function crystalFlakeMask() {
  const c = uv().sub(0.5);
  const d = c.length();
  const hexDist = max(abs(c.x).mul(0.866025).add(abs(c.y).mul(0.5)), abs(c.y));
  const rim = float(1.0).sub(smoothstep(0.16, 0.44, hexDist));
  const core = exp(d.mul(d).mul(-32.0));
  const glint = pow(clamp(float(1.0).sub(abs(c.x).add(abs(c.y)).mul(1.8)), 0.0, 1.0), 2.5).mul(
    0.55,
  );
  return core.add(glint).mul(rim);
}

/**
 * Velocity-aligned plasma streak mask for chaotic firework ribbons and fast sparks.
 * Expects sprite rotationNode aligned along screen-space velocity (+X axis = leading head).
 */
export function velocityStreakMask() {
  const c = uv().sub(0.5);
  const edge = float(1.0).sub(smoothstep(0.42, 0.5, c.length()));
  // Elongated along X with bright leading head shifted slightly forward
  const headDist = c.x.sub(0.1).mul(c.x.sub(0.1)).mul(16.0).add(c.y.mul(c.y).mul(48.0));
  const bodyDist = c.x.mul(c.x).mul(4.5).add(c.y.mul(c.y).mul(38.0));
  const head = exp(headDist.negate()).mul(1.25);
  const streak = exp(bodyDist.negate()).mul(0.75);
  return head.add(streak).mul(edge);
}

/**
 * Computes screen-space rotation angle (in radians) from a 3D world velocity vector
 * so SpriteNodeMaterial aligns particles dynamically along their travel direction.
 */
export function velocityScreenAngle(vel: Node<"vec3">) {
  const viewVel = modelViewMatrix.mul(vec4(vel, 0.0)).xyz;
  const safeX = viewVel.x.add(0.0001);
  return atan(viewVel.y, safeX);
}

/**
 * Fast scalar dot-product helper exposed for Fresnel / lighting nodes.
 */
export function fresnelTerm(normalDir: Node<"vec3">, viewDir: Node<"vec3">, powerVal: number) {
  return pow(clamp(float(1.0).sub(max(dot(normalDir, viewDir), 0.0)), 0.0, 1.0), powerVal);
}
