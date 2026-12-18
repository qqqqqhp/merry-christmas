import { lazy, Suspense, useEffect } from "react";

import { soundEngine } from "@/audio/sound-engine.ts";
import { BootLoader } from "@/components/boot-loader.tsx";
import { IntroOverlay } from "@/components/intro-overlay.tsx";
import { MainHUD } from "@/components/main-hud.tsx";
import { SeoHead } from "@/components/seo-head.tsx";
import { useSceneStore } from "@/store/use-scene-store.ts";

const ChristmasExperience = lazy(() => import("@/scene/experience.tsx"));

export function App() {
  useEffect(() => {
    const { setBootState, markBootReady } = useSceneStore.getState();
    setBootState(18, "正在加载 3D 渲染引擎...", "Three.js WebGPU · React Three Fiber");
    void soundEngine.preload(800);

    const safetyTimer = setTimeout(() => {
      markBootReady();
    }, 7000);

    return () => {
      clearTimeout(safetyTimer);
    };
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#04070d]">
      <SeoHead />
      <Suspense fallback={null}>
        <ChristmasExperience />
      </Suspense>
      <IntroOverlay />
      <MainHUD />
      <BootLoader />
    </main>
  );
}
