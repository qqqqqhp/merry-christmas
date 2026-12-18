import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  abs,
  clamp,
  cos,
  exp,
  float,
  instancedBufferAttribute,
  mix,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { evaluateTreeProfileRadius, mulberry32, TREE_BOTTOM_Y, TREE_HEIGHT } from "@/lib/math.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import { pinpointDiscMask, starGlintMask } from "@/tsl/noise.ts";
import { createInstancedSprite } from "@/tsl/sprite.ts";

interface RibbonSpec {
  turns: number;
  phaseOffset: number;
  direction: number;
  radialPad: number;
  waveAmp: number;
  waveFreq: number;
  width: number;
  speed: number;
}

// Hairline gossamer filigree threads (no thick toothpaste tubes)
const STREAM_SPECS: RibbonSpec[] = [
  {
    turns: 4.8,
    phaseOffset: 0.0,
    direction: 1,
    radialPad: 0.14,
    waveAmp: 0.24,
    waveFreq: 3.1,
    width: 0.0095,
    speed: 0.28,
  },
  {
    turns: 4.1,
    phaseOffset: 2.25,
    direction: -1,
    radialPad: 0.22,
    waveAmp: 0.3,
    waveFreq: 2.4,
    width: 0.0085,
    speed: 0.22,
  },
  {
    turns: 5.5,
    phaseOffset: 4.35,
    direction: 0.72,
    radialPad: 0.08,
    waveAmp: 0.2,
    waveFreq: 4.2,
    width: 0.0075,
    speed: 0.35,
  },
];

function createOrganicStreamCurve(spec: RibbonSpec): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const samples = 130;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const h = 0.03 + u * 0.94;
    const baseR = evaluateTreeProfileRadius(h);
    const organicWobble =
      Math.sin(u * Math.PI * spec.waveFreq + spec.phaseOffset) * spec.waveAmp * (1 - h * 0.65);
    const r = Math.max(0.18, baseR + spec.radialPad + organicWobble);
    const theta = spec.phaseOffset + spec.direction * u * Math.PI * 2 * spec.turns;
    const ySag = Math.cos(u * Math.PI * spec.waveFreq * 2) * 0.14 * (1 - h * 0.5);
    const y = TREE_BOTTOM_Y + h * TREE_HEIGHT + ySag;
    pts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
  }
  return new THREE.CatmullRomCurve3(pts);
}

