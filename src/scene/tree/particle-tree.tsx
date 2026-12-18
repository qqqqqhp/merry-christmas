import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type Node from "three/src/nodes/core/Node.js";
import {
  clamp,
  color,
  cos,
  exp,
  float,
  Fn,
  fract,
  If,
  instancedBufferAttribute,
  instanceIndex,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  mx_noise_vec3,
  pow,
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
import {
  buildHeartArcTable,
  evaluateHeartPoint,
  HEART_CENTER_Y,
  sampleUniformHeartOutline,
} from "@/lib/heart-curve.ts";
import {
  evaluateTreeProfileRadius,
  mulberry32,
  TREE_BASE_RADIUS,
  TREE_BOTTOM_Y,
  TREE_HEIGHT,
  TREE_TOP_Y,
} from "@/lib/math.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import {
  curlNoise3D,
  pinpointDiscMask,
  softDiscMask,
  starGlintMask,
  velocityScreenAngle,
} from "@/tsl/noise.ts";
import { asWebGPURenderer, createInstancedSprite } from "@/tsl/sprite.ts";

interface OrganicBough {
  baseY: number;
  hNorm: number;
  azimuth: number;
  reach: number;
  droop: number;
  upturn: number;
  twist: number;
  width: number;
}

/**
 * Generates 240 continuous golden-angle phyllotactic boughs with zero horizontal ring gaps.
 */
function generateContinuousBoughs(rand: () => number, count: number): OrganicBough[] {
  const boughs: OrganicBough[] = [];
  for (let i = 0; i < count; i++) {
    const u = i / Math.max(1, count - 1);
    const hNorm = Math.max(0.01, Math.min(0.985, Math.pow(u, 0.88) + (rand() - 0.5) * 0.02));
    const azimuth = i * 2.3999632 + (rand() - 0.5) * 0.34;
    const baseRadius = evaluateTreeProfileRadius(hNorm);
    const reach = baseRadius * (0.76 + rand() * 0.48);

    boughs.push({
      baseY: TREE_BOTTOM_Y + hNorm * TREE_HEIGHT,
      hNorm,
      azimuth,
      reach,
      droop: (0.24 + rand() * 0.34) * (0.34 + (1 - hNorm) * 0.82),
      upturn: 0.12 + rand() * 0.22,
      twist: (rand() - 0.5) * 0.34,
      width: (0.26 + rand() * 0.24) * (0.38 + (1 - hNorm) * 0.72),
    });
  }
  return boughs;
}

function evaluateTreeProfileTSL(hNorm: Node<"float">) {
  const t = clamp(float(1.0).sub(hNorm), 0.0, 1.0);
  return float(TREE_BASE_RADIUS)
    .mul(
      float(0.26)
        .mul(pow(t, float(0.72)))
        .add(float(0.74).mul(pow(t, float(1.44)))),
    )
    .add(0.04);
}

