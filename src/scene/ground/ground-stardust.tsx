import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { hashBlur } from "three/addons/tsl/display/hashBlur.js";
import type Node from "three/src/nodes/core/Node.js";
import {
  atan,
  clamp,
  color,
  cos,
  exp,
  float,
  Fn,
  If,
  instancedBufferAttribute,
  instanceIndex,
  length,
  max,
  mix,
  mod,
  mx_noise_float,
  PI,
  positionLocal,
  positionWorld,
  pow,
  reflector,
  screenUV,
  sin,
  smoothstep,
  storage,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { mulberry32, TREE_BOTTOM_Y } from "@/lib/math.ts";
import { sceneClock } from "@/store/use-scene-store.ts";
import { curlNoise3D, pinpointDiscMask, starGlintMask } from "@/tsl/noise.ts";
import { asWebGPURenderer, createInstancedSprite } from "@/tsl/sprite.ts";

function normalizeSafeXZ(xz: Node<"vec2">) {
  const len = max(length(xz), float(0.001));
  return xz.div(len);
}

/**
 * Evaluates wind-carved sastrugi drift ridge intensity in [0, 1] for pure-particle snow veins.
 */
function sampleFrostVein(x: number, z: number, r: number): number {
  const w1 = Math.sin(x * 0.22 + z * 0.14 + Math.cos(z * 0.09) * 1.4);
  const w2 = Math.cos(x * 0.13 - z * 0.27 + Math.sin(x * 0.08) * 1.1);
  const swirl = Math.sin(r * 0.34 - Math.atan2(z, x) * 2.0);
  const combined = w1 * 0.48 + w2 * 0.34 + swirl * 0.18;
  return Math.max(0, Math.min(1, combined * 0.5 + 0.5));
}

export function GroundStardust() {
  const { gl, size } = useThree();

  const isMobile = size.width < 768;
  const frostCount = isMobile ? 12000 : 26000;
  const emberCount = isMobile ? 220 : 420;

  const uTime = useMemo(() => uniform(0), []);
  const uDt = useMemo(() => uniform(0.016), []);
  const uFloorGlow = useMemo(() => uniform(0.35), []);
  const uScatter = useMemo(() => uniform(0), []);
  const uTreble = useMemo(() => uniform(0), []);
  const uPrimary = useMemo(() => uniform(new THREE.Color(THEME.primary)), []);
  const uAccent = useMemo(() => uniform(new THREE.Color(THEME.accent)), []);
  const uTip = useMemo(() => uniform(new THREE.Color(THEME.tip)), []);

  // 1. Real-time frosted dark black-ice mirror (zero grey solid slab, seamless void horizon)
  const { groundReflector, mirrorMat } = useMemo(() => {
    const refl = reflector({
      resolutionScale: isMobile ? 0.32 : 0.42,
      bounces: false,
    });

    const iceRipple = vec2(
      mx_noise_float(vec3(positionWorld.xz.mul(0.85), float(1.7))),
      mx_noise_float(vec3(positionWorld.xz.mul(0.85).add(4.3), float(2.9))),
    ).mul(0.0068);
    refl.uvNode = screenUV.flipX().add(iceRipple);

    const blurredRefl = hashBlur(refl, float(0.011), { repeats: 12 });
    const r = length(positionWorld.xz);
    const radialFade = exp(r.mul(r).mul(-0.0052));
    const iceTint = color("#8ab6e0");

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // Subtle frosted ice sheen; black void reflects zero light so horizon stays seamless
    mat.colorNode = blurredRefl.rgb
      .mul(iceTint)
      .mul(radialFade)
      .mul(float(0.45).add(uFloorGlow.mul(0.28)));
    mat.opacityNode = clamp(radialFade.mul(0.9), 0.0, 1.0);

    return { groundReflector: refl, mirrorMat: mat };
  }, [isMobile, uFloorGlow]);

  // 2. Pure-particle wind-swept frost-drift contours (dark glassy lanes alternating with snow veins)
  const frostSprite = useMemo(() => {
    const rand = mulberry32(822026);
    const posArr = new Float32Array(frostCount * 3);
    const seedArr = new Float32Array(frostCount * 4);

    let placed = 0;
    let guard = 0;
    while (placed < frostCount && guard < frostCount * 6) {
      guard++;
      const angle = rand() * Math.PI * 2;
      const u = rand();
      const r = u < 0.14 ? 4.65 + rand() * 1.4 : 4.8 + Math.pow(rand(), 0.72) * 24.0;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const vein = sampleFrostVein(x, z, r);
      const rimBias = r < 6.4 ? 0.32 : 0.0;
      const keepProb = Math.pow(Math.max(0, vein - 0.34 + rimBias), 1.45) * 1.9;
      if (u >= 0.14 && rand() > keepProb) continue;

      posArr[placed * 3] = x;
      posArr[placed * 3 + 1] = TREE_BOTTOM_Y - 0.02 + (vein * 0.08 + rand() * 0.03);
      posArr[placed * 3 + 2] = z;

      seedArr[placed * 4] = rand();
      seedArr[placed * 4 + 1] = 0.012 + Math.pow(rand(), 2.2) * 0.02; // 1.2..3.2cm crisp frost dust
      seedArr[placed * 4 + 2] = 0.35 + vein * 0.65;
      seedArr[placed * 4 + 3] = r;
      placed++;
    }

    const posAttr = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(posArr, 3),
      "vec3",
    );
    const seedAttr = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(seedArr, 4),
      "vec4",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const twinkle = sin(uTime.mul(2.1).add(seedAttr.x.mul(36.0)))
      .mul(0.5)
      .add(0.5);
    const glint = pow(twinkle, float(4.2)).mul(float(0.55).add(uTreble.mul(0.65)));
    const distFade = float(1.0).sub(smoothstep(13.0, 27.5, seedAttr.w));
    const scatterSpread = float(1.0).add(uScatter.mul(0.22));
    const centerBounce = exp(seedAttr.w.mul(-0.18)).mul(0.45).mul(uFloorGlow);

    const frostCol = mix(color("#4d6e96"), uTip, glint.mul(0.65).add(centerBounce.mul(0.45)));
    const alpha = pinpointDiscMask()
      .mul(distFade)
      .mul(seedAttr.z)
      .mul(float(0.18).add(glint.mul(0.48)).add(centerBounce.mul(0.22)));

    mat.positionNode = vec3(posAttr.x.mul(scatterSpread), posAttr.y, posAttr.z.mul(scatterSpread));
    mat.scaleNode = vec2(seedAttr.y.mul(float(0.85).add(glint.mul(0.45))));
    mat.colorNode = frostCol.mul(0.72);
    mat.opacityNode = clamp(alpha, 0.0, 0.72);

    return createInstancedSprite(mat, placed);
  }, [frostCount, uTime, uTreble, uFloorGlow, uScatter, uTip]);

  // 3. Hairline precision astrolabe rings flush with black ice
  const astrolabeMat = useMemo(() => {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const p = uv().sub(0.5).mul(2.0);
    const r = length(p);
    const theta = atan(positionLocal.z, positionLocal.x);

    const ring1 = exp(pow(r.sub(0.36).div(0.0045), 2.0).negate());
    const ring2 = exp(pow(r.sub(0.68).div(0.005), 2.0).negate());
    const ring3 = exp(pow(r.sub(0.94).div(0.0055), 2.0).negate());

    const ticks = pow(max(cos(theta.mul(48.0).add(uTime.mul(0.08))), float(0.0)), float(26.0)).mul(
      exp(pow(r.sub(0.81).div(0.045), 2.0).negate()),
    );
    const sweep = pow(max(sin(theta.mul(2.0).sub(uTime.mul(0.35))), float(0.0)), float(8.0)).mul(
      ring2.add(ring3),
    );

    const pattern = ring1
      .mul(0.2)
      .add(ring2.mul(0.28))
      .add(ring3.mul(0.38))
      .add(ticks.mul(0.22))
      .add(sweep.mul(0.32));

    const col = mix(uPrimary, uAccent, smoothstep(0.45, 0.94, r).mul(0.42));
    const alpha = clamp(pattern.mul(uFloorGlow).mul(float(1.0).sub(uScatter.mul(0.65))), 0.0, 0.34);

    mat.colorNode = col.mul(0.75);
    mat.opacityNode = alpha;
    return mat;
  }, [uTime, uFloorGlow, uScatter, uPrimary, uAccent]);

  // 4. Delicate GPU-Compute Rising Embers from astrolabe rim
  const { emberSprite, emberCompute } = useMemo(() => {
    const rand = mulberry32(99071);
    const posArr = new Float32Array(emberCount * 3);
    const velArr = new Float32Array(emberCount * 3);
    const seedArr = new Float32Array(emberCount * 4);

    for (let i = 0; i < emberCount; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.3 + rand() * 3.6;
      const y = TREE_BOTTOM_Y + rand() * 5.8;
      posArr[i * 3] = Math.cos(a) * r;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = Math.sin(a) * r;

      velArr[i * 3] = (rand() - 0.5) * 0.16;
      velArr[i * 3 + 1] = 0.2 + rand() * 0.42;
      velArr[i * 3 + 2] = (rand() - 0.5) * 0.16;

      seedArr[i * 4] = rand();
      seedArr[i * 4 + 1] = 0.024 + rand() * 0.036;
      seedArr[i * 4 + 2] = rand() < 0.5 ? -1.0 : 1.0;
      seedArr[i * 4 + 3] = 0.5 + rand() * 0.7;
    }

    const posBuf = storage(
      new THREE.StorageInstancedBufferAttribute(posArr, 3),
      "vec3",
      emberCount,
    );
    const velBuf = storage(
      new THREE.StorageInstancedBufferAttribute(velArr, 3),
      "vec3",
      emberCount,
    );
    const seedBuf = storage(
      new THREE.StorageInstancedBufferAttribute(seedArr, 4),
      "vec4",
      emberCount,
    );

    const computeNode = Fn(() => {
      const p = posBuf.element(instanceIndex).toVar();
      const v = velBuf.element(instanceIndex).toVar();
      const s = seedBuf.element(instanceIndex);

      const swirl = curlNoise3D(p.mul(0.28).add(vec3(0.0, uTime.mul(-0.18), 0.0)));
      const radialDir = normalizeSafeXZ(p.xz);
      const tangent = vec3(radialDir.y.negate(), float(0.0), radialDir.x).mul(s.z);

      v.addAssign(swirl.mul(0.5).add(tangent.mul(0.28)).mul(uDt));
      v.y = mix(v.y, float(0.3).add(s.w.mul(0.4)), uDt.mul(1.8));
      v.xz.mulAssign(float(1.0).sub(uDt.mul(0.9)));

      p.addAssign(v.mul(uDt));

      If(p.y.greaterThan(float(TREE_BOTTOM_Y + 6.2)), () => {
        const ang = s.x.mul(PI.mul(2.0)).add(uTime.mul(s.z).mul(0.7));
        const rad = float(1.4).add(mod(s.x.mul(13.7).add(uTime.mul(0.1)), float(3.4)));
        p.x = cos(ang).mul(rad);
        p.y = float(TREE_BOTTOM_Y + 0.04);
        p.z = sin(ang).mul(rad);
        v.xyz = vec3(0.0, 0.28, 0.0);
      });

      posBuf.element(instanceIndex).assign(p);
      velBuf.element(instanceIndex).assign(v);
    })().compute(emberCount);

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const pAttr = posBuf.toAttribute();
    const sAttr = seedBuf.toAttribute();
    const heightNorm = clamp(pAttr.y.sub(float(TREE_BOTTOM_Y)).div(float(6.0)), 0.0, 1.0);
    const fadeEnv = smoothstep(0.0, 0.14, heightNorm).mul(
      float(1.0).sub(smoothstep(0.55, 1.0, heightNorm)),
    );
    const flicker = sin(uTime.mul(3.5).add(sAttr.x.mul(28.0)))
      .mul(0.28)
      .add(0.72);
    const mask = starGlintMask();

    const col = mix(uPrimary, uAccent, smoothstep(0.35, 0.85, sAttr.x));
    const alpha = mask.mul(fadeEnv).mul(flicker).mul(uFloorGlow).mul(0.55);

    mat.positionNode = pAttr;
    mat.scaleNode = vec2(sAttr.y.mul(float(0.85).add(flicker.mul(0.3))));
    mat.colorNode = col.mul(1.25);
    mat.opacityNode = alpha;

    return {
      emberSprite: createInstancedSprite(mat, emberCount),
      emberCompute: computeNode,
    };
  }, [emberCount, uTime, uDt, uFloorGlow, uPrimary, uAccent]);

  useEffect(() => {
    return () => {
      groundReflector.dispose();
      mirrorMat.dispose();
      frostSprite.material.dispose();
      astrolabeMat.dispose();
      emberSprite.material.dispose();
    };
  }, [groundReflector, mirrorMat, frostSprite, astrolabeMat, emberSprite]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    uTime.value = state.clock.elapsedTime;
    uDt.value = dt;
    uFloorGlow.value = sceneClock.floorGlow;
    uScatter.value = sceneClock.scatterValue;
    uTreble.value = sceneClock.audioTreble;

    if (sceneClock.floorGlow > 0.02) {
      void asWebGPURenderer(gl).compute(emberCompute);
    }
  });

  return (
    <group>
      <mesh
        position={[0, TREE_BOTTOM_Y - 0.03, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={mirrorMat}
        renderOrder={-2}
      >
        <primitive object={groundReflector.target} />
        <planeGeometry args={[68, 68]} />
      </mesh>
      <primitive object={frostSprite} />
      <mesh
        position={[0, TREE_BOTTOM_Y - 0.015, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={astrolabeMat}
      >
        <planeGeometry args={[9.4, 9.4]} />
      </mesh>
      <primitive object={emberSprite} />
    </group>
  );
}
