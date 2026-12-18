import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type Node from "three/src/nodes/core/Node.js";
import {
  clamp,
  color,
  cos,
  exp,
  float,
  instancedBufferAttribute,
  length,
  max,
  mix,
  mx_noise_float,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { HEART_KICK_WAVE_TIMES } from "@/audio/beat-sync.ts";
import {
  buildHeartArcTable,
  HEART_CENTER_Y,
  HEART_CENTROID_Y,
  HEART_SCALE,
  sampleUniformHeartOutline,
} from "@/lib/heart-curve.ts";
import { mulberry32 } from "@/lib/math.ts";
import { sceneClock } from "@/store/use-scene-store.ts";
import { starGlintMask } from "@/tsl/noise.ts";
import { createInstancedSprite } from "@/tsl/sprite.ts";

const WAVE_POOL_SIZE = 3;
const WAVE_DURATION = 1.04;
const HEART_PIVOT_Y = HEART_CENTER_Y + HEART_CENTROID_Y * HEART_SCALE;

const R_INNER = 0.56;
const R_OUTER = 1.24;
const V_CORE = (1.0 - R_INNER) / (R_OUTER - R_INNER);
const DUST_COUNT = 140;

/**
 * Builds a closed, fold-free centroid-radial ribbon mesh around the uniform heart outline
 * so TSL shaders can render crisp luminous cores + wide optical blur halos without sharp tube edges.
 */
function buildHeartRibbonGeometry(arcTable: Float32Array): THREE.BufferGeometry {
  const segments = 220;
  const rings = 6;
  const stride = rings + 1;
  const cols = segments + 1;

  const positions = new Float32Array(cols * stride * 3);
  const uvs = new Float32Array(cols * stride * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const s = (i % segments) / segments;
    const [ox, oy] = sampleUniformHeartOutline(arcTable, s);

    for (let j = 0; j <= rings; j++) {
      const v = j / rings;
      const rScale = R_INNER + v * (R_OUTER - R_INNER);
      const vertIdx = i * stride + j;

      positions[vertIdx * 3] = ox * rScale * HEART_SCALE;
      positions[vertIdx * 3 + 1] = (oy - HEART_CENTROID_Y) * rScale * HEART_SCALE;
      positions[vertIdx * 3 + 2] = 0;

      uvs[vertIdx * 2] = u;
      uvs[vertIdx * 2 + 1] = v;
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < rings; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function createBlurredLightWaveSlot(
  slotIndex: number,
  arcTable: Float32Array,
  uHeartSnare: Node<"float">,
) {
  const uTime = uniform(0);
  const uProgress = uniform(0);
  const uAlpha = uniform(0);

  // A. Volumetric "Line with Blur Light" optical ribbon material
  const ribbonMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const vUv = uv();
  const u = vUv.x;
  const v = vUv.y;
  const ang = u.mul(6.2831853);
  const dv = v.sub(V_CORE);

  // Seamless periodic energy flow around closed loop (zero UV seam at u = 0 / 1)
  const flowNoise1 = mx_noise_float(
    vec3(
      cos(ang).mul(2.4).add(uTime.mul(0.32)),
      sin(ang).mul(2.4).sub(uTime.mul(0.24)),
      v.mul(2.6).sub(uProgress.mul(1.8)),
    ),
  )
    .mul(0.5)
    .add(0.5);
  const flowNoise2 = mx_noise_float(
    vec3(
      cos(ang).mul(5.4).sub(uTime.mul(0.52)),
      sin(ang).mul(5.4).add(uTime.mul(0.38)),
      v.mul(3.8).add(uProgress.mul(2.2)),
    ),
  )
    .mul(0.5)
    .add(0.5);
  const silkCrest = pow(
    sin(ang.mul(3.0).sub(uTime.mul(2.1)).add(uProgress.mul(4.2)))
      .mul(0.5)
      .add(0.5),
    float(2.0),
  );
  const coreMod = float(0.68).add(silkCrest.mul(0.34)).add(flowNoise2.mul(0.22));
  const mistMod = float(0.42).add(flowNoise1.mul(0.58));

  // Progressive optical defocus as wave expands outward
  const coreW = mix(float(0.015), float(0.058), pow(uProgress, float(0.85)));
  const blurW = mix(float(0.075), float(0.165), uProgress);
  const wideW = mix(float(0.155), float(0.275), uProgress);
  const wakeW = mix(float(0.19), float(0.38), uProgress);

  const coreNorm = dv.div(coreW);
  const coreLine = exp(coreNorm.mul(coreNorm).negate()).mul(
    pow(float(1.0).sub(uProgress), float(1.15)),
  );

  const blurNorm = dv.div(blurW);
  const blurHalo = exp(blurNorm.mul(blurNorm).negate());

  const wideNorm = dv.div(wideW);
  const wideBloom = exp(wideNorm.mul(wideNorm).negate());

  const ghostDv = dv.add(float(0.045).add(uProgress.mul(0.045)));
  const ghostNorm = ghostDv.div(blurW.mul(1.15));
  const ghostHalo = exp(ghostNorm.mul(ghostNorm).negate());

  const inward = max(float(V_CORE).sub(v), float(0.0));
  const inwardMask = float(1.0).sub(smoothstep(V_CORE - 0.03, V_CORE + 0.04, v));
  const wakeNorm = inward.div(wakeW);
  const trailWake = exp(wakeNorm.mul(wakeNorm).negate()).mul(inwardMask).mul(mistMod);

  // Smooth fade at both inner & outer mesh boundaries so the strip never shows hard edges
  const edgeFade = smoothstep(0.0, 0.22, v).mul(float(1.0).sub(smoothstep(0.78, 1.0, v)));

  const colCore = mix(color("#fff2dc"), color("#ffc2d4"), uProgress.mul(0.65));
  const colBlur = mix(color("#ffb0cb"), color("#f05a94"), uProgress.mul(0.55));
  const colWide = mix(color("#e04080"), color("#a952a8"), uProgress.mul(0.6));
  const colWake = mix(color("#ff8eb8"), color("#d43d7b"), uProgress.mul(0.5));

  const rgb = colCore
    .mul(coreLine.mul(coreMod).mul(1.32))
    .add(colBlur.mul(blurHalo.mul(0.86)))
    .add(colWide.mul(wideBloom.mul(0.52).add(ghostHalo.mul(0.32))))
    .add(colWake.mul(trailWake.mul(0.64)));

  const snareGlow = float(1.0).add(uHeartSnare.mul(0.22));
  const rawAlpha = coreLine
    .mul(coreMod)
    .mul(0.46)
    .add(blurHalo.mul(0.34))
    .add(wideBloom.mul(0.16))
    .add(ghostHalo.mul(0.1))
    .add(trailWake.mul(0.2));

  ribbonMat.colorNode = rgb.mul(snareGlow);
  ribbonMat.opacityNode = clamp(rawAlpha.mul(edgeFade).mul(uAlpha), 0.0, 0.68);

  // B. Trailing Bokeh & Diamond Glint Stardust
  const rand = mulberry32(91225 + slotIndex * 37);
  const baseArr = new Float32Array(DUST_COUNT * 3);
  const metaArr = new Float32Array(DUST_COUNT * 4);

  for (let i = 0; i < DUST_COUNT; i++) {
    const s = (i / DUST_COUNT + rand() * 0.008) % 1.0;
    const [ox, oy] = sampleUniformHeartOutline(arcTable, s);
    const jitterR = 0.94 + rand() * 0.12;
    const zSeed = (rand() - 0.5) * 0.34;

    baseArr[i * 3] = ox * jitterR * HEART_SCALE;
    baseArr[i * 3 + 1] = (oy - HEART_CENTROID_Y) * jitterR * HEART_SCALE;
    baseArr[i * 3 + 2] = zSeed;

    metaArr[i * 4] = 0.05 + rand() * 0.24; // radial lag
    metaArr[i * 4 + 1] = 0.045 + rand() * 0.085; // sprite size
    metaArr[i * 4 + 2] = rand() * Math.PI * 2; // twinkle phase
    metaArr[i * 4 + 3] = rand() < 0.22 ? 1.0 : 0.0; // 22% diamond star glint
  }

  const aBase = instancedBufferAttribute<"vec3">(
    new THREE.InstancedBufferAttribute(baseArr, 3),
    "vec3",
  );
  const aMeta = instancedBufferAttribute<"vec4">(
    new THREE.InstancedBufferAttribute(metaArr, 4),
    "vec4",
  );

  const dustMat = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const radialFactor = float(1.0).sub(uProgress.mul(aMeta.x));
  const driftY = uProgress.mul(float(0.06).add(sin(aMeta.z).mul(0.04)));
  const dustPos = vec3(
    aBase.x.mul(radialFactor),
    aBase.y.mul(radialFactor).add(driftY),
    aBase.z.mul(float(0.45).add(uProgress.mul(0.95))),
  );

  const c = uv().sub(0.5);
  const d = c.length();
  const bokehEdge = float(1.0).sub(smoothstep(0.28, 0.5, d));
  const bokehMask = exp(d.mul(d).mul(-9.5))
    .mul(0.85)
    .add(exp(d.mul(d).mul(-26.0)).mul(0.35))
    .mul(bokehEdge);
  const mask = mix(bokehMask, starGlintMask(), aMeta.w);

  const twinkle = pow(
    sin(uTime.mul(3.4).add(aMeta.z.mul(5.0)))
      .mul(0.5)
      .add(0.5),
    float(2.0),
  )
    .mul(0.55)
    .add(0.45);
  const defocusScale = mix(
    float(0.82).add(uProgress.mul(0.55)),
    float(0.95).add(uHeartSnare.mul(0.45)),
    aMeta.w,
  );

  dustMat.positionNode = dustPos;
  dustMat.scaleNode = vec2(aMeta.y.mul(defocusScale));
  dustMat.colorNode = mix(
    mix(color("#ffd0df"), color("#ff82b2"), uProgress.mul(0.7)),
    color("#fff5df"),
    aMeta.w,
  ).mul(float(1.05).add(uHeartSnare.mul(0.55)));
  dustMat.opacityNode = clamp(
    mask
      .mul(twinkle)
      .mul(uAlpha)
      .mul(mix(float(0.46), float(0.82), aMeta.w)),
    0.0,
    0.85,
  );

  const dustSprite = createInstancedSprite(dustMat, DUST_COUNT);
  return { ribbonMat, dustSprite, uTime, uProgress, uAlpha };
}

/**
 * Pooled expanding 3D "Line with Blur Light" heart shockwaves + bokeh wake + rose-champagne beat aura.
 * Launches synchronized optical waves on every drum kick (including twin nested waves on "咚咚" double-kicks).
 */
export function HeartBeatWaves() {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const auraRef = useRef<THREE.Mesh>(null);
  const slotGroupRefs = useRef<(THREE.Group | null)[]>([]);

  const uHeartMix = useMemo(() => uniform(0), []);
  const uTreeMix = useMemo(() => uniform(0), []);
  const uHeartBeat = useMemo(() => uniform(0), []);
  const uHeartSnare = useMemo(() => uniform(0), []);

  const arcTable = useMemo(() => buildHeartArcTable(512), []);
  const ribbonGeo = useMemo(() => buildHeartRibbonGeometry(arcTable), [arcTable]);

  const wavePool = useMemo(
    () =>
      Array.from({ length: WAVE_POOL_SIZE }, (_, idx) =>
        createBlurredLightWaveSlot(idx, arcTable, uHeartSnare),
      ),
    [arcTable, uHeartSnare],
  );

  const auraMat = useMemo(() => {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const d = length(uv().sub(0.5).mul(2.0));
    const edge = float(1.0).sub(smoothstep(0.55, 1.0, d));
    const halo = exp(d.mul(d).mul(-6.5))
      .mul(0.24)
      .add(exp(d.mul(d).mul(-2.2)).mul(0.08));
    const auraCol = mix(color("#e84b84"), color("#ffdcb4"), exp(d.mul(d).mul(-9.0)).mul(0.65));
    const auraVis = uHeartMix.mul(float(1.0).sub(smoothstep(0.0, 0.75, uTreeMix)));

    mat.colorNode = auraCol.mul(float(0.85).add(uHeartBeat.mul(0.55)));
    mat.opacityNode = clamp(
      halo
        .mul(edge)
        .mul(auraVis)
        .mul(float(0.75).add(uHeartBeat.mul(0.65))),
      0.0,
      0.34,
    );
    return mat;
  }, [uHeartMix, uTreeMix, uHeartBeat]);

  useEffect(() => {
    return () => {
      ribbonGeo.dispose();
      auraMat.dispose();
      for (const slot of wavePool) {
        slot.ribbonMat.dispose();
        slot.dustSprite.material.dispose();
      }
    };
  }, [ribbonGeo, auraMat, wavePool]);

  useFrame((state) => {
    const elapsed = state.clock.elapsedTime;
    const songTime = sceneClock.heartSongTime;

    uHeartMix.value = sceneClock.heartMix;
    uTreeMix.value = sceneClock.treeMix;
    uHeartBeat.value = sceneClock.heartBeat;
    uHeartSnare.value = sceneClock.heartSnare;

    if (auraRef.current) {
      auraRef.current.lookAt(camera.position);
      const auraScale = 1.0 + sceneClock.heartBeat * 0.16;
      auraRef.current.scale.setScalar(auraScale);
    }

    const heartYaw = Math.sin(elapsed * 0.38) * 0.42;
    let activeWaves = 0;

    // Assign most recent active kick waves cleanly into the 3 pooled wave groups
    for (let i = HEART_KICK_WAVE_TIMES.length - 1; i >= 0; i--) {
      const waveTime = HEART_KICK_WAVE_TIMES[i];
      const age = songTime - waveTime;
      if (age < 0 || age >= WAVE_DURATION || activeWaves >= WAVE_POOL_SIZE) continue;

      const slotIdx = activeWaves++;
      const slotGroup = slotGroupRefs.current[slotIdx];
      const slot = wavePool[slotIdx];
      const p = age / WAVE_DURATION;

      slot.uTime.value = elapsed;
      slot.uProgress.value = p;
      const env = Math.min(1, p / 0.07) * Math.pow(1 - p, 1.45);
      slot.uAlpha.value = env;

      if (slotGroup) {
        slotGroup.visible = true;
        // Negated to match particle-tree.tsx horizontal yaw sign: rx = x*cos - z*sin, rz = x*sin + z*cos
        slotGroup.rotation.y = -heartYaw;
        const expandScale = 1.02 + (1 - Math.pow(1 - p, 2.35)) * 0.68;
        slotGroup.scale.setScalar(expandScale);
      }
    }

    for (let i = activeWaves; i < WAVE_POOL_SIZE; i++) {
      const slotGroup = slotGroupRefs.current[i];
      if (slotGroup) slotGroup.visible = false;
      wavePool[i].uAlpha.value = 0;
    }

    if (groupRef.current) {
      groupRef.current.visible = sceneClock.heartMix > 0.01 || activeWaves > 0;
    }
  });

  return (
    <group ref={groupRef} position={[0, HEART_PIVOT_Y, 0]} visible={false}>
      <mesh ref={auraRef} position={[0, 0, -0.35]} material={auraMat}>
        <planeGeometry args={[7.5, 7.5]} />
      </mesh>
      {wavePool.map((slot, idx) => (
        <group
          key={idx}
          ref={(el) => {
            slotGroupRefs.current[idx] = el;
          }}
          visible={false}
        >
          <mesh geometry={ribbonGeo} material={slot.ribbonMat} />
          <primitive object={slot.dustSprite} />
        </group>
      ))}
    </group>
  );
}
