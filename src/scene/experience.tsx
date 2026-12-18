import { Canvas } from "@react-three/fiber";
import { lazy, Suspense, useRef } from "react";
import * as THREE from "three/webgpu";

import { CameraDirector } from "@/scene/core/camera-director.tsx";
import { SceneLighting } from "@/scene/core/lighting.tsx";
import { PostEffects } from "@/scene/core/post-effects.tsx";
import { GroundStardust } from "@/scene/ground/ground-stardust.tsx";
import { StarfieldSnow } from "@/scene/sky/starfield-snow.tsx";
import { HeartBeatWaves } from "@/scene/tree/heart-beat-waves.tsx";
import { ParticleTree } from "@/scene/tree/particle-tree.tsx";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import { detectWebGPUBackend } from "@/tsl/sprite.ts";

const MainActStage = lazy(() => import("@/scene/main-act-stage.tsx"));

const CANVAS_DPR: [number, number] = [1, 2];
const INITIAL_CAMERA = {
  position: [0, 2.8, 42.0] as [number, number, number],
  fov: 44,
  near: 0.1,
  far: 260,
};
const BG_COLOR_ARGS: [string] = ["#02050b"];
const FOG_ARGS: [string, number] = ["#02050b", 0.004];

async function createWebGPURenderer(props: unknown) {
  const { setBootState } = useSceneStore.getState();
  setBootState(34, "正在初始化 WebGPU 图形管线...", "检测 GPU 适配器与 AgX 色调映射");

  const renderer = new THREE.WebGPURenderer({
    ...(props as ConstructorParameters<typeof THREE.WebGPURenderer>[0]),
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  await renderer.init();

  sceneClock.isWebGPU = detectWebGPUBackend(renderer);
  setBootState(
    46,
    sceneClock.isWebGPU ? "WebGPU 硬件加速已就绪" : "图形引擎已就绪",
    sceneClock.isWebGPU ? "WebGPU Compute Backend" : "WebGL2 Compatibility Backend",
  );
  return renderer;
}

export function ChristmasExperience() {
  const fogRef = useRef<THREE.FogExp2 | null>(null);

  return (
    <div className="fixed inset-0 z-0 h-full w-full">
      <Canvas dpr={CANVAS_DPR} flat camera={INITIAL_CAMERA} gl={createWebGPURenderer}>
        <color attach="background" args={BG_COLOR_ARGS} />
        <fogExp2 ref={fogRef} attach="fog" args={FOG_ARGS} />

        <SceneLighting />
        <CameraDirector fogRef={fogRef} />
        <StarfieldSnow />

        <ParticleTree />
        <HeartBeatWaves />
        <GroundStardust />

        <Suspense fallback={null}>
          <MainActStage />
        </Suspense>

        <PostEffects />
      </Canvas>
    </div>
  );
}

export default ChristmasExperience;
