import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  abs,
  clamp,
  color,
  cos,
  float,
  Fn,
  If,
  instancedBufferAttribute,
  instanceIndex,
  length,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  positionLocal,
  pow,
  sin,
  smoothstep,
  storage,
  uniform,
  vec2,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { mulberry32 } from "@/lib/math.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import {
  crystalFlakeMask,
  curlNoise3D,
  pinpointDiscMask,
  starGlintMask,
  velocityScreenAngle,
} from "@/tsl/noise.ts";
import { asWebGPURenderer, createInstancedSprite } from "@/tsl/sprite.ts";

export function StarfieldSnow() {
  const snowDensity = useSceneStore((s) => s.config.snowDensity);
  const { gl, size } = useThree();

  const isMobile = size.width < 768;
  const starCount = isMobile ? 1400 : 2800;
  const snowCount = isMobile ? 8800 : 19000;

  const uTime = useMemo(() => uniform(0), []);
  const uDt = useMemo(() => uniform(0.016), []);
  const uSnowDensity = useMemo(() => uniform(snowDensity), []);
  const uAudioBass = useMemo(() => uniform(0), []);
  const uPrimary = useMemo(() => uniform(new THREE.Color(THEME.primary)), []);
  const uAccent = useMemo(() => uniform(new THREE.Color(THEME.accent)), []);
  const uBgTop = useMemo(() => uniform(new THREE.Color(THEME.bgTop)), []);
  const uBgBottom = useMemo(() => uniform(new THREE.Color(THEME.bgBottom)), []);

  // 1. Multi-curtain Polar Aurora Dome (zero bloom write)
  const auroraMat = useMemo(() => {
    const mat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
    });

    const dir = positionLocal.normalize();
    const h = clamp(dir.y, -0.3, 1.0);
    const skyBase = mix(uBgBottom, uBgTop, smoothstep(-0.08, 0.58, h));

    const bandMask = smoothstep(0.04, 0.28, h).mul(float(1.0).sub(smoothstep(0.45, 0.88, h)));

    const curtainCoord1 = vec3(
      dir.x.mul(3.4).add(uTime.mul(0.025)),
      dir.z.mul(2.8).sub(uTime.mul(0.018)),
      uTime.mul(0.03),
    );
    const curtainCoord2 = vec3(
      dir.x.mul(5.8).sub(uTime.mul(0.04)),
      dir.z.mul(4.5).add(uTime.mul(0.022)),
      uTime.mul(0.04).add(7.3),
    );

    const wave1 = mx_noise_float(curtainCoord1).mul(0.5).add(0.5);
    const wave2 = mx_fractal_noise_float(curtainCoord2).mul(0.5).add(0.5);
    const ribs = pow(abs(sin(dir.x.mul(9.0).add(wave1.mul(4.8)).add(uTime.mul(0.18)))), float(3.2));
    const curtain = smoothstep(0.32, 0.85, wave1.mul(0.6).add(wave2.mul(0.4))).mul(
      float(0.55).add(ribs.mul(0.65)),
    );

    const auroraEmerald = mix(color("#1ee8b8"), uPrimary, float(0.42));
    const auroraViolet = mix(color("#6f68ff"), uAccent, float(0.3));
    const auroraCol = mix(
      auroraEmerald,
      auroraViolet,
      smoothstep(0.28, 0.72, dir.y.add(wave2.mul(0.2))),
    );

    const audioMod = float(0.42).add(uAudioBass.mul(0.28));
    const finalSky = skyBase.add(auroraCol.mul(curtain).mul(bandMask).mul(audioMod));

    mat.colorNode = finalSky;
    return mat;
  }, [uTime, uAudioBass, uPrimary, uAccent, uBgTop, uBgBottom]);

  // 2. Scintillating Deep Hemisphere Starfield
  const starsSprite = useMemo(() => {
    const rand = mulberry32(122599);
    const posArr = new Float32Array(starCount * 3);
    const seedArr = new Float32Array(starCount * 4);

    for (let i = 0; i < starCount; i++) {
      const r = 46 + rand() * 68;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(clampNum(1 - rand() * 1.15, -0.18, 1));
      posArr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      posArr[i * 3 + 1] = r * Math.cos(phi) + 4;
      posArr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      seedArr[i * 4] = rand();
      seedArr[i * 4 + 1] = rand() > 0.9 ? 0.24 + rand() * 0.22 : 0.08 + rand() * 0.14;
      seedArr[i * 4 + 2] = rand();
      seedArr[i * 4 + 3] = rand() > 0.9 ? 1.0 : 0.0;
    }

    const posAttr = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(posArr, 3),
      "vec3",
    );
    const seedAttr = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(seedArr, 4),
      "vec4",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const twinkle = sin(uTime.mul(float(1.4).add(seedAttr.x.mul(3.2))).add(seedAttr.x.mul(40.0)))
      .mul(0.32)
      .add(0.68);
    const mask = mix(pinpointDiscMask(), starGlintMask(), seedAttr.w);
    const starTint = mix(color("#d8ebff"), uAccent, smoothstep(0.55, 1.0, seedAttr.z).mul(0.55));
    const alpha = mask.mul(twinkle).mul(float(0.52).add(seedAttr.w.mul(0.45)));

    mat.positionNode = posAttr;
    mat.scaleNode = vec2(seedAttr.y.mul(float(0.85).add(twinkle.mul(0.3))));
    mat.colorNode = starTint.mul(float(1.0).add(seedAttr.w.mul(0.45)));
    mat.opacityNode = alpha;

    return createInstancedSprite(mat, starCount);
  }, [starCount, uTime, uAccent]);

  // 3. GPU-Compute Driving Wind-Swept Snowfall (crisp small ice crystals + velocity streaks)
  const { snowSprite, snowCompute } = useMemo(() => {
    const rand = mulberry32(440912);
    const posArr = new Float32Array(snowCount * 3);
    const velArr = new Float32Array(snowCount * 3);
    const seedArr = new Float32Array(snowCount * 4);

    for (let i = 0; i < snowCount; i++) {
      posArr[i * 3] = (rand() - 0.5) * 54.0;
      posArr[i * 3 + 1] = -5.5 + rand() * 25.5;
      posArr[i * 3 + 2] = -22.0 + rand() * 40.0;

      velArr[i * 3] = -2.2 - rand() * 1.4;
      velArr[i * 3 + 1] = -1.6 - rand() * 1.6;
      velArr[i * 3 + 2] = (rand() - 0.5) * 0.9;

      const isBokehFlurry = rand() > 0.88 ? 1.0 : 0.0;
      seedArr[i * 4] = rand();
      // Small crisp crystals, avoiding distracting foreground blur
      seedArr[i * 4 + 1] = isBokehFlurry > 0.5 ? 0.05 + rand() * 0.02 : 0.024 + rand() * 0.032;
      seedArr[i * 4 + 2] = 0.65 + rand() * 0.85; // wind susceptibility
      seedArr[i * 4 + 3] = isBokehFlurry;
    }

    const posBuf = storage(new THREE.StorageInstancedBufferAttribute(posArr, 3), "vec3", snowCount);
    const velBuf = storage(new THREE.StorageInstancedBufferAttribute(velArr, 3), "vec3", snowCount);
    const seedBuf = storage(
      new THREE.StorageInstancedBufferAttribute(seedArr, 4),
      "vec4",
      snowCount,
    );

    const computeNode = Fn(() => {
      const p = posBuf.element(instanceIndex).toVar();
      const v = velBuf.element(instanceIndex).toVar();
      const s = seedBuf.element(instanceIndex);

      // Surging winter wind gusts sweeping diagonally across the observatory
      const gustWave = sin(uTime.mul(0.32).add(p.z.mul(0.09)))
        .mul(0.5)
        .add(0.5);
      const squallBand = sin(uTime.mul(0.58).sub(p.y.mul(0.14)))
        .mul(0.5)
        .add(0.5);
      const windX = float(-2.85).sub(gustWave.mul(2.4)).sub(squallBand.mul(1.1)).mul(s.z);
      const windZ = float(-0.55).add(cos(uTime.mul(0.24).add(p.x.mul(0.08))).mul(0.85));

      const eddies = curlNoise3D(p.mul(0.14).add(vec3(uTime.mul(0.16), uTime.mul(0.08), 0.0)));
      const targetVel = vec3(windX, float(-1.75).sub(s.z.mul(1.15)), windZ).add(eddies.mul(1.65));

      v.assign(mix(v, targetVel, clamp(uDt.mul(3.4), 0.0, 1.0)));
      p.addAssign(v.mul(uDt));

      // Seamless cyclic bounding box
      If(p.y.lessThan(-5.5), () => {
        p.y = float(20.0);
        p.x = s.x
          .sub(0.5)
          .mul(54.0)
          .add(sin(uTime.add(s.x.mul(20.0))).mul(4.0));
      });
      If(p.x.lessThan(-27.0), () => {
        p.x.addAssign(float(54.0));
      });
      If(p.x.greaterThan(27.0), () => {
        p.x.subAssign(float(54.0));
      });
      If(p.z.lessThan(-22.0), () => {
        p.z.addAssign(float(40.0));
      });
      If(p.z.greaterThan(18.0), () => {
        p.z.subAssign(float(40.0));
      });

      posBuf.element(instanceIndex).assign(p);
      velBuf.element(instanceIndex).assign(v);
    })().compute(snowCount);

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const pAttr = posBuf.toAttribute();
    const vAttr = velBuf.toAttribute();
    const sAttr = seedBuf.toAttribute();

    const speed = length(vAttr);
    const w = sAttr.y;
    // Velocity-aligned streak elongation creates driving wind-swept blizzard presence
    const streakLen = w.mul(float(1.25).add(clamp(speed.mul(0.34), 0.0, 1.85)));

    // Keep immediate close-up foreground over hero tree silhouette slightly softer so tree stays crisp
    const closeCenterFade = smoothstep(5.5, 11.5, pAttr.z).mul(
      float(1.0).sub(smoothstep(0.0, 5.2, length(pAttr.xy))),
    );
    const sightlineKeep = float(1.0).sub(closeCenterFade.mul(0.55));

    // Density mask (edge0 < edge1 strictly required by WGSL/Metal smoothstep)
    const densityCap = clamp(uSnowDensity.div(1.25), 0.05, 1.0);
    const densityEnable = float(1.0).sub(
      smoothstep(densityCap.sub(0.05), densityCap, sAttr.x.mul(0.95)),
    );
    const groundFade = smoothstep(-5.0, -3.3, pAttr.y);
    const shimmer = sin(uTime.mul(4.2).add(sAttr.x.mul(45.0)))
      .mul(0.22)
      .add(0.78);

    const mask = crystalFlakeMask();
    const flakeCol = mix(color("#c4dcff"), color("#f0f7ff"), sAttr.w.mul(0.5).add(0.5));
    const alpha = mask
      .mul(sightlineKeep)
      .mul(densityEnable)
      .mul(groundFade)
      .mul(shimmer)
      .mul(float(0.66).add(sAttr.w.mul(0.2)));

    mat.positionNode = pAttr;
    mat.rotationNode = velocityScreenAngle(vAttr);
    mat.scaleNode = vec2(streakLen, w);
    mat.colorNode = flakeCol.mul(1.12);
    mat.opacityNode = alpha;

    return {
      snowSprite: createInstancedSprite(mat, snowCount),
      snowCompute: computeNode,
    };
  }, [snowCount, uTime, uDt, uSnowDensity]);

  useEffect(() => {
    return () => {
      auroraMat.dispose();
      starsSprite.material.dispose();
      snowSprite.material.dispose();
    };
  }, [auroraMat, starsSprite, snowSprite]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    uTime.value = state.clock.elapsedTime;
    uDt.value = dt;
    uSnowDensity.value = snowDensity;
    uAudioBass.value = sceneClock.audioBass;

    if (snowDensity > 0.02) {
      void asWebGPURenderer(gl).compute(snowCompute);
    }
  });

  return (
    <group>
      <mesh material={auroraMat}>
        <sphereGeometry args={[130, 48, 32]} />
      </mesh>
      <primitive object={starsSprite} />
      <primitive object={snowSprite} />
    </group>
  );
}

function clampNum(v: number, minVal: number, maxVal: number): number {
  return Math.max(minVal, Math.min(maxVal, v));
}
