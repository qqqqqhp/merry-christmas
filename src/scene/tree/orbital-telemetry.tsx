import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  clamp,
  float,
  instancedBufferAttribute,
  mix,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { sceneClock } from "@/store/use-scene-store.ts";
import { softDiscMask } from "@/tsl/noise.ts";
import { createInstancedSprite } from "@/tsl/sprite.ts";

interface GyroRingSpec {
  radius: number;
  width: number;
  tiltX: number;
  tiltZ: number;
  segments: number;
  spinSpeed: number;
  yOffset: number;
}

interface ProbeOrbitSpec {
  rX: number;
  rZ: number;
  yCenter: number;
  yTilt: number;
  speed: number;
  phase: number;
  isAccent: boolean;
}

const GYRO_SPECS: GyroRingSpec[] = [
  {
    radius: 5.05,
    width: 0.0085,
    tiltX: 0.24,
    tiltZ: 0.16,
    segments: 3,
    spinSpeed: 0.2,
    yOffset: -0.35,
  },
  {
    radius: 5.85,
    width: 0.008,
    tiltX: -0.3,
    tiltZ: 0.36,
    segments: 5,
    spinSpeed: -0.16,
    yOffset: 0.85,
  },
  {
    radius: 6.65,
    width: 0.0075,
    tiltX: 0.18,
    tiltZ: -0.28,
    segments: 4,
    spinSpeed: 0.12,
    yOffset: 2.05,
  },
];

const PROBE_SPECS: ProbeOrbitSpec[] = [
  { rX: 4.85, rZ: 4.4, yCenter: -1.6, yTilt: 0.72, speed: 0.42, phase: 0.4, isAccent: false },
  { rX: 5.75, rZ: 5.3, yCenter: -0.1, yTilt: -0.95, speed: -0.35, phase: 1.9, isAccent: true },
  { rX: 6.25, rZ: 5.8, yCenter: 1.35, yTilt: 1.18, speed: 0.31, phase: 3.2, isAccent: false },
  { rX: 5.35, rZ: 4.95, yCenter: 2.75, yTilt: -0.82, speed: -0.46, phase: 4.4, isAccent: true },
  { rX: 6.9, rZ: 6.55, yCenter: 0.75, yTilt: 1.45, speed: 0.26, phase: 5.3, isAccent: false },
  { rX: 6.3, rZ: 5.95, yCenter: 3.85, yTilt: 0.6, speed: -0.37, phase: 2.6, isAccent: true },
];

const TRAIL_STEPS = 28;

function sampleProbePosition(
  spec: ProbeOrbitSpec,
  time: number,
  scatter: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const theta = spec.phase + time * spec.speed;
  const expand = 1 + scatter * 1.32;
  const x = Math.cos(theta) * spec.rX * expand;
  const z = Math.sin(theta) * spec.rZ * expand;
  const y = spec.yCenter + Math.sin(theta + spec.phase) * spec.yTilt;
  out.set(x, y, z);
  return out;
}