export function SpiralGarlands() {
  const garlands = useSceneStore((s) => s.config.garlands);
  const { size } = useThree();
  const groupRef = useRef<THREE.Group>(null);

  const activeCount = Math.min(STREAM_SPECS.length, garlands);
  const isMobile = size.width < 768;
  const pearlCount = isMobile ? 900 : 1800;

  const uTime = useMemo(() => uniform(0), []);
  const uBuild = useMemo(() => uniform(0), []);
  const uScatter = useMemo(() => uniform(0), []);
  const uColorGarland = useMemo(() => uniform(new THREE.Color(THEME.garland)), []);
  const uColorAccent = useMemo(() => uniform(new THREE.Color(THEME.accent)), []);
  const uColorTip = useMemo(() => uniform(new THREE.Color(THEME.tip)), []);

  const ribbons = useMemo(() => {
    return STREAM_SPECS.slice(0, activeCount).map((spec, idx) => {
      const curve = createOrganicStreamCurve(spec);
      const geo = new THREE.TubeGeometry(curve, 220, spec.width, 6, false);

      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });

      const progressU = uv().x;
      const radialV = uv().y;
      const revealFront = float(1.04).sub(uBuild.mul(1.14));
      const hApprox = progressU.mul(0.94).add(0.03);
      const reveal = smoothstep(revealFront.sub(0.14), revealFront.add(0.08), hApprox).mul(
        smoothstep(0.15, 0.55, uBuild),
      );

      const flowDir = float(spec.direction >= 0 ? 1 : -1);
      const packetPhase = progressU.mul(14.0).sub(uTime.mul(spec.speed * 4.5).mul(flowDir));
      const wavePulse = pow(sin(packetPhase).mul(0.5).add(0.5), float(3.8));
      const crossFade = exp(pow(abs(radialV.sub(0.5)).mul(2.0), float(2.0)).mul(-2.4));

      const col = mix(uColorGarland, idx === 1 ? uColorAccent : uColorTip, wavePulse.mul(0.55));
      const alpha = crossFade
        .mul(float(0.09).add(wavePulse.mul(0.24)))
        .mul(reveal)
        .mul(float(1.0).sub(uScatter.mul(0.85)));

      mat.colorNode = col;
      mat.opacityNode = clamp(alpha, 0.0, 0.34);

      return { geo, mat };
    });
  }, [activeCount, uTime, uBuild, uScatter, uColorGarland, uColorAccent, uColorTip]);

  const pearlSprite = useMemo(() => {
    if (activeCount === 0) return null;

    const rand = mulberry32(314159);
    const curves = STREAM_SPECS.slice(0, activeCount).map(createOrganicStreamCurve);
    const posArr = new Float32Array(pearlCount * 3);
    const galArr = new Float32Array(pearlCount * 3);
    const metaArr = new Float32Array(pearlCount * 4);

    const tmpPt = new THREE.Vector3();
    for (let i = 0; i < pearlCount; i++) {
      const sIdx = i % curves.length;
      const spec = STREAM_SPECS[sIdx];
      const u = rand();
      curves[sIdx].getPointAt(u, tmpPt);

      const jitter = 0.04 + rand() * 0.14;
      const jAng = rand() * Math.PI * 2;
      posArr[i * 3] = tmpPt.x + Math.cos(jAng) * jitter;
      posArr[i * 3 + 1] = tmpPt.y + (rand() - 0.5) * 0.1;
      posArr[i * 3 + 2] = tmpPt.z + Math.sin(jAng) * jitter;

      const gR = 6.0 + rand() * 14.0;
      const gA = rand() * Math.PI * 2;
      galArr[i * 3] = Math.cos(gA) * gR;
      galArr[i * 3 + 1] = (rand() - 0.5) * 7.5;
      galArr[i * 3 + 2] = Math.sin(gA) * gR;

      metaArr[i * 4] = 0.03 + u * 0.94;
      metaArr[i * 4 + 1] = rand() * Math.PI * 2;
      metaArr[i * 4 + 2] = spec.direction >= 0 ? 1.0 : -1.0;
      metaArr[i * 4 + 3] = rand() > 0.88 ? 0.042 + rand() * 0.03 : 0.018 + rand() * 0.022;
    }

    const iPos = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(posArr, 3),
      "vec3",
    );
    const iGal = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(galArr, 3),
      "vec3",
    );
    const iMeta = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(metaArr, 4),
      "vec4",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const orbitSpin = iMeta.z.mul(uTime.mul(0.2));
    const rx = iPos.x.mul(cos(orbitSpin)).sub(iPos.z.mul(sin(orbitSpin)));
    const rz = iPos.x.mul(sin(orbitSpin)).add(iPos.z.mul(cos(orbitSpin)));
    const flowingPos = vec3(rx, iPos.y.add(sin(uTime.mul(1.4).add(iMeta.y)).mul(0.06)), rz);

    const revealFront = float(1.04).sub(uBuild.mul(1.14));
    const reveal = smoothstep(revealFront.sub(0.14), revealFront.add(0.08), iMeta.x).mul(
      smoothstep(0.15, 0.55, uBuild),
    );
    const glint = pow(
      sin(uTime.mul(3.2).add(iMeta.y.mul(6.0)))
        .mul(0.5)
        .add(0.5),
      float(2.4),
    );
    const mask = mix(pinpointDiscMask(), starGlintMask(), smoothstep(0.035, 0.06, iMeta.w));

    const col = mix(uColorGarland, uColorAccent, smoothstep(0.032, 0.068, iMeta.w));
    const alpha = mask.mul(float(0.24).add(glint.mul(0.45))).mul(reveal);

    mat.positionNode = mix(flowingPos, iGal, uScatter);
    mat.scaleNode = vec2(iMeta.w.mul(float(0.85).add(glint.mul(0.32))));
    mat.colorNode = col.mul(1.15);
    mat.opacityNode = alpha;

    return createInstancedSprite(mat, pearlCount);
  }, [activeCount, pearlCount, uTime, uBuild, uScatter, uColorGarland, uColorAccent]);

  useEffect(() => {
    return () => {
      for (const r of ribbons) {
        r.geo.dispose();
        r.mat.dispose();
      }
      pearlSprite?.material.dispose();
    };
  }, [ribbons, pearlSprite]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    uTime.value = t;
    uBuild.value = sceneClock.buildProgress;
    uScatter.value = sceneClock.scatterValue;
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.08;
    }
  });

  if (activeCount === 0) return null;

  return (
    <group ref={groupRef}>
      {ribbons.map((r, i) => (
        <mesh key={i} geometry={r.geo} material={r.mat} />
      ))}
      {pearlSprite && <primitive object={pearlSprite} />}
    </group>
  );
}
