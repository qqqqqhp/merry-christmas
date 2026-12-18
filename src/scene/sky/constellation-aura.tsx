import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  attribute,
  clamp,
  float,
  instancedBufferAttribute,
  mix,
  sin,
  smoothstep,
  uniform,
  vec2,
} from "three/tsl";
import * as THREE from "three/webgpu";

import { THEME } from "@/config/themes.ts";
import { mulberry32 } from "@/lib/math.ts";
import { sceneClock } from "@/store/use-scene-store.ts";
import { softDiscMask } from "@/tsl/noise.ts";
import { createInstancedSprite } from "@/tsl/sprite.ts";

interface StarNode {
  x: number;
  y: number;
  z: number;
  gx: number;
  gy: number;
  gz: number;
  phase: number;
}

export function ConstellationAura() {
  const groupRef = useRef<THREE.Group>(null);

  const uTime = useMemo(() => uniform(0), []);
  const uBuild = useMemo(() => uniform(0), []);
  const uScatter = useMemo(() => uniform(0), []);
  const uPrimary = useMemo(() => uniform(new THREE.Color(THEME.primary)), []);
  const uAccent = useMemo(() => uniform(new THREE.Color(THEME.accent)), []);
  const uTip = useMemo(() => uniform(new THREE.Color(THEME.tip)), []);

  const { lineGeo, nodeSprite } = useMemo(() => {
    const rand = mulberry32(471225);
    const nodeCount = 104;
    const nodes: StarNode[] = [];

    for (let i = 0; i < nodeCount; i++) {
      const theta = rand() * Math.PI * 2;
      const r = 6.8 + Math.pow(rand(), 0.78) * 7.5;
      const y = -2.6 + rand() * 11.5;

      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r - 1.8;

      const expR = r * 1.42;
      const gx = Math.cos(theta + 0.35) * expR;
      const gy = y + (rand() - 0.5) * 3.4;
      const gz = Math.sin(theta + 0.35) * expR;

      nodes.push({ x, y, z, gx, gy, gz, phase: rand() * Math.PI * 2 });
    }

    const connectRadius = 3.8;
    const cell = connectRadius;
    const grid = new Map<string, number[]>();
    const cellKey = (cx: number, cy: number, cz: number) => `${cx},${cy},${cz}`;

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const cx = Math.floor(n.x / cell);
      const cy = Math.floor(n.y / cell);
      const cz = Math.floor(n.z / cell);
      const key = cellKey(cx, cy, cz);
      const bucket = grid.get(key);
      if (bucket) {
        bucket.push(i);
      } else {
        grid.set(key, [i]);
      }
    }

    const linePositions: number[] = [];
    const lineGalaxy: number[] = [];
    const lineWeights: number[] = [];

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const cx = Math.floor(a.x / cell);
      const cy = Math.floor(a.y / cell);
      const cz = Math.floor(a.z / cell);
      let linksForNode = 0;

      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let oz = -1; oz <= 1; oz++) {
            const bucket = grid.get(cellKey(cx + ox, cy + oy, cz + oz));
            if (!bucket) continue;
            for (const j of bucket) {
              if (j <= i || linksForNode >= 3) continue;
              const b = nodes[j];
              const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
              if (d < connectRadius) {
                const weight = 1 - d / connectRadius;
                linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
                lineGalaxy.push(a.gx, a.gy, a.gz, b.gx, b.gy, b.gz);
                lineWeights.push(weight, weight);
                linksForNode++;
              }
            }
          }
        }
      }
    }

    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
    lGeo.setAttribute("aGalaxyPos", new THREE.Float32BufferAttribute(lineGalaxy, 3));
    lGeo.setAttribute("aWeight", new THREE.Float32BufferAttribute(lineWeights, 1));

    const nPos = new Float32Array(nodeCount * 3);
    const nGal = new Float32Array(nodeCount * 3);
    const nPhase = new Float32Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) {
      nPos[i * 3] = nodes[i].x;
      nPos[i * 3 + 1] = nodes[i].y;
      nPos[i * 3 + 2] = nodes[i].z;
      nGal[i * 3] = nodes[i].gx;
      nGal[i * 3 + 1] = nodes[i].gy;
      nGal[i * 3 + 2] = nodes[i].gz;
      nPhase[i] = nodes[i].phase;
    }

    const iPos = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(nPos, 3),
      "vec3",
    );
    const iGal = instancedBufferAttribute<"vec3">(
      new THREE.InstancedBufferAttribute(nGal, 3),
      "vec3",
    );
    const iPhase = instancedBufferAttribute<"float">(
      new THREE.InstancedBufferAttribute(nPhase, 1),
      "float",
    );

    const nMat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const nPulse = sin(uTime.mul(1.7).add(iPhase)).mul(0.28).add(0.72);
    const nReveal = smoothstep(0.18, 0.9, uBuild);
    const mask = softDiscMask();
    const nAlpha = mask
      .mul(nPulse)
      .mul(nReveal)
      .mul(float(0.32).add(uScatter.mul(0.4)));
    const nCol = mix(uTip, uAccent, float(0.25).add(uScatter.mul(0.2)));

    nMat.positionNode = mix(iPos, iGal, uScatter);
    nMat.scaleNode = vec2(
      float(0.11)
        .add(uScatter.mul(0.05))
        .mul(float(0.85).add(nPulse.mul(0.35))),
    );
    nMat.colorNode = nCol;
    nMat.opacityNode = nAlpha;

    return {
      lineGeo: lGeo,
      nodeSprite: createInstancedSprite(nMat, nodeCount),
    };
  }, [uTime, uBuild, uScatter, uTip, uAccent]);

  const lineMat = useMemo(() => {
    const mat = new THREE.LineBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const posAttr = attribute("position", "vec3");
    const galAttr = attribute("aGalaxyPos", "vec3");
    const weightAttr = attribute("aWeight", "float");

    const reveal = smoothstep(0.25, 0.95, uBuild);
    const pulse = sin(uTime.mul(0.95).add(posAttr.y.mul(0.4)))
      .mul(0.22)
      .add(0.78);
    const lAlpha = clamp(
      weightAttr
        .mul(reveal)
        .mul(pulse)
        .mul(float(0.08).add(uScatter.mul(0.16))),
      0.0,
      0.45,
    );
    const lCol = mix(uPrimary, uAccent, uScatter.mul(0.5));

    mat.positionNode = mix(posAttr, galAttr, uScatter);
    mat.colorNode = lCol;
    mat.opacityNode = lAlpha;
    return mat;
  }, [uTime, uBuild, uScatter, uPrimary, uAccent]);

  useEffect(() => {
    return () => {
      lineGeo.dispose();
      lineMat.dispose();
      nodeSprite.material.dispose();
    };
  }, [lineGeo, lineMat, nodeSprite]);

  useFrame((state) => {
    uTime.value = state.clock.elapsedTime;
    uBuild.value = sceneClock.buildProgress;
    uScatter.value = sceneClock.scatterValue;
    if (groupRef.current) {
      groupRef.current.visible = sceneClock.buildProgress > 0.01;
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      <lineSegments geometry={lineGeo} material={lineMat} />
      <primitive object={nodeSprite} />
    </group>
  );
}