export function ParticleTree() {
  const particleDensity = useSceneStore((s) => s.config.particleDensity);
  const { gl, size } = useThree();
  const coreMeshRef = useRef<THREE.Mesh>(null);

  const isMobile = size.width < 768;
  const baseTreeCount = isMobile ? 46000 : 94000;
  const treeCount = Math.round(baseTreeCount * particleDensity);
  const moteCount = isMobile ? 2200 : 4800;

  useEffect(() => {
    sceneClock.activeParticles = treeCount + moteCount;
  }, [treeCount, moteCount]);

  const uTime = useMemo(() => uniform(0), []);
  const uDt = useMemo(() => uniform(0.016), []);
  const uHeartMix = useMemo(() => uniform(0), []);
  const uTreeMix = useMemo(() => uniform(0), []);
  const uHeartBeat = useMemo(() => uniform(0), []);
  const uHeartSnare = useMemo(() => uniform(0), []);
  const uHeartWavePos = useMemo(() => uniform(0), []);
  const uScatter = useMemo(() => uniform(0), []);
  const uAudioBass = useMemo(() => uniform(0), []);
  const uAudioTreble = useMemo(() => uniform(0), []);

  // 1. Subtle inner volumetric boreal spindle (eliminates hollow see-through skeleton)
  const coreVolumeMat = useMemo(() => {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const vUv = uv();
    const n = mx_fractal_noise_float(vec3(vUv.x.mul(8.0), vUv.y.mul(6.0).sub(uTime.mul(0.2)), 1.5))
      .mul(0.5)
      .add(0.5);
    const vertFade = smoothstep(0.0, 0.16, vUv.y).mul(float(1.0).sub(smoothstep(0.65, 1.0, vUv.y)));
    const alpha = vertFade
      .mul(mix(float(0.025), float(0.072), n))
      .mul(uTreeMix)
      .mul(float(1.0).sub(uScatter));

    mat.colorNode = mix(color(THEME.core), color(THEME.primary), n.mul(0.35));
    mat.opacityNode = clamp(alpha, 0.0, 0.09);
    return mat;
  }, [uTime, uTreeMix, uScatter]);

  // 2. Unified 94k GPU-Morphed Particle System (Idle Veil <-> 3D Heart <-> Silk Weave <-> Rotating Conifer)
  const treeSprite = useMemo(() => {
    const rand = mulberry32(20261225);
    const boughs = generateContinuousBoughs(rand, 240);
    const heartArcTable = buildHeartArcTable(512);

    const homeArr = new Float32Array(treeCount * 3);
    const heartArr = new Float32Array(treeCount * 3);
    const idleArr = new Float32Array(treeCount * 3);
    const galaxyArr = new Float32Array(treeCount * 3);
    // [hNorm, edgeFactor, role (0=interior, 1=bough, 2=sapStream, 3=frostTip, 4=jewel), size]
    const metaArr = new Float32Array(treeCount * 4);
    // [phase, speed, radialDistNorm, azimuthSeed]
    const motionArr = new Float32Array(treeCount * 4);
    // [heartLayer (0=core, 1=ribbon, 2=contour, 3=glint), visSeed, heartArcU, heartDepth]
    const heartMetaArr = new Float32Array(treeCount * 4);

    for (let i = 0; i < treeCount; i++) {
      const roll = rand();
      let x = 0;
      let y = 0;
      let z = 0;
      let hNorm = 0;
      let edgeFactor = 0.5;
      let role = 1.0;
      let sizeVal = 0.068;
      let radialDistNorm = 0.5;
      let azSeed = rand() * Math.PI * 2;

      if (roll < 0.28) {
        // Role 0: Deep Boreal Emerald-Teal Volumetric Interior (lush full body, zero hollow center)
        const b = boughs[Math.floor(rand() * boughs.length)];
        const along = Math.pow(rand(), 0.72) * 0.78;
        const curveAng = b.azimuth + (rand() - 0.5) * 0.95;
        const rDist = along * b.reach;
        const catenaryY = -Math.pow(along, 1.35) * b.droop;
        x = Math.cos(curveAng) * rDist;
        z = Math.sin(curveAng) * rDist;
        y = b.baseY + catenaryY + (rand() - 0.5) * 0.52;
        hNorm = Math.max(0, Math.min(1, (y - TREE_BOTTOM_Y) / TREE_HEIGHT));
        edgeFactor = 0.1 + along * 0.45;
        role = 0.0;
        sizeVal = 0.095 + rand() * 0.07; // 9.5..16.5cm velvety soft fill
        radialDistNorm = along;
        azSeed = curveAng;
      } else if (roll < 0.68) {
        // Role 1: Lush Sweeping Phyllotactic Pine Needles
        const b = boughs[Math.floor(rand() * boughs.length)];
        const along = 0.14 + Math.pow(rand(), 0.74) * 0.86;
        const lateralSide = rand() < 0.5 ? -1 : 1;
        const twigSpread = (0.16 + along * 0.84) * b.width * (0.2 + rand() * 0.95);
        const needleThick = (rand() - 0.5) * (0.2 + (1 - b.hNorm) * 0.28);

        const curveAng = b.azimuth + b.twist * along;
        const cosA = Math.cos(curveAng);
        const sinA = Math.sin(curveAng);
        const perpX = -sinA;
        const perpZ = cosA;

        const rDist = along * b.reach;
        const catenaryY = -Math.pow(along, 1.35) * b.droop + Math.pow(along, 3.2) * b.upturn;

        x = cosA * rDist + perpX * lateralSide * twigSpread;
        z = sinA * rDist + perpZ * lateralSide * twigSpread;
        y = b.baseY + catenaryY + needleThick;

        hNorm = Math.max(0, Math.min(1, (y - TREE_BOTTOM_Y) / TREE_HEIGHT));
        edgeFactor = Math.max(0.22, Math.min(1, 0.25 + along * 0.75));
        role = 1.0;
        sizeVal = along > 0.78 ? 0.068 + rand() * 0.032 : 0.055 + rand() * 0.036;
        radialDistNorm = along;
        azSeed = curveAng;
      } else if (roll < 0.82) {
        // Role 2: Continuously Flowing Canopy Sap / Starlight Streams (moves constantly in real time!)
        hNorm = rand();
        const radius = evaluateTreeProfileRadius(hNorm) * (0.52 + rand() * 0.52);
        const dirSign = rand() < 0.5 ? 1 : -1;
        azSeed = rand() * Math.PI * 2;
        x = Math.cos(azSeed) * radius;
        z = Math.sin(azSeed) * radius;
        y = TREE_BOTTOM_Y + hNorm * TREE_HEIGHT;
        edgeFactor = 0.7 + rand() * 0.3;
        role = 2.0;
        sizeVal = 0.062 + rand() * 0.042;
        radialDistNorm = dirSign * (0.65 + rand() * 0.55); // encodes flow direction & depth offset
      } else if (roll < 0.92) {
        // Role 3: Frosted Outer Tip Dust & Delicate Hanging Drapes
        const b = boughs[Math.floor(rand() * boughs.length)];
        const along = 0.58 + rand() * 0.42;
        const hang = Math.pow(rand(), 1.4) * (0.36 + (1 - b.hNorm) * 0.58);
        const curveAng = b.azimuth + b.twist * along + (rand() - 0.5) * 0.18;
        const rDist = along * b.reach;
        const catenaryY = -Math.pow(along, 1.35) * b.droop + Math.pow(along, 3.2) * b.upturn;

        x = Math.cos(curveAng) * rDist + (rand() - 0.5) * 0.14;
        z = Math.sin(curveAng) * rDist + (rand() - 0.5) * 0.14;
        y = Math.max(TREE_BOTTOM_Y - 0.04, b.baseY + catenaryY - hang);

        hNorm = Math.max(0, Math.min(1, (y - TREE_BOTTOM_Y) / TREE_HEIGHT));
        edgeFactor = 0.8 + rand() * 0.2;
        role = 3.0;
        sizeVal = 0.058 + rand() * 0.034;
        radialDistNorm = along;
        azSeed = curveAng;
      } else {
        // Role 4: Warm Champagne-Gold & Pearl Jewel Ornaments scattered organically across 240 boughs
        const b = boughs[Math.floor(rand() * boughs.length)];
        const along = 0.42 + rand() * 0.56;
        const curveAng = b.azimuth + b.twist * along + (rand() - 0.5) * 0.24;
        const rDist = along * b.reach;
        const catenaryY = -Math.pow(along, 1.35) * b.droop + Math.pow(along, 3.2) * b.upturn;

        x = Math.cos(curveAng) * rDist;
        z = Math.sin(curveAng) * rDist;
        y = b.baseY + catenaryY - 0.05;

        hNorm = Math.max(0, Math.min(1, (y - TREE_BOTTOM_Y) / TREE_HEIGHT));
        edgeFactor = 0.92 + rand() * 0.08;
        role = 4.0;
        sizeVal = 0.095 + rand() * 0.06;
        radialDistNorm = along;
        azSeed = curveAng;
      }

      homeArr[i * 3] = x;
      homeArr[i * 3 + 1] = y;
      homeArr[i * 3 + 2] = z;

      // Sculpted 4-layer arc-length-uniform crystalline 3D Heart centered at y = 1.55
      const arcU = rand();
      const [ox, oy] = sampleUniformHeartOutline(heartArcTable, arcU);
      const hRoll = rand();
      let rScale: number;
      let zVal: number;
      let heartLayer: number;
      let heartDepthVal: number;

      if (hRoll < 0.5) {
        // Layer 0: Continuous velvety 3D pillow interior
        rScale = Math.pow(rand(), 0.55) * 0.96;
        const side = rand() < 0.5 ? 1 : -1;
        zVal = side * Math.sqrt(Math.max(0.02, 1 - rScale * rScale)) * 0.95 * Math.pow(rand(), 0.5);
        heartLayer = 0.0;
        heartDepthVal = rScale;
      } else if (hRoll < 0.82) {
        // Layer 1: 14 nested sculptural surface ribbons starting smoothly from the chest centroid
        const shellIdx = Math.floor(rand() * 14);
        rScale = 0.12 + (shellIdx / 13) * 0.86 + (rand() - 0.5) * 0.028;
        const side = rand() < 0.5 ? 1 : -1;
        zVal =
          side * Math.sqrt(Math.max(0.02, 1 - Math.min(0.99, rScale * rScale))) * 1.02 +
          (rand() - 0.5) * 0.04;
        heartLayer = 1.0;
        heartDepthVal = rScale;
      } else if (hRoll < 0.94) {
        // Layer 2: Delicate crystalline outer contour trace
        rScale = 0.96 + rand() * 0.04;
        zVal = (rand() - 0.5) * 0.24;
        heartLayer = 2.0;
        heartDepthVal = 1.0;
      } else {
        // Layer 3: Rare sparkling champagne diamond glints across the 3D surface
        rScale = 0.15 + Math.pow(rand(), 0.62) * 0.83;
        const side = rand() < 0.5 ? 1 : -1;
        zVal = side * Math.sqrt(Math.max(0.02, 1 - Math.min(0.99, rScale * rScale))) * 1.04;
        heartLayer = 3.0;
        heartDepthVal = rScale;
      }

      const [heartPx, heartPy] = evaluateHeartPoint(ox, oy, rScale);
      heartArr[i * 3] = heartPx;
      heartArr[i * 3 + 1] = heartPy;
      heartArr[i * 3 + 2] = zVal;
      heartMetaArr[i * 4] = heartLayer;
      heartMetaArr[i * 4 + 1] = rand(); // uniform visibility / transition stagger seed
      heartMetaArr[i * 4 + 2] = arcU;
      heartMetaArr[i * 4 + 3] = heartDepthVal;

      // Idle calm night stardust veil spread across wide panoramic vista
      const idleR = 5.5 + Math.pow(rand(), 0.72) * 23.0;
      const idleTheta = azSeed + (rand() - 0.5) * 2.4;
      idleArr[i * 3] = Math.cos(idleTheta) * idleR;
      idleArr[i * 3 + 1] = (rand() - 0.5) * 19.0 + 1.8;
      idleArr[i * 3 + 2] = Math.sin(idleTheta) * idleR - 2.0;

      // Galaxy scatter target
      const arm = i % 4;
      const gRad = 4.2 + Math.pow(rand(), 0.72) * 18.0;
      const gTheta = (arm * Math.PI) / 2 + gRad * 0.34 + (rand() - 0.5) * 0.9;
      galaxyArr[i * 3] = Math.cos(gTheta) * gRad;
      galaxyArr[i * 3 + 1] = (rand() - 0.5) * 8.2 + Math.sin(gTheta * 2) * 1.3;
      galaxyArr[i * 3 + 2] = Math.sin(gTheta) * gRad - 1.5;

      metaArr[i * 4] = hNorm;
      metaArr[i * 4 + 1] = edgeFactor;
      metaArr[i * 4 + 2] = role;
      metaArr[i * 4 + 3] = sizeVal;

      motionArr[i * 4] = rand() * Math.PI * 2;
      motionArr[i * 4 + 1] = 0.65 + rand() * 1.85;
      motionArr[i * 4 + 2] = radialDistNorm;
      motionArr[i * 4 + 3] = azSeed;
    }

    const aHome = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(homeArr, 3),
      "vec3",
    );
    const aHeart = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(heartArr, 3),
      "vec3",
    );
    const aIdle = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(idleArr, 3),
      "vec3",
    );
    const aGalaxy = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(galaxyArr, 3),
      "vec3",
    );
    const aMeta = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(metaArr, 4),
      "vec4",
    );
    const aMotion = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(motionArr, 4),
      "vec4",
    );
    const aHeartMeta = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(heartMetaArr, 4),
      "vec4",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const hNorm = aMeta.x;
    const edgeFactor = aMeta.y;
    const role = aMeta.z;
    const baseSize = aMeta.w;
    const phase = aMotion.x;
    const speed = aMotion.y;
    const radialDist = aMotion.z;
    const azSeed = aMotion.w;

    const isCore = float(1.0).sub(smoothstep(0.0, 0.5, role));
    const isSapStream = smoothstep(1.5, 2.0, role).mul(float(1.0).sub(smoothstep(2.0, 2.5, role)));
    const isFrostTip = smoothstep(2.5, 3.0, role).mul(float(1.0).sub(smoothstep(3.0, 3.5, role)));
    const isOrnament = smoothstep(3.5, 4.0, role);

    // 1. Living Tree Positions: graceful continuous Y-axis spin + continuously flowing sap streams
    const hFlow = fract(hNorm.add(uTime.mul(0.055).mul(radialDist)));
    const rFlow = evaluateTreeProfileTSL(hFlow).mul(
      float(0.65).add(absFactor(radialDist).mul(0.28)),
    );
    const angFlow = azSeed.add(uTime.mul(0.38).mul(radialDist));
    const streamPos = vec3(
      cos(angFlow).mul(rFlow),
      float(TREE_BOTTOM_Y).add(hFlow.mul(float(TREE_HEIGHT))),
      sin(angFlow).mul(rFlow),
    );

    const spinRate = mix(float(0.14), float(0.175), isFrostTip);
    const spinAng = uTime.mul(spinRate);
    const sCos = cos(spinAng);
    const sSin = sin(spinAng);
    const rotatedHome = vec3(
      aHome.x.mul(sCos).sub(aHome.z.mul(sSin)),
      aHome.y,
      aHome.x.mul(sSin).add(aHome.z.mul(sCos)),
    );
    const baseTreePos = mix(rotatedHome, streamPos, isSapStream);

    // Subtle, poised wind sway + delicate micro-breathing
    const swayMask = pow(hNorm, float(1.75)).mul(float(0.35).add(absFactor(radialDist).mul(0.65)));
    const windField = mx_noise_vec3(
      baseTreePos.mul(0.16).add(vec3(uTime.mul(0.2), uTime.mul(0.08), uTime.mul(0.12))),
    );
    const gustX = sin(uTime.mul(0.55).add(hNorm.mul(0.65)))
      .mul(0.055)
      .add(windField.x.mul(0.065));
    const gustZ = cos(uTime.mul(0.42).add(hNorm.mul(0.5)))
      .mul(0.045)
      .add(windField.z.mul(0.05));
    const windOffset = vec3(gustX, windField.y.mul(0.025), gustZ).mul(swayMask);

    const particleDrift = mx_noise_vec3(
      baseTreePos.mul(0.58).add(vec3(0.0, uTime.mul(-0.2), phase.mul(0.25))),
    ).mul(float(0.02).add(edgeFactor.mul(0.028)));

    const liveTreePos = baseTreePos.add(windOffset).add(particleDrift);

    const heartLayer = aHeartMeta.x;
    const visSeed = aHeartMeta.y;
    const heartArcU = aHeartMeta.z;
    const heartDepth = aHeartMeta.w;
    const isHeartRibbon = smoothstep(0.5, 1.0, heartLayer).mul(
      float(1.0).sub(smoothstep(1.0, 1.5, heartLayer)),
    );
    const isHeartEdge = smoothstep(1.5, 2.0, heartLayer).mul(
      float(1.0).sub(smoothstep(2.0, 2.5, heartLayer)),
    );
    const isHeartGlint = smoothstep(2.5, 3.0, heartLayer);

    // 2. Sculpted 3D Heart Positions (dramatic drum-locked elastic expansion + snare sparkle lift)
    const heartYaw = sin(uTime.mul(0.38)).mul(0.42);
    const hCos = cos(heartYaw);
    const hSin = sin(heartYaw);
    const radialBeat = float(1.0).add(uHeartBeat.mul(float(0.16).add(heartDepth.mul(0.08))));
    const hBeatScale = radialBeat.add(sin(uTime.mul(1.8)).mul(0.01));
    const hPulseDrift = mx_noise_vec3(
      aHeart.mul(0.45).add(vec3(0.0, uTime.mul(0.35), phase.mul(0.2))),
    ).mul(0.022);
    const snareLift = vec3(aHeart.x, aHeart.y.sub(HEART_CENTER_Y), aHeart.z).mul(
      uHeartSnare.mul(float(0.025).add(isHeartGlint.mul(0.06))),
    );
    const rxHeart = aHeart.x.mul(hCos).sub(aHeart.z.mul(hSin)).mul(hBeatScale);
    const rzHeart = aHeart.x.mul(hSin).add(aHeart.z.mul(hCos)).mul(hBeatScale);
    const ryHeart = aHeart.y.sub(HEART_CENTER_Y).mul(hBeatScale).add(HEART_CENTER_Y);
    const heartPosAnimated = vec3(rxHeart, ryHeart, rzHeart).add(hPulseDrift).add(snareLift);

    // 3. Idle veil position
    const idleFloat = mx_noise_vec3(
      aIdle.mul(0.12).add(vec3(uTime.mul(0.05), uTime.mul(-0.04), phase.mul(0.1))),
    ).mul(1.1);
    const idlePos = aIdle.add(idleFloat);

    // 4. Unified Silk Morph: Idle Veil -> 3D Crystalline Heart -> Laminar Spiral Weave -> Rotating Conifer -> Galaxy
    const gatherDelay = visSeed.mul(0.28);
    const pHeart = smoothstep(gatherDelay, gatherDelay.add(0.72), uHeartMix);

    const morphDelay = hNorm.mul(0.28).add(visSeed.mul(0.14));
    const pTree = smoothstep(morphDelay, morphDelay.add(0.58), uTreeMix);
    const weaveArc = sin(pTree.mul(3.14159));

    const swirlAng = weaveArc.mul(1.65);
    const radialExpand = float(1.0).add(weaveArc.mul(float(0.16).add(edgeFactor.mul(0.14))));
    const rawMorph = mix(heartPosAnimated, liveTreePos, pTree);
    const mCos = cos(swirlAng);
    const mSin = sin(swirlAng);
    const morphedPos = vec3(
      rawMorph.x.mul(mCos).sub(rawMorph.z.mul(mSin)).mul(radialExpand),
      rawMorph.y.add(weaveArc.mul(0.35)),
      rawMorph.x.mul(mSin).add(rawMorph.z.mul(mCos)).mul(radialExpand),
    );

    const entryBlend = clamp(pHeart.add(pTree), 0.0, 1.0);
    const gatherLift = sin(clamp(pHeart, 0.0, 1.0).mul(3.14159)).mul(float(1.0).sub(pTree));
    const gCos = cos(gatherLift.mul(0.5));
    const gSin = sin(gatherLift.mul(0.5));
    const preWeave = mix(idlePos, morphedPos, entryBlend);
    const stagedPos = vec3(
      preWeave.x.mul(gCos).sub(preWeave.z.mul(gSin)),
      preWeave.y,
      preWeave.x.mul(gSin).add(preWeave.z.mul(gCos)),
    );

    const galSwirl = mx_noise_vec3(aGalaxy.mul(0.12).add(vec3(0.0, uTime.mul(0.08), 0.0))).mul(
      1.35,
    );
    const finalPos = mix(stagedPos, aGalaxy.add(galSwirl), uScatter);

    // 5. Dynamic Visuals: Travelling Aurora Pulses & Heart Color Palette
    const bioWave = pow(
      sin(hNorm.mul(12.0).sub(uTime.mul(1.5)).add(azSeed.mul(1.6)))
        .mul(0.5)
        .add(0.5),
      float(2.6),
    );
    const shimmer = sin(uTime.mul(speed.mul(2.1)).add(phase.mul(8.0)))
      .mul(0.26)
      .add(0.74);

    // Tree color palette: deep boreal emerald interior + glacier cyan boughs + flowing sap + frosted tips + champagne jewels
    const colCore = mix(color(THEME.core), color("#178da0"), edgeFactor.mul(0.55));
    const colBough = mix(
      color(THEME.primary),
      color("#8ae2ff"),
      pow(edgeFactor, float(1.4)).mul(0.72),
    );
    const colStream = mix(color("#6de8ff"), color(THEME.accent), bioWave.mul(0.55));
    const colFrost = mix(color(THEME.primary), color(THEME.tip), float(0.72));
    const colJewel = mix(color(THEME.accent), color("#fff2d6"), float(0.28));

    let treeCol = mix(colBough, colCore, isCore);
    treeCol = mix(treeCol, colStream, isSapStream);
    treeCol = mix(treeCol, colFrost, isFrostTip);
    treeCol = mix(treeCol, colJewel, isOrnament).mul(
      float(0.68)
        .add(bioWave.mul(0.24))
        .add(isSapStream.mul(0.28))
        .add(isOrnament.mul(float(0.72).add(uAudioBass.mul(0.42)))),
    );

    // Luminous 4-layer crystalline rose-sakura & champagne-glint 3D Heart palette
    const heartWave = pow(
      sin(heartArcU.mul(6.28318).sub(uTime.mul(1.75)).add(heartDepth.mul(2.4)))
        .mul(0.5)
        .add(0.5),
      float(2.2),
    );

    let heartCol = mix(
      color(THEME.heartCore),
      color(THEME.heartRim),
      clamp(heartDepth.mul(0.72).add(heartWave.mul(0.28)), 0.0, 1.0),
    );
    heartCol = mix(
      heartCol,
      mix(color(THEME.heartRim), color(THEME.heartGlow), float(0.22)),
      isHeartEdge,
    );
    const waveActive = smoothstep(0.0, 0.08, uHeartWavePos).mul(
      float(1.0).sub(smoothstep(0.72, 1.0, uHeartWavePos)),
    );
    const beatShock = exp(pow(heartDepth.sub(uHeartWavePos), float(2.0)).mul(-24.0))
      .mul(waveActive)
      .mul(0.55);
    heartCol = mix(heartCol, color(THEME.heartGlow), clamp(beatShock.mul(0.85), 0.0, 0.55));
    const heartBaseLum = float(0.84)
      .add(heartWave.mul(0.22))
      .add(uHeartBeat.mul(0.36))
      .add(beatShock.mul(0.42));
    const glintCol = mix(color(THEME.heartGlow), color("#fffaf0"), float(0.45)).mul(
      float(1.38).add(uHeartSnare.mul(1.15)).add(uHeartBeat.mul(0.28)),
    );
    heartCol = mix(heartCol.mul(heartBaseLum), glintCol, isHeartGlint);

    // Calm starlit night veil color
    const idleCol = mix(
      color(THEME.primary),
      color(THEME.accent),
      smoothstep(0.52, 0.95, phase.div(6.28)),
    ).mul(1.12);

    const morphCol = mix(heartCol, treeCol, pTree).add(color(THEME.accent).mul(weaveArc.mul(0.22)));
    const finalCol = mix(idleCol, morphCol, entryBlend);

    // Height-compensated additive alpha prevents upper-spire & Heart-shell white blowout
    const coneDensityAtten = mix(
      float(0.22),
      float(1.0),
      pow(clamp(float(1.0).sub(hNorm), 0.0, 1.0), float(0.85)),
    );
    const sapEnv = smoothstep(0.0, 0.12, hFlow).mul(float(1.0).sub(smoothstep(0.86, 1.0, hFlow)));
    let treeAlpha = mix(float(0.145), float(0.095), isCore);
    treeAlpha = mix(treeAlpha, float(0.28).mul(sapEnv), isSapStream);
    treeAlpha = mix(treeAlpha, float(0.17), isFrostTip);
    treeAlpha = treeAlpha.mul(coneDensityAtten);
    const ornamentAlpha = float(0.58).mul(
      mix(float(0.52), float(1.0), clamp(float(1.0).sub(hNorm), 0.0, 1.0)),
    );
    treeAlpha = mix(treeAlpha, ornamentAlpha, isOrnament);

    // Per-stage visibility & exposure-balanced alpha
    const idleKeep = smoothstep(0.36, 0.44, visSeed);
    const idleCenterDist = length(vec2(idlePos.x, idlePos.y.sub(1.4)));
    const centerCalm = float(1.0).sub(
      float(0.35).mul(float(1.0).sub(smoothstep(1.2, 5.2, idleCenterDist))),
    );
    const idleAlpha = float(0.17).mul(idleKeep).mul(centerCalm);

    // Compensate 3D limb foreshortening and limit body (~20%) + glints (~400 total) to stop white blowout
    const heartBodyKeep = smoothstep(0.76, 0.84, visSeed);
    const heartGlintKeep = smoothstep(0.91, 0.95, visSeed);
    const heartKeep = mix(heartBodyKeep, heartGlintKeep, isHeartGlint);
    const limbAtten = mix(float(1.0), float(0.62), pow(heartDepth, float(2.0)));
    let heartAlpha = mix(float(0.15), float(0.21), isHeartRibbon).mul(limbAtten);
    heartAlpha = mix(heartAlpha, float(0.14), isHeartEdge);
    heartAlpha = mix(heartAlpha, float(0.72), isHeartGlint).mul(heartKeep);

    const stagedAlpha = mix(idleAlpha, mix(heartAlpha, treeAlpha, pTree), entryBlend);

    const idleMask = mix(pinpointDiscMask(), softDiscMask(), float(0.42));
    const heartMask = mix(pinpointDiscMask(), starGlintMask(), isHeartGlint);
    const treeMask = mix(softDiscMask(), starGlintMask(), isOrnament);
    const mask = mix(idleMask, mix(heartMask, treeMask, pTree), entryBlend);
    const finalAlpha = mask.mul(stagedAlpha).mul(shimmer);

    const heartScale = mix(
      float(0.62).add(uHeartBeat.mul(0.14)).add(beatShock.mul(0.12)),
      float(1.15).add(uHeartSnare.mul(0.72)).add(uHeartBeat.mul(0.22)),
      isHeartGlint,
    );
    const stageScale = mix(float(0.8), mix(heartScale, float(1.0), pTree), entryBlend);
    const sizeBoost = stageScale.add(
      isOrnament.mul(pTree).mul(uAudioTreble.mul(0.24).add(bioWave.mul(0.18))),
    );

    mat.positionNode = finalPos;
    mat.scaleNode = vec2(baseSize.mul(sizeBoost));
    mat.colorNode = finalCol;
    mat.opacityNode = clamp(finalAlpha, 0.0, 0.92);

    return createInstancedSprite(mat, treeCount);
  }, [
    treeCount,
    uTime,
    uHeartMix,
    uTreeMix,
    uHeartBeat,
    uHeartSnare,
    uHeartWavePos,
    uScatter,
    uAudioBass,
    uAudioTreble,
  ]);

  // 3. GPU-Compute Detached Living Starlight Motes rising softly from the canopy
  const { moteSprite, moteCompute } = useMemo(() => {
    const rand = mulberry32(883104);
    const posArr = new Float32Array(moteCount * 3);
    const velArr = new Float32Array(moteCount * 3);
    const seedArr = new Float32Array(moteCount * 4);

    for (let i = 0; i < moteCount; i++) {
      const h = Math.pow(rand(), 0.9);
      const y = TREE_BOTTOM_Y + h * (TREE_HEIGHT + 2.8);
      const r = evaluateTreeProfileRadius(Math.min(1, h)) * (0.45 + rand() * 0.85);
      const ang = rand() * Math.PI * 2;
      posArr[i * 3] = Math.cos(ang) * r;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = Math.sin(ang) * r;

      velArr[i * 3] = (rand() - 0.5) * 0.24;
      velArr[i * 3 + 1] = 0.24 + rand() * 0.48;
      velArr[i * 3 + 2] = (rand() - 0.5) * 0.24;

      seedArr[i * 4] = rand();
      seedArr[i * 4 + 1] = 0.036 + rand() * 0.044;
      seedArr[i * 4 + 2] = rand() < 0.5 ? -1.0 : 1.0;
      seedArr[i * 4 + 3] = h;
    }

    const posBuf = storage(new THREE.StorageInstancedBufferAttribute(posArr, 3), "vec3", moteCount);
    const velBuf = storage(new THREE.StorageInstancedBufferAttribute(velArr, 3), "vec3", moteCount);
    const seedBuf = storage(
      new THREE.StorageInstancedBufferAttribute(seedArr, 4),
      "vec4",
      moteCount,
    );

    const computeNode = Fn(() => {
      const p = posBuf.element(instanceIndex).toVar();
      const v = velBuf.element(instanceIndex).toVar();
      const s = seedBuf.element(instanceIndex);

      const curl = curlNoise3D(p.mul(0.24).add(vec3(0.0, uTime.mul(-0.16), s.x.mul(3.0))));
      const xzLen = max(length(p.xz), float(0.01));
      const tangent = vec3(p.z.negate().div(xzLen), float(0.0), p.x.div(xzLen)).mul(s.z);

      const desired = curl
        .mul(0.72)
        .add(tangent.mul(float(0.38).add(s.x.mul(0.32))))
        .add(vec3(0.0, float(0.34).add(s.x.mul(0.38)), 0.0));

      v.assign(mix(v, desired, clamp(uDt.mul(2.4), 0.0, 1.0)));
      p.addAssign(v.mul(uDt));

      If(p.y.greaterThan(float(TREE_TOP_Y + 3.4)), () => {
        const hReset = s.w;
        const t = float(1.0).sub(hReset);
        const resetR = float(TREE_BASE_RADIUS)
          .mul(
            float(0.26)
              .mul(pow(t, float(0.72)))
              .add(float(0.74).mul(pow(t, float(1.44)))),
          )
          .mul(float(0.45).add(s.x.mul(0.75)));
        const resetAng = s.x.mul(6.28318).add(uTime.mul(s.z).mul(0.8));
        p.x = cos(resetAng).mul(resetR);
        p.y = float(TREE_BOTTOM_Y).add(hReset.mul(float(TREE_HEIGHT)));
        p.z = sin(resetAng).mul(resetR);
        v.xyz = vec3(0.0, 0.28, 0.0);
      });

      posBuf.element(instanceIndex).assign(p);
      velBuf.element(instanceIndex).assign(v);
    })().compute(moteCount);

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const pAttr = posBuf.toAttribute();
    const vAttr = velBuf.toAttribute();
    const sAttr = seedBuf.toAttribute();

    const hProg = clamp(pAttr.y.sub(float(TREE_BOTTOM_Y)).div(float(TREE_HEIGHT + 3.2)), 0.0, 1.0);
    const lifeEnv = smoothstep(0.0, 0.14, hProg).mul(float(1.0).sub(smoothstep(0.68, 1.0, hProg)));
    const flicker = sin(uTime.mul(3.4).add(sAttr.x.mul(31.0)))
      .mul(0.32)
      .add(0.68);
    const speed = length(vAttr);

    const col = mix(color(THEME.primary), color(THEME.accent), smoothstep(0.42, 0.9, sAttr.x));
    const alpha = pinpointDiscMask()
      .mul(lifeEnv)
      .mul(flicker)
      .mul(smoothstep(0.2, 0.9, uTreeMix))
      .mul(0.42);

    mat.positionNode = pAttr;
    mat.rotationNode = velocityScreenAngle(vAttr);
    mat.scaleNode = vec2(sAttr.y.mul(float(1.0).add(clamp(speed.mul(0.35), 0.0, 1.3))), sAttr.y);
    mat.colorNode = col.mul(1.28);
    mat.opacityNode = alpha;

    return {
      moteSprite: createInstancedSprite(mat, moteCount),
      moteCompute: computeNode,
    };
  }, [moteCount, uTime, uDt, uTreeMix]);

  useEffect(() => {
    return () => {
      coreVolumeMat.dispose();
      treeSprite.material.dispose();
      moteSprite.material.dispose();
    };
  }, [coreVolumeMat, treeSprite, moteSprite]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const elapsed = state.clock.elapsedTime;
    uTime.value = elapsed;
    uDt.value = dt;
    uHeartMix.value = sceneClock.heartMix;
    uTreeMix.value = sceneClock.treeMix;
    uHeartBeat.value = sceneClock.heartBeat;
    uHeartSnare.value = sceneClock.heartSnare;
    uHeartWavePos.value = sceneClock.heartWavePos;
    uScatter.value = sceneClock.scatterValue;
    uAudioBass.value = sceneClock.audioBass;
    uAudioTreble.value = sceneClock.audioTreble;

    if (coreMeshRef.current) {
      coreMeshRef.current.rotation.y = elapsed * 0.14;
    }

    if (sceneClock.treeMix > 0.1) {
      void asWebGPURenderer(gl).compute(moteCompute);
    }
  });

  return (
    <group>
      <mesh
        ref={coreMeshRef}
        position={[0, TREE_BOTTOM_Y + TREE_HEIGHT * 0.44, 0]}
        material={coreVolumeMat}
      >
        <cylinderGeometry args={[0.06, 2.25, TREE_HEIGHT * 0.86, 32, 16, true]} />
      </mesh>
      <primitive object={treeSprite} />
      <primitive object={moteSprite} />
    </group>
  );
}

function absFactor(val: Node<"float">) {
  return clamp(val.mul(val), 0.0, 1.44);
}
