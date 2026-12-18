import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type Node from "three/src/nodes/core/Node.js";
import {
  abs,
  atan,
  clamp,
  color,
  cos,
  dot,
  exp,
  float,
  instancedBufferAttribute,
  length,
  mix,
  normalView,
  positionViewDirection,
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
import { mulberry32, STAR_POSITION } from "@/lib/math.ts";
import { sceneClock } from "@/store/use-scene-store.ts";
import { fresnelTerm, starGlintMask } from "@/tsl/noise.ts";
import { createInstancedSprite } from "@/tsl/sprite.ts";

/**
 * Builds an elongated 8-point faceted celestial North Star geometry
 * with crisp deep valleys so its silhouette stays sculptural rather than blocky.
 */
function buildCrownStarGeometry(): THREE.BufferGeometry {
  const majorVertR = 0.46;
  const majorHorizR = 0.36;
  const minorR = 0.21;
  const majorValleyR = 0.088;
  const minorValleyR = 0.072;
  const depth = 0.14;

  const points: THREE.Vector2[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 2 === 0;
    const isVertical = i === 0 || i === 4;
    const tipR = isMajor ? (isVertical ? majorVertR : majorHorizR) : minorR;
    const valleyR = isMajor ? majorValleyR : minorValleyR;
    points.push(new THREE.Vector2(Math.cos(a) * tipR, Math.sin(a) * tipR));
    const aNext = a + Math.PI / 8;
    points.push(new THREE.Vector2(Math.cos(aNext) * valleyR, Math.sin(aNext) * valleyR));
  }

  const positions: number[] = [];
  const frontApex: [number, number, number] = [0, 0, depth];
  const backApex: [number, number, number] = [0, 0, -depth];

  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    positions.push(frontApex[0], frontApex[1], frontApex[2], p1.x, p1.y, 0, p2.x, p2.y, 0);
    positions.push(backApex[0], backApex[1], backApex[2], p2.x, p2.y, 0, p1.x, p1.y, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared beaded filigree material for the star crown's dual counter-tilted astrolabe rings.
 */
function createBeadedRingMaterial(
  hexColor: string,
  baseOpacity: number,
  beadSpeed: number,
  uTime: Node<"float">,
  uIntensity: Node<"float">,
) {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const wave = pow(
    sin(uv().x.mul(18.85).sub(uTime.mul(beadSpeed)))
      .mul(0.5)
      .add(0.5),
    float(3.2),
  );
  const beads = float(0.24).add(wave.mul(0.76));
  mat.colorNode = color(hexColor);
  mat.opacityNode = clamp(uIntensity.mul(baseOpacity).mul(beads), 0.0, 0.55);
  return mat;
}

const CROWN_SPARKLE_COUNT = 28;

export function TreeTopStar() {
  const groupRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const flareRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  const uTime = useMemo(() => uniform(0), []);
  const uIntensity = useMemo(() => uniform(0), []);
  const uBass = useMemo(() => uniform(0), []);

  const starGeo = useMemo(() => buildCrownStarGeometry(), []);

  // 1. Sculpted champagne-gold & glacier-platinum faceted North Star core
  const coreMat = useMemo(() => {
    const mat = new THREE.MeshStandardNodeMaterial({
      roughness: 0.14,
      metalness: 0.85,
      transparent: true,
    });
    const viewDot = clamp(abs(dot(normalView, positionViewDirection)), 0.0, 1.0);
    const rimFresnel = fresnelTerm(normalView, positionViewDirection, 2.4);
    const facetSpec = pow(viewDot, float(4.0));
    const twinkle = sin(uTime.mul(2.7))
      .mul(0.14)
      .add(sin(uTime.mul(4.9).add(1.3)).mul(0.08))
      .add(0.86);

    const jewelBase = mix(
      color("#d8b06a"),
      color("#fff1cf"),
      viewDot.mul(0.65).add(facetSpec.mul(0.35)),
    );
    const jewelTint = mix(jewelBase, color(THEME.primary), rimFresnel.mul(0.45));

    mat.colorNode = jewelTint;
    mat.emissiveNode = jewelTint
      .mul(uIntensity)
      .mul(twinkle)
      .mul(float(0.36).add(facetSpec.mul(0.28)).add(rimFresnel.mul(0.22)).add(uBass.mul(0.12)));
    mat.opacityNode = clamp(uIntensity, 0.0, 1.0);
    return mat;
  }, [uTime, uIntensity, uBass]);

  // 2. Crisp billboarded twinkling needle flare (no blown-out white blob)
  const flareMat = useMemo(() => {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const c = uv().sub(0.5).mul(2.0);
    const d = length(c);
    const edge = float(1.0).sub(smoothstep(0.62, 0.98, d));
    const angle = atan(c.y, c.x);

    const coreGlow = exp(d.mul(d).mul(-96.0)).mul(0.44);
    const innerHalo = exp(d.mul(d).mul(-18.0)).mul(0.11);
    const twinkleMain = sin(uTime.mul(2.5)).mul(0.22).add(0.78);
    const twinkleDiag = sin(uTime.mul(3.9).add(1.7)).mul(0.32).add(0.68);

    const raysH = exp(abs(c.y).mul(74.0).negate())
      .mul(exp(abs(c.x).mul(3.0).negate()))
      .mul(0.65)
      .mul(twinkleMain);
    const raysV = exp(abs(c.x).mul(74.0).negate())
      .mul(exp(abs(c.y).mul(2.3).negate()))
      .mul(0.74)
      .mul(twinkleMain);
    const diagRays = pow(abs(cos(angle.mul(2.0).add(0.785))), float(34.0))
      .mul(exp(d.mul(5.8).negate()))
      .mul(0.32)
      .mul(twinkleDiag);

    const intensity = coreGlow
      .add(innerHalo)
      .add(raysH)
      .add(raysV)
      .add(diagRays)
      .mul(edge)
      .mul(uIntensity)
      .mul(float(1.0).add(uBass.mul(0.18)));

    const flareCol = mix(
      color("#9ee9ff"),
      color("#fff1d0"),
      clamp(exp(d.mul(d).mul(-8.0)).add(coreGlow), 0.15, 1.0),
    );
    mat.colorNode = flareCol.mul(0.85);
    mat.opacityNode = clamp(intensity, 0.0, 0.58);
    return mat;
  }, [uTime, uIntensity, uBass]);

  // 3. Delicate champagne-gold & ice-cyan beaded astrolabe rings
  const ring1Mat = useMemo(
    () => createBeadedRingMaterial("#ffd892", 0.32, 1.1, uTime, uIntensity),
    [uTime, uIntensity],
  );
  const ring2Mat = useMemo(
    () => createBeadedRingMaterial("#9ee6ff", 0.26, -0.9, uTime, uIntensity),
    [uTime, uIntensity],
  );

  // 4. Orbiting micro-diamond crown sparkles (28 GPU-animated glints)
  const sparkleSprite = useMemo(() => {
    const rand = mulberry32(771225);
    const specArr = new Float32Array(CROWN_SPARKLE_COUNT * 4); // [orbitR, yOffset, speed, phase]
    const styleArr = new Float32Array(CROWN_SPARKLE_COUNT * 2); // [size, isCyan]

    for (let i = 0; i < CROWN_SPARKLE_COUNT; i++) {
      specArr[i * 4] = 0.36 + rand() * 0.4;
      specArr[i * 4 + 1] = (rand() - 0.5) * 0.68;
      specArr[i * 4 + 2] = (rand() < 0.5 ? -1 : 1) * (0.28 + rand() * 0.42);
      specArr[i * 4 + 3] = rand() * Math.PI * 2;

      styleArr[i * 2] = 0.06 + rand() * 0.06;
      styleArr[i * 2 + 1] = rand() < 0.42 ? 1.0 : 0.0;
    }

    const aSpec = instancedBufferAttribute<"vec4">(
      new THREE.InstancedBufferAttribute(specArr, 4),
      "vec4",
    );
    const aStyle = instancedBufferAttribute<"vec2">(
      new THREE.InstancedBufferAttribute(styleArr, 2),
      "vec2",
    );

    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const ang = aSpec.w.add(uTime.mul(aSpec.z));
    const sparkPos = vec3(
      cos(ang).mul(aSpec.x),
      aSpec.y.add(sin(ang.mul(2.0)).mul(0.06)),
      sin(ang).mul(aSpec.x),
    );
    const twinkle = pow(
      sin(uTime.mul(float(2.2).add(abs(aSpec.z).mul(3.5))).add(aSpec.w.mul(5.0)))
        .mul(0.5)
        .add(0.5),
      float(2.6),
    );

    mat.positionNode = sparkPos;
    mat.scaleNode = vec2(aStyle.x.mul(float(0.65).add(twinkle.mul(0.55))));
    mat.colorNode = mix(color("#ffe4ad"), color("#9be8ff"), aStyle.y).mul(1.1);
    mat.opacityNode = starGlintMask().mul(twinkle).mul(uIntensity.mul(0.72));

    return createInstancedSprite(mat, CROWN_SPARKLE_COUNT);
  }, [uTime, uIntensity]);

  useEffect(() => {
    return () => {
      starGeo.dispose();
      coreMat.dispose();
      flareMat.dispose();
      ring1Mat.dispose();
      ring2Mat.dispose();
      sparkleSprite.material.dispose();
    };
  }, [starGeo, coreMat, flareMat, ring1Mat, ring2Mat, sparkleSprite]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    uTime.value = t;
    uIntensity.value = sceneClock.starIntensity;
    uBass.value = sceneClock.audioBass;

    if (groupRef.current) {
      const scatterScale = 1 - sceneClock.scatterValue * 0.45;
      const hover = Math.sin(t * 1.1) * 0.04;
      groupRef.current.position.set(STAR_POSITION[0], STAR_POSITION[1] + hover, STAR_POSITION[2]);
      groupRef.current.scale.setScalar(
        Math.max(
          0.001,
          sceneClock.starIntensity * scatterScale * (1 + sceneClock.audioBass * 0.04),
        ),
      );
    }

    if (coreRef.current) {
      coreRef.current.rotation.y = t * 0.48;
      coreRef.current.rotation.z = Math.sin(t * 0.6) * 0.05;
    }
    if (flareRef.current) {
      flareRef.current.lookAt(state.camera.position);
    }
    if (ring1Ref.current) {
      ring1Ref.current.rotation.z = t * 0.34;
      ring1Ref.current.rotation.x = 0.52 + Math.sin(t * 0.4) * 0.12;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.y = -t * 0.44;
      ring2Ref.current.rotation.x = -0.58;
    }
  });

  return (
    <group ref={groupRef} position={STAR_POSITION}>
      <mesh ref={coreRef} geometry={starGeo} material={coreMat} />

      <mesh ref={flareRef} material={flareMat}>
        <planeGeometry args={[2.55, 2.55]} />
      </mesh>

      <mesh ref={ring1Ref} material={ring1Mat}>
        <torusGeometry args={[0.54, 0.0065, 10, 72]} />
      </mesh>
      <mesh ref={ring2Ref} material={ring2Mat}>
        <torusGeometry args={[0.78, 0.0058, 10, 72]} />
      </mesh>

      <primitive object={sparkleSprite} />
    </group>
  );
}
