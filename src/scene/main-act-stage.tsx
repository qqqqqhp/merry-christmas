import { SceneBootstrapper } from "@/scene/core/scene-bootstrapper.tsx";
import { FireworksShow } from "@/scene/fireworks/fireworks-show.tsx";
import { ConstellationAura } from "@/scene/sky/constellation-aura.tsx";
import { OrbitalTelemetry } from "@/scene/tree/orbital-telemetry.tsx";
import { SpiralGarlands } from "@/scene/tree/spiral-garlands.tsx";
import { TreeTopStar } from "@/scene/tree/tree-top-star.tsx";

/**
 * Deferred main-act 3D subsystems split out of the critical entry bundle,
 * mounted during BootLoader so SceneBootstrapper pre-compiles 100% of shaders upfront.
 */
export function MainActStage() {
  return (
    <group>
      <SpiralGarlands />
      <TreeTopStar />
      <OrbitalTelemetry />
      <ConstellationAura />
      <FireworksShow />
      <SceneBootstrapper />
    </group>
  );
}

export default MainActStage;
