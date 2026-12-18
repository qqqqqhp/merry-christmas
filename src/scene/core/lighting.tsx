import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { TREE_TOP_Y } from "@/lib/math.ts";
import { sceneClock } from "@/store/use-scene-store.ts";

/**
 * WebGPU-compatible observatory lighting driven purely by `sceneClock`
 * so act transitions never trigger React re-renders.
 */
export function SceneLighting() {
  const apexLightRef = useRef<THREE.PointLight>(null);
  const coreLightRef = useRef<THREE.PointLight>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const notScattered = 1 - sceneClock.scatterValue * 0.85;
    const bassLift = 1 + sceneClock.audioBass * 0.32;

    if (apexLightRef.current) {
      apexLightRef.current.intensity =
        sceneClock.starIntensity * notScattered * (98 + Math.sin(t * 2.2) * 12) * bassLift;
    }

    if (coreLightRef.current) {
      coreLightRef.current.position.set(
        Math.cos(t * 0.35) * 1.1,
        1.2 + Math.sin(t * 0.5) * 0.65,
        Math.sin(t * 0.35) * 1.1,
      );
      const activeMix = Math.max(sceneClock.treeMix, sceneClock.heartMix * 0.65);
      coreLightRef.current.intensity =
        activeMix * notScattered * (96 + Math.sin(t * 1.4) * 14) * bassLift;
    }
  });

  return (
    <group>
      <hemisphereLight args={["#1a2b4d", "#02050b", 0.44]} />
      <directionalLight position={[-12, 16, -11]} color="#9bc0f5" intensity={1.45} />
      <directionalLight position={[8, 9, 10]} color="#ffe6c8" intensity={0.55} />

      <pointLight
        ref={apexLightRef}
        position={[0, TREE_TOP_Y + 0.35, 0.4]}
        color={THEME.accent}
        intensity={0}
        distance={26}
        decay={2}
      />

      <pointLight
        ref={coreLightRef}
        position={[0, 1.2, 0]}
        color={THEME.primary}
        intensity={0}
        distance={22}
        decay={2}
      />
    </group>
  );
}