export function OrbitalTelemetry() {
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const uTime = useMemo(() => uniform(0), []);
  const uBuild = useMemo(() => uniform(0), []);
  const uScatter = useMemo(() => uniform(0), []);
  const uPrimary = useMemo(() => uniform(new THREE.Color(THEME.primary)), []);
  const uAccent = useMemo(() => uniform(new THREE.Color(THEME.accent)), []);
  const uTip = useMemo(() => uniform(new THREE.Color(THEME.tip)), []);

  const ringVisuals = useMemo(() => {
    return GYRO_SPECS.map((spec, idx) => {
      const geo = new THREE.TorusGeometry(spec.radius, spec.width, 8, 128);
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const arcPhase = uv()
        .x.mul(spec.segments * Math.PI * 2)
        .sub(uTime.mul(spec.spinSpeed * 2.5));
      const arcMask = smoothstep(0.15, 0.78, sin(arcPhase).mul(0.5).add(0.5));
      const reveal = smoothstep(0.32 + idx * 0.1, 0.9, uBuild);
      const fade = float(1.0).sub(uScatter.mul(0.55));
      const col = mix(uPrimary, idx === 1 ? uAccent : uTip, float(0.32));
      const alpha = clamp(arcMask.mul(reveal).mul(fade).mul(0.16), 0.0, 0.28);

      mat.colorNode = col;
      mat.opacityNode = alpha;
      return { geo, mat };
    });
  }, [uTime, uBuild, uScatter, uPrimary, uAccent, uTip]);

  const totalProbes = PROBE_SPECS.length * TRAIL_STEPS;
  const { probeSprite, posAttr, posArray } = useMemo(() => {
    const pArr = new Float32Array(totalProbes * 3);
    const metaArr = new Float32Array(totalProbes * 3); // [trailNorm, size, isAccent]

    for (let i = 0; i < PROBE_SPECS.length; i++) {
      const spec = PROBE_SPECS[i];
      for (let step = 0; step < TRAIL_STEPS; step++) {
        const idx = i * TRAIL_STEPS + step;
        const trailNorm = 1 - step / (TRAIL_STEPS - 1);
        metaArr[idx * 3] = trailNorm;
        metaArr[idx * 3 + 1] = step === 0 ? 0.13 : 0.024 + trailNorm * 0.045;
        metaArr[idx * 3 + 2] = spec.isAccent ? 1 : 0;
      }
    }

    const posInstAttr = new THREE.InstancedBufferAttribute(pArr, 3);
    const iPos = instancedBufferAttribute<"vec3">(posInstAttr, "vec3");
    const iMeta = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(metaArr, 3),
      "vec3",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const reveal = smoothstep(0.35, 0.92, uBuild);
    const mask = softDiscMask();
    const col = mix(uPrimary, uAccent, iMeta.z).mul(float(0.9).add(iMeta.x.mul(0.6)));
    const alpha = mask.mul(iMeta.x).mul(reveal).mul(0.75);

    mat.positionNode = iPos;
    mat.scaleNode = vec2(iMeta.y);
    mat.colorNode = col;
    mat.opacityNode = alpha;

    return {
      probeSprite: createInstancedSprite(mat, totalProbes),
      posAttr: posInstAttr,
      posArray: pArr,
    };
  }, [totalProbes, uBuild, uPrimary, uAccent]);

  useEffect(() => {
    return () => {
      for (const rv of ringVisuals) {
        rv.geo.dispose();
        rv.mat.dispose();
      }
      probeSprite.material.dispose();
    };
  }, [ringVisuals, probeSprite]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    uTime.value = t;
    uBuild.value = sceneClock.buildProgress;
    uScatter.value = sceneClock.scatterValue;

    for (let i = 0; i < GYRO_SPECS.length; i++) {
      const mesh = ringRefs.current[i];
      if (!mesh) continue;
      const spec = GYRO_SPECS[i];
      const expand = 1 + sceneClock.scatterValue * 0.42;
      mesh.scale.setScalar(expand);
      mesh.rotation.x = spec.tiltX + Math.sin(t * 0.25 + i) * 0.04;
      mesh.rotation.z = spec.tiltZ;
      mesh.rotation.y = t * spec.spinSpeed;
    }

    for (let i = 0; i < PROBE_SPECS.length; i++) {
      const spec = PROBE_SPECS[i];
      for (let step = 0; step < TRAIL_STEPS; step++) {
        const sampleT = t - step * 0.032;
        sampleProbePosition(spec, sampleT, sceneClock.scatterValue, tmpPos);
        const idx = (i * TRAIL_STEPS + step) * 3;
        posArray[idx] = tmpPos.x;
        posArray[idx + 1] = tmpPos.y;
        posArray[idx + 2] = tmpPos.z;
      }
    }
    posAttr.needsUpdate = true;
  });

  return (
    <group>
      {GYRO_SPECS.map((spec, i) => (
        <mesh
          key={i}
          ref={(el) => {
            ringRefs.current[i] = el;
          }}
          position={[0, spec.yOffset, 0]}
          geometry={ringVisuals[i].geo}
          material={ringVisuals[i].mat}
        />
      ))}
      <primitive object={probeSprite} />
    </group>
  );
}
