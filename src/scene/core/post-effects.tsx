import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { chromaticAberration } from "three/addons/tsl/display/ChromaticAberrationNode.js";
import { film } from "three/addons/tsl/display/FilmNode.js";
import type Node from "three/src/nodes/core/Node.js";
import { float, length, pass, screenUV, smoothstep, uniform, vec2, vec4 } from "three/tsl";
import * as THREE from "three/webgpu";

import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";

/**
 * Native Three.js r187 RenderPipeline with HDR luminance-threshold Bloom.
 * Keeps single-target ReflectorNode passes 100% compatible across WebGPU and WebGL2
 * while letting bright HDR stars, ornaments, and fireworks bloom cleanly over dark ice.
 */
export function PostEffects() {
  const bloomIntensity = useSceneStore((s) => s.config.bloomIntensity);
  const { gl, scene, camera } = useThree();

  const { pipeline, bloomStrength } = useMemo(() => {
    const renderer = gl as unknown as THREE.WebGPURenderer;
    const strengthUniform = uniform(bloomIntensity * 0.58);

    const scenePass = pass(scene, camera);
    const sceneColor = scenePass.getTextureNode("output");
    const bloomPass = bloom(sceneColor, strengthUniform, 0.52, 0.78);

    const caColor = chromaticAberration(
      sceneColor,
      float(0.042),
      vec2(0.5, 0.5),
      float(1.0),
    ) as unknown as Node<"vec4">;
    const combined = caColor.add(bloomPass);

    const radialDist = length(screenUV.sub(0.5));
    const vignette = float(1.0).sub(smoothstep(0.38, 1.0, radialDist).mul(0.34));
    const graded = vec4(combined.rgb.mul(vignette), combined.a);

    const rp = new THREE.RenderPipeline(renderer);
    rp.outputNode = film(graded, float(0.014));

    return { pipeline: rp, bloomStrength: strengthUniform };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);

  useEffect(() => {
    return () => {
      pipeline.dispose();
    };
  }, [pipeline]);

  // Priority 1 executes after all priority-0 compute dispatches & takes over rendering
  useFrame(() => {
    const audioBoost = 1 + sceneClock.audioBass * 0.16;
    bloomStrength.value = bloomIntensity * 0.58 * audioBoost;
    pipeline.render();
  }, 1);

  return null;
}
