import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type Node from "three/src/nodes/core/Node.js";
import {
  abs,
  clamp,
  cos,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  instancedBufferAttribute,
  instanceIndex,
  length,
  max,
  mix,
  mod,
  PI,
  pow,
  sin,
  smoothstep,
  sqrt,
  storage,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { soundEngine } from "@/audio/sound-engine.ts";
import {
  createCrookedRocket,
  evaluateRocketPosition,
  pickArcanePaletteTriplet,
  pickChaoticBurstStyle,
} from "@/scene/fireworks/burst-patterns.ts";
import {
  FIREWORK_SLOTS,
  PARTICLES_PER_SLOT,
  type PendingRocket,
  type QueuedBurst,
  ROCKET_TRAIL_STEPS,
  TOTAL_FIREWORK_PARTICLES,
} from "@/scene/fireworks/types.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import { curlNoise3D, softDiscMask, velocityScreenAngle, velocityStreakMask } from "@/tsl/noise.ts";
import { asWebGPURenderer, createInstancedSprite } from "@/tsl/sprite.ts";

function tslRand(seed: Node<"float">, salt: number) {
  return fract(sin(seed.mul(12.9898).add(salt * 78.233)).mul(43758.5453));
}

export function FireworksShow() {
  const fireworkFrequency = useSceneStore((s) => s.config.fireworkFrequency);
  const fireworkSalvoNonce = useSceneStore((s) => s.fireworkSalvoNonce);
  const { gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);

  const rocketsRef = useRef<PendingRocket[]>([]);
  const burstQueueRef = useRef<QueuedBurst[]>([]);
  const slotCursorRef = useRef(0);
  const triggerCounterRef = useRef(1);
  const nextAutoTimerRef = useRef(0.5);
  const lastSalvoNonceRef = useRef(fireworkSalvoNonce);

  // GPU Compute spawn & simulation uniforms
  const uTime = useMemo(() => uniform(0), []);
  const uDt = useMemo(() => uniform(0.016), []);
  const uSpawnSlot = useMemo(() => uniform(-1), []);
  const uSpawnTriggerId = useMemo(() => uniform(0), []);
  const uSpawnOrigin = useMemo(() => uniform(new THREE.Vector3(0, 8, -8)), []);
  const uSpawnStyle = useMemo(() => uniform(0), []);
  const uSpawnSeed = useMemo(() => uniform(1), []);
  const uSpawnColorA = useMemo(() => uniform(new THREE.Color("#6be2ff")), []);
  const uSpawnColorB = useMemo(() => uniform(new THREE.Color("#9d7bff")), []);
  const uSpawnColorC = useMemo(() => uniform(new THREE.Color("#ffd98e")), []);

  // 1. 100% GPU-Compute Chaotic Fireworks System (24,000 particles across 10 self-spawning slots)
  const { fwSprite, fwCompute } = useMemo(() => {
    const posArr = new Float32Array(TOTAL_FIREWORK_PARTICLES * 3);
    const velArr = new Float32Array(TOTAL_FIREWORK_PARTICLES * 3);
    // [age, maxLife, baseSize, splitFlag] — start expired (age = 10, maxLife = 1)
    const metaArr = new Float32Array(TOTAL_FIREWORK_PARTICLES * 4);
    for (let i = 0; i < TOTAL_FIREWORK_PARTICLES; i++) {
      metaArr[i * 4] = 10.0;
      metaArr[i * 4 + 1] = 1.0;
    }
    const colorArr = new Float32Array(TOTAL_FIREWORK_PARTICLES * 4);

    const posBuf = storage(
      new THREE.StorageInstancedBufferAttribute(posArr, 3),
      "vec3",
      TOTAL_FIREWORK_PARTICLES,
    );
    const velBuf = storage(
      new THREE.StorageInstancedBufferAttribute(velArr, 3),
      "vec3",
      TOTAL_FIREWORK_PARTICLES,
    );
    const metaBuf = storage(
      new THREE.StorageInstancedBufferAttribute(metaArr, 4),
      "vec4",
      TOTAL_FIREWORK_PARTICLES,
    );
    const colorBuf = storage(
      new THREE.StorageInstancedBufferAttribute(colorArr, 4),
      "vec4",
      TOTAL_FIREWORK_PARTICLES,
    );

    const computeNode = Fn(() => {
      const idxF = float(instanceIndex);
      const slotIdx = floor(idxF.div(float(PARTICLES_PER_SLOT)));
      const localIdx = mod(idxF, float(PARTICLES_PER_SLOT));
      const u = localIdx.div(float(PARTICLES_PER_SLOT));

      const p = posBuf.element(instanceIndex).toVar();
      const v = velBuf.element(instanceIndex).toVar();
      const m = metaBuf.element(instanceIndex).toVar();
      const c = colorBuf.element(instanceIndex).toVar();

      const seedBase = idxF.mul(0.0137).add(uSpawnSeed);
      const h1 = tslRand(seedBase, 1.13);
      const h2 = tslRand(seedBase, 2.71);
      const h3 = tslRand(seedBase, 4.39);
      const h4 = tslRand(seedBase, 7.91);

      // Self-spawn directly on the GPU when this slot receives a new trigger ID
      const isTargetSlot = abs(slotIdx.sub(uSpawnSlot)).lessThan(0.25);
      const isNewTrigger = abs(c.w.sub(uSpawnTriggerId)).greaterThan(0.25);

      If(uSpawnSlot.greaterThanEqual(0.0).and(isTargetSlot).and(isNewTrigger), () => {
        const theta = h1.mul(PI.mul(2.0));
        const cosPhi = h2.mul(2.0).sub(1.0);
        const sinPhi = sqrt(max(float(0.0001), float(1.0).sub(cosPhi.mul(cosPhi))));
        const sphereDir = vec3(cos(theta).mul(sinPhi), cosPhi, sin(theta).mul(sinPhi));

        const initVel = sphereDir.mul(float(5.0).add(h3.mul(9.5))).toVar();
        const burstCenter = uSpawnOrigin
          .add(vec3(h1.sub(0.5), h2.sub(0.5), h3.sub(0.5)).mul(0.42))
          .toVar();

        // Style 0: Abyssal Vortex (twisted spiral arms + hovering dust)
        If(uSpawnStyle.lessThan(0.5), () => {
          const arm = floor(h4.mul(5.0));
          const twistAng = arm.mul(1.2566).add(u.mul(12.5)).add(h1.sub(0.5).mul(0.65));
          const tilt = h2.sub(0.5).mul(1.25);
          const spd = float(4.2).add(pow(u, float(0.6)).mul(11.5));
          initVel.assign(
            vec3(cos(twistAng), tilt.add(sin(twistAng.mul(2.0)).mul(0.32)), sin(twistAng)).mul(spd),
          );
        });

        // Style 1: Serpentine Tendrils (11 irregular sinuous streamer jets)
        If(uSpawnStyle.greaterThanEqual(0.5).and(uSpawnStyle.lessThan(1.5)), () => {
          const jetId = floor(h4.mul(11.0));
          const jetTheta = tslRand(jetId.add(uSpawnSeed), 3.1).mul(PI.mul(2.0));
          const jetPhi = tslRand(jetId.add(uSpawnSeed), 5.7).mul(1.8).sub(0.9);
          const coreDir = vec3(
            cos(jetTheta).mul(cos(jetPhi)),
            sin(jetPhi).add(0.15),
            sin(jetTheta).mul(cos(jetPhi)),
          );
          const spread = vec3(h1.sub(0.5), h2.sub(0.5), h3.sub(0.5)).mul(0.55);
          const jetSpd = float(6.0).add(pow(h2, float(0.5)).mul(11.5));
          initVel.assign(coreDir.add(spread).mul(jetSpd));
        });

        // Style 2: Twin-Core Shattered Nebula (off-center dual rupture)
        If(uSpawnStyle.greaterThanEqual(1.5).and(uSpawnStyle.lessThan(2.5)), () => {
          const side = h4.greaterThan(0.5).select(float(1.0), float(-1.0));
          burstCenter.x.addAssign(side.mul(1.85));
          burstCenter.y.addAssign(side.mul(0.65));
          const twinDir = sphereDir.add(vec3(side.mul(0.28), 0.0, 0.0));
          const spd = h3
            .lessThan(0.22)
            .select(float(2.4).add(h1.mul(4.2)), float(7.0).add(h1.mul(9.8)));
          initVel.assign(twinDir.mul(spd));
        });

        // Style 3: Crackling Arcane Storm (fast erratic needles + delayed fork impulses)
        If(uSpawnStyle.greaterThanEqual(2.5).and(uSpawnStyle.lessThan(3.5)), () => {
          const wildSpd = float(5.5).add(pow(h3, float(0.45)).mul(14.5));
          initVel.assign(sphereDir.mul(wildSpd));
        });

        // Style 4: Spectral Rift (tilted warped 3D plasma tear)
        If(uSpawnStyle.greaterThanEqual(3.5), () => {
          const arcAng = theta.mul(0.85).add(uSpawnSeed);
          const riftDir = vec3(
            cos(arcAng).mul(1.15),
            sin(arcAng.mul(2.0)).mul(0.62).add(h2.sub(0.5).mul(0.75)),
            sin(arcAng).mul(1.05),
          ).add(sphereDir.mul(0.55));
          initVel.assign(riftDir.mul(float(5.0).add(h3.mul(10.5))));
        });

        // Pre-spread slightly outward along initial trajectory so newborn bursts never stack into a solid white block
        const velLen = max(length(initVel), float(0.01));
        p.assign(burstCenter.add(initVel.div(velLen).mul(float(0.42).add(h1.mul(0.75)))));
        v.assign(initVel);

        const lifeVal = float(1.75).add(h3.mul(1.65));
        const sizeVal = h4
          .greaterThan(0.84)
          .select(float(0.16).add(h1.mul(0.11)), float(0.065).add(h1.mul(0.075)));
        const canSplit = h4.greaterThan(0.55).select(float(1.0), float(0.0));
        m.assign(vec4(0.0, lifeVal, sizeVal, canSplit));

        const colMix = mix(uSpawnColorA, mix(uSpawnColorB, uSpawnColorC, h3), h2);
        c.assign(vec4(colMix, uSpawnTriggerId));
      });

      // Active GPU Physics Simulation
      If(m.x.lessThan(m.y), () => {
        m.x.addAssign(uDt);
        const ageNorm = m.x.div(max(m.y, float(0.01)));

        // Strong 3D Curl Turbulence pulls trails into sinuous chaotic tendrils
        const curl = curlNoise3D(p.mul(0.24).add(vec3(0.0, uTime.mul(0.24), h1.mul(4.5))));
        const dragRate = mix(float(0.92), float(2.45), h3);
        const grav = mix(float(2.35), float(0.68), h2); // fast sparks arc down, ghostly ash hovers

        v.addAssign(
          curl
            .mul(4.2)
            .add(vec3(0.0, grav.negate(), 0.0))
            .mul(uDt),
        );
        v.mulAssign(max(float(0.0), float(1.0).sub(dragRate.mul(uDt))));

        // Unpredictable delayed secondary crackle impulses
        const splitThreshold = float(0.32).add(h4.mul(0.3));
        If(m.w.greaterThan(0.5).and(ageNorm.greaterThan(splitThreshold)), () => {
          m.w.assign(float(-1.0));
          const joltDir = curl.add(vec3(h2.sub(0.5), h3.sub(0.3), h1.sub(0.5)).mul(2.4));
          const joltLen = max(length(joltDir), float(0.01));
          v.addAssign(joltDir.div(joltLen).mul(float(4.2).add(h2.mul(5.8))));
          c.xyz.mulAssign(1.45);
        });

        p.addAssign(v.mul(uDt));
      });

      posBuf.element(instanceIndex).assign(p);
      velBuf.element(instanceIndex).assign(v);
      metaBuf.element(instanceIndex).assign(m);
      colorBuf.element(instanceIndex).assign(c);
    })().compute(TOTAL_FIREWORK_PARTICLES);

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const pAttr = posBuf.toAttribute();
    const vAttr = velBuf.toAttribute();
    const mAttr = metaBuf.toAttribute();
    const cAttr = colorBuf.toAttribute();

    const alive = mAttr.x.lessThan(mAttr.y);
    const lifeNorm = clamp(mAttr.x.div(max(mAttr.y, float(0.001))), 0.0, 1.0);
    const env = smoothstep(0.0, 0.05, lifeNorm).mul(pow(float(1.0).sub(lifeNorm), float(1.12)));

    // Erratic strobe crackle in late life for chaotic energy
    const strobeSeed = fract(sin(float(instanceIndex).mul(0.73).add(uTime.mul(22.0))).mul(4375.3));
    const lateStrobe = smoothstep(0.45, 0.85, lifeNorm).mul(
      strobeSeed.greaterThan(0.72).select(float(1.45), float(0.72)),
    );
    const shimmer = mix(float(1.0), lateStrobe, smoothstep(0.42, 0.9, lifeNorm));

    const speed = length(vAttr);
    const width = mAttr.z.mul(0.56).mul(float(1.12).sub(lifeNorm.mul(0.42)));
    const stretch = width.mul(float(1.45).add(clamp(speed.mul(0.38), 0.0, 3.8)));

    // Attenuate dense early core stacking while keeping expanded plumes vivid & colorful
    const expandAtten = smoothstep(0.0, 0.22, lifeNorm).mul(0.55).add(0.45);
    const mask = velocityStreakMask();
    const hotCore = mix(cAttr.xyz, vec3(1.0, 0.98, 0.95), exp(lifeNorm.mul(-12.0)).mul(0.14));
    const finalAlpha = alive.select(
      mask.mul(env).mul(shimmer).mul(expandAtten).mul(0.56),
      float(0.0),
    );

    mat.positionNode = pAttr;
    mat.rotationNode = velocityScreenAngle(vAttr);
    mat.scaleNode = vec2(stretch, width);
    mat.colorNode = hotCore.mul(1.38);
    mat.opacityNode = clamp(finalAlpha, 0.0, 0.94);

    return {
      fwSprite: createInstancedSprite(mat, TOTAL_FIREWORK_PARTICLES),
      fwCompute: computeNode,
    };
  }, [
    uTime,
    uDt,
    uSpawnSlot,
    uSpawnTriggerId,
    uSpawnOrigin,
    uSpawnStyle,
    uSpawnSeed,
    uSpawnColorA,
    uSpawnColorB,
    uSpawnColorC,
  ]);

  // 2. Crooked Rising Rockets (compact 140-instance SpriteNodeMaterial)
  const rocketCount = FIREWORK_SLOTS * ROCKET_TRAIL_STEPS;
  const {
    rocketSprite,
    rocketPosAttr,
    rocketPosArr,
    rocketMetaAttr,
    rocketMetaArr,
    rocketColAttr,
    rocketColArr,
  } = useMemo(() => {
    const pArr = new Float32Array(rocketCount * 3);
    const mArr = new Float32Array(rocketCount * 2); // [size, alpha]
    const cArr = new Float32Array(rocketCount * 3);

    const pInst = new THREE.InstancedBufferAttribute(pArr, 3);
    const mInst = new THREE.InstancedBufferAttribute(mArr, 2);
    const cInst = new THREE.InstancedBufferAttribute(cArr, 3);

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const iPos = instancedBufferAttribute<"vec3">(pInst, "vec3");
    const iMeta = instancedBufferAttribute<"vec2">(mInst, "vec2");
    const iCol = instancedBufferAttribute<"vec3">(cInst, "vec3");

    const alpha = softDiscMask().mul(iMeta.y);
    mat.positionNode = iPos;
    mat.scaleNode = vec2(iMeta.x);
    mat.colorNode = iCol.mul(1.85);
    mat.opacityNode = alpha;

    return {
      rocketSprite: createInstancedSprite(mat, rocketCount),
      rocketPosAttr: pInst,
      rocketPosArr: pArr,
      rocketMetaAttr: mInst,
      rocketMetaArr: mArr,
      rocketColAttr: cInst,
      rocketColArr: cArr,
    };
  }, [rocketCount]);

  useEffect(() => {
    return () => {
      fwSprite.material.dispose();
      rocketSprite.material.dispose();
    };
  }, [fwSprite, rocketSprite]);

  // Manual Salvo Button / 'F' Key triggers dramatic staggered chaotic bursts
  useEffect(() => {
    if (fireworkSalvoNonce === lastSalvoNonceRef.current) return;
    lastSalvoNonceRef.current = fireworkSalvoNonce;
    if (useSceneStore.getState().act !== "main") return;

    const angles = [-0.92, -0.32, 0.34, 0.94];
    for (let i = 0; i < angles.length; i++) {
      if (rocketsRef.current.length < FIREWORK_SLOTS) {
        const rocket = createCrookedRocket({ isSalvo: true, angleBias: angles[i] });
        rocket.age = -i * 0.14; // Staggered launch cadence
        rocketsRef.current.push(rocket);
      }
    }
  }, [fireworkSalvoNonce]);

  const tmpRocketPos = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    uTime.value = state.clock.elapsedTime;
    uDt.value = dt;

    const isMain = useSceneStore.getState().act === "main";
    if (groupRef.current) {
      groupRef.current.visible = isMain;
    }

    if (!isMain) {
      sceneClock.activeShells = 0;
      nextAutoTimerRef.current = 0.35;
      return;
    }

    // Autonomous ambient chaotic launches during main observatory act
    if (fireworkFrequency > 0.05) {
      nextAutoTimerRef.current -= dt;
      if (nextAutoTimerRef.current <= 0) {
        if (rocketsRef.current.length < FIREWORK_SLOTS - 2) {
          rocketsRef.current.push(createCrookedRocket());
        }
        const baseWait = 1.9 / Math.max(0.35, fireworkFrequency);
        nextAutoTimerRef.current = baseWait * (0.65 + Math.random() * 0.85);
      }
    }

    // Advance crooked rockets & enqueue bursts on detonation
    rocketMetaArr.fill(0);
    const surviving: PendingRocket[] = [];

    for (let rIdx = 0; rIdx < rocketsRef.current.length; rIdx++) {
      const r = rocketsRef.current[rIdx];
      r.age += dt;
      if (r.age < 0) {
        surviving.push(r);
        continue;
      }

      const tNorm = r.age / r.duration;
      if (tNorm >= 1) {
        burstQueueRef.current.push({
          originX: r.targetX,
          originY: r.targetY,
          originZ: r.targetZ,
          style: r.style,
          seed: r.seed,
          colorA: r.colorA,
          colorB: r.colorB,
          colorC: r.colorC,
        });
        soundEngine.playFireworkPop(false);
        continue;
      }

      surviving.push(r);
      const slotOffset = Math.min(FIREWORK_SLOTS - 1, rIdx) * ROCKET_TRAIL_STEPS;
      for (let step = 0; step < ROCKET_TRAIL_STEPS; step++) {
        const sampleT = Math.max(0, tNorm - step * 0.025);
        evaluateRocketPosition(r, sampleT, tmpRocketPos);
        const idx = slotOffset + step;
        rocketPosArr[idx * 3] = tmpRocketPos.x;
        rocketPosArr[idx * 3 + 1] = tmpRocketPos.y;
        rocketPosArr[idx * 3 + 2] = tmpRocketPos.z;

        const fade = 1 - step / (ROCKET_TRAIL_STEPS - 1);
        rocketMetaArr[idx * 2] = step === 0 ? 0.28 : 0.065 + fade * 0.1;
        rocketMetaArr[idx * 2 + 1] = fade * 0.95;

        rocketColArr[idx * 3] = r.colorA.r;
        rocketColArr[idx * 3 + 1] = r.colorA.g;
        rocketColArr[idx * 3 + 2] = r.colorA.b;
      }
    }

    rocketsRef.current = surviving;
    sceneClock.activeShells = surviving.length;
    rocketPosAttr.needsUpdate = true;
    rocketMetaAttr.needsUpdate = true;
    rocketColAttr.needsUpdate = true;

    // Dispatch at most 1 queued GPU self-spawn per frame so every burst gets its own trigger ID
    const queued = burstQueueRef.current.shift();
    if (queued) {
      const slot = slotCursorRef.current;
      slotCursorRef.current = (slotCursorRef.current + 1) % FIREWORK_SLOTS;
      triggerCounterRef.current += 1;

      uSpawnSlot.value = slot;
      uSpawnTriggerId.value = triggerCounterRef.current;
      uSpawnOrigin.value.set(queued.originX, queued.originY, queued.originZ);
      uSpawnStyle.value = queued.style;
      uSpawnSeed.value = queued.seed;
      uSpawnColorA.value.copy(queued.colorA);
      uSpawnColorB.value.copy(queued.colorB);
      uSpawnColorC.value.copy(queued.colorC);
    } else if (uSpawnSlot.value !== -1) {
      // Keep uniform harmless while idle; fallback if user calls manual burst helper
      uSpawnSlot.value = -1;
    }

    void asWebGPURenderer(gl).compute(fwCompute);
  });

  // Expose fallback helper check if needed
  void pickChaoticBurstStyle;
  void pickArcanePaletteTriplet;

  return (
    <group ref={groupRef} visible={false}>
      <primitive object={fwSprite} />
      <primitive object={rocketSprite} />
    </group>
  );
}
