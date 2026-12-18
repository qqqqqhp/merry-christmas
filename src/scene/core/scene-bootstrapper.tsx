import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import * as THREE from "three/webgpu";

import { soundEngine } from "@/audio/sound-engine.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import { asWebGPURenderer } from "@/tsl/sprite.ts";

function waitNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function waitDelay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Coordinates one-time PMREM environment baking, font & audio warmup,
 * full-scene async shader compilation, and first-frame render synchronization behind BootLoader.
 */
export function SceneBootstrapper() {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    let cancelled = false;
    let envRT: THREE.RenderTarget | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let roomScene: RoomEnvironment | null = null;

    const { setBootState, markBootReady } = useSceneStore.getState();

    async function warmup() {
      setBootState(52, "正在构建冬夜星尘与冰面反射场景...", "120,000+ GPU 粒子缓冲区");
      await waitNextFrame();
      if (cancelled) return;

      setBootState(60, "正在烘焙环境反射贴图...", "PMREM · RoomEnvironment");
      try {
        roomScene = new RoomEnvironment();
        pmrem = new THREE.PMREMGenerator(gl as unknown as THREE.WebGPURenderer);
        envRT = pmrem.fromScene(roomScene, 0.04);
        if (!cancelled) {
          scene.environment = envRT.texture;
          scene.environmentIntensity = 0.55;
        }
      } catch {
        // Safe no-op if fallback backend skips PMREM
      }
      if (cancelled) return;

      setBootState(72, "正在预热冬夜配乐与空间音效...", "Audio Stream · Web Audio");
      const fontsReady =
        typeof document !== "undefined" && document.fonts?.ready
          ? Promise.race([document.fonts.ready.then(() => undefined), waitDelay(500)])
          : Promise.resolve();
      await Promise.all([soundEngine.preload(650), fontsReady]);
      if (cancelled) return;

      setBootState(
        84,
        "正在异步编译 WGSL 着色器与后处理管线...",
        sceneClock.isWebGPU ? "WebGPU · TSL Compute · Bloom" : "WebGL2 Fallback · TSL · Bloom",
      );

      const renderer = asWebGPURenderer(gl) as THREE.WebGPURenderer & {
        compileAsync?: (targetScene: THREE.Scene, targetCamera: THREE.Camera) => Promise<void>;
      };

      try {
        if (typeof renderer.compileAsync === "function") {
          await renderer.compileAsync(scene, camera);
        }
      } catch {
        // Non-fatal: individual nodes still compile lazily on render
      }
      if (cancelled) return;

      setBootState(
        95,
        "正在同步首帧渲染与星光缓存...",
        sceneClock.isWebGPU ? "WebGPU Pipeline Ready" : "WebGL2 Pipeline Ready",
      );
      await waitNextFrame();
      await waitNextFrame();
      if (cancelled) return;

      markBootReady();
    }

    void warmup();

    return () => {
      cancelled = true;
      scene.environment = null;
      envRT?.dispose();
      pmrem?.dispose();
      roomScene?.dispose();
    };
  }, [gl, scene, camera]);

  return null;
}
