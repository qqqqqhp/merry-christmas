import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { type RefObject, useEffect, useMemo, useRef } from "react";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as THREE from "three/webgpu";

import {
  evaluateHeartBeatEnvelope,
  HEART_TO_MORPH_TIME,
  MORPH_DURATION_SECONDS,
} from "@/audio/beat-sync.ts";
import { soundEngine } from "@/audio/sound-engine.ts";
import { THEME } from "@/config/themes.ts";
import { HEART_CENTER_Y } from "@/lib/heart-curve.ts";
import { sceneClock, useSceneStore } from "@/store/use-scene-store.ts";
import type { ShowAct } from "@/types/scene.ts";

const HERO_TARGET_Y = 1.05;
const HEART_TARGET_Y = HEART_CENTER_Y;
const IDLE_CAM_Z = 42.0;
const IDLE_CAM_Y = 2.8;

export function CameraDirector({ fogRef }: { fogRef: RefObject<THREE.FogExp2 | null> }) {
  const act = useSceneStore((s) => s.act);
  const setAct = useSceneStore((s) => s.setAct);
  const scattered = useSceneStore((s) => s.scattered);

  const { camera, gl, scene, size } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);
  const lookAtRef = useRef(new THREE.Vector3(0, HEART_TARGET_Y, 0));
  const prevActRef = useRef<ShowAct>("idle");
  const heartSongTimeRef = useRef(0);
  const heartStartCamRef = useRef(new THREE.Vector3(0, IDLE_CAM_Y, IDLE_CAM_Z));
  const heartTransitionedRef = useRef(false);
  const bgColor = useMemo(() => new THREE.Color(THEME.bgTop), []);

  const timer = useMemo(() => new THREE.Timer(), []);

  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 12;
    controls.maxDistance = 46;
    controls.minPolarAngle = 0.34;
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.target.set(0, HERO_TARGET_Y, 0);
    controls.enabled = useSceneStore.getState().act === "main";
    controlsRef.current = controls;

    return () => {
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.enabled = act === "main";
    }
  }, [act]);

  useEffect(() => {
    timer.connect(document);
    return () => {
      timer.dispose();
    };
  }, [timer]);

  useEffect(() => {
    scene.background = bgColor;
    if (fogRef.current) {
      fogRef.current.color.copy(bgColor);
    }
  }, [scene, fogRef, bgColor]);

  // Act 1 ("heart"): initializes beat-locked clock cleanly with zero camera snap
  useEffect(() => {
    if (act !== "heart") return;
    prevActRef.current = "heart";
    heartSongTimeRef.current = 0;
    heartTransitionedRef.current = false;
    heartStartCamRef.current.copy(camera.position);
    lookAtRef.current.set(0, HEART_TARGET_Y, 0);
  }, [act, camera]);

  // Act 2 ("morph"): 1 full bar (3.76s) staggered helical weave -> Bar 4 downbeat into Conifer
  useEffect(() => {
    if (act !== "morph") return;
    prevActRef.current = "morph";
    const aspect = size.width / Math.max(1, size.height);
    const heroZ = aspect < 0.85 ? 41.0 : aspect < 1.25 ? 37.5 : 34.5;
    let starSoundPlayed = false;

    sceneClock.heartMix = 1;
    sceneClock.vortexBurst = 0;

    const tl = gsap.timeline({
      onComplete: () => {
        sceneClock.heartMix = 0;
        sceneClock.treeMix = 1;
        sceneClock.vortexBurst = 0;
        sceneClock.buildProgress = 1;
        sceneClock.starIntensity = 1;
        sceneClock.floorGlow = 1;
        controlsRef.current?.target.set(0, HERO_TARGET_Y, 0);
        controlsRef.current?.update();
        setAct("main");
      },
    });

    tl.to(
      sceneClock,
      {
        treeMix: 1,
        buildProgress: 1,
        duration: MORPH_DURATION_SECONDS - 0.11,
        ease: "sine.inOut",
        overwrite: "auto",
      },
      0,
    );

    tl.to(
      lookAtRef.current,
      {
        y: HERO_TARGET_Y,
        duration: MORPH_DURATION_SECONDS - 0.06,
        ease: "power2.inOut",
      },
      0,
    );

    tl.to(
      camera.position,
      {
        x: 0,
        y: 2.85,
        z: heroZ,
        duration: MORPH_DURATION_SECONDS - 0.06,
        ease: "power2.inOut",
        overwrite: "auto",
        onUpdate: () => {
          camera.lookAt(lookAtRef.current);
        },
      },
      0,
    );

    tl.call(
      () => {
        if (!starSoundPlayed) {
          starSoundPlayed = true;
          soundEngine.playStarIgnite();
        }
      },
      undefined,
      2.65,
    );

    tl.to(
      sceneClock,
      {
        starIntensity: 1,
        floorGlow: 1,
        duration: 1.0,
        ease: "power2.out",
      },
      2.65,
    );

    return () => {
      tl.kill();
    };
  }, [act, camera, size.width, size.height, setAct]);

  // Smooth skip-to-main glide into wide panoramic framing if skipped from idle/heart
  useEffect(() => {
    if (act !== "main") return;
    const fromMorph = prevActRef.current === "morph";
    prevActRef.current = "main";
    if (fromMorph) return;

    const aspect = size.width / Math.max(1, size.height);
    const heroZ = aspect < 0.85 ? 41.0 : aspect < 1.25 ? 37.5 : 34.5;
    controlsRef.current?.target.set(0, HERO_TARGET_Y, 0);

    const tl = gsap.timeline({
      onComplete: () => {
        controlsRef.current?.update();
      },
    });

    tl.to(
      lookAtRef.current,
      {
        y: HERO_TARGET_Y,
        duration: 0.75,
        ease: "power2.out",
      },
      0,
    );

    tl.to(
      camera.position,
      {
        x: 0,
        y: 2.85,
        z: heroZ,
        duration: 0.75,
        ease: "power2.out",
        overwrite: "auto",
        onUpdate: () => {
          camera.lookAt(lookAtRef.current);
        },
      },
      0,
    );

    return () => {
      tl.kill();
    };
  }, [act, camera, size.width, size.height]);

  // GSAP scatter / gather tween via Spacebar
  useEffect(() => {
    if (act !== "main") return;
    const tween = gsap.to(sceneClock, {
      scatterValue: scattered ? 1 : 0,
      duration: scattered ? 1.65 : 1.45,
      ease: scattered ? "power3.out" : "expo.inOut",
      overwrite: "auto",
    });
    return () => {
      tween.kill();
    };
  }, [act, scattered]);

  const tmpCamTarget = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    timer.update();
    const dt = Math.min(delta, 0.05);
    const t = timer.getElapsed() || state.clock.elapsedTime;
    sceneClock.elapsed = t;

    const energy = soundEngine.getAudioEnergy();
    sceneClock.audioBass = THREE.MathUtils.lerp(
      sceneClock.audioBass,
      energy.bass,
      Math.min(1, dt * 8),
    );
    sceneClock.audioTreble = THREE.MathUtils.lerp(
      sceneClock.audioTreble,
      energy.treble,
      Math.min(1, dt * 10),
    );

    const camAzimuth = Math.atan2(camera.position.x, camera.position.z);
    const totalDeg = ((camAzimuth * 180) / Math.PI) % 360;
    sceneClock.azimuthDeg = (totalDeg + 360) % 360;

    if (act === "idle") {
      prevActRef.current = "idle";
      tmpCamTarget.set(Math.sin(t * 0.1) * 1.4, IDLE_CAM_Y + Math.sin(t * 0.12) * 0.25, IDLE_CAM_Z);
      camera.position.lerp(tmpCamTarget, Math.min(1, dt * 1.8));
      lookAtRef.current.set(0, HEART_TARGET_Y, 0);
      camera.lookAt(lookAtRef.current);
    } else if (act === "heart") {
      sceneClock.actElapsed += dt;

      // Zero-lag lock to real BGM audio clock; hold briefly during initial playback startup
      const bgm = soundEngine.getBgmClock();
      if (bgm.playing && bgm.currentTime > 0.01) {
        heartSongTimeRef.current = Math.max(0, bgm.currentTime - bgm.outputLatency + 0.012);
      } else if (soundEngine.isMuted() || sceneClock.actElapsed > 0.45) {
        heartSongTimeRef.current += dt;
      }

      const st = heartSongTimeRef.current;
      sceneClock.heartSongTime = st;

      // Complete 3D Heart formation before Kick 1 (0.83s) hits
      const mixT = Math.min(1, st / 0.78);
      sceneClock.heartMix = 1 - Math.pow(1 - mixT, 3);

      const { kickPulse, snareSparkle, kickWavePos } = evaluateHeartBeatEnvelope(st);
      sceneClock.heartBeat = Math.min(1, kickPulse + sceneClock.audioBass * 0.14 * mixT);
      sceneClock.heartSnare = Math.min(1, snareSparkle + sceneClock.audioTreble * 0.1 * mixT);
      sceneClock.heartWavePos = kickWavePos;

      const baseGlow = 0.38 + Math.min(1, st / 1.2) * 0.44;
      sceneClock.floorGlow = Math.min(1.12, baseGlow + sceneClock.heartBeat * 0.34);

      // Smooth early dolly into beat-reactive orbital close-up with tactile kick punch
      const dollyRaw = Math.min(1, st / 1.85);
      const dollyEase =
        dollyRaw < 0.5
          ? 4 * dollyRaw * dollyRaw * dollyRaw
          : 1 - Math.pow(-2 * dollyRaw + 2, 3) / 2;

      const driftX = Math.sin(Math.max(0, st - 1.2) * 0.52) * 1.45;
      const driftY = 1.75 + Math.sin(st * 0.72) * 0.14;
      const targetZ = 21.4 - sceneClock.heartBeat * 0.85;

      camera.position.set(
        THREE.MathUtils.lerp(heartStartCamRef.current.x, driftX, dollyEase),
        THREE.MathUtils.lerp(heartStartCamRef.current.y, driftY, dollyEase),
        THREE.MathUtils.lerp(heartStartCamRef.current.z, targetZ, dollyEase),
      );
      camera.lookAt(lookAtRef.current);

      if (!heartTransitionedRef.current && st >= HEART_TO_MORPH_TIME) {
        heartTransitionedRef.current = true;
        sceneClock.heartMix = 1;
        sceneClock.treeMix = 0;
        sceneClock.heartBeat = 0;
        sceneClock.heartSnare = 0;
        sceneClock.heartWavePos = 0;
        setAct("morph");
      }
    } else if (act === "morph") {
      sceneClock.actElapsed += dt;
      sceneClock.heartSongTime += dt;
    } else if (act === "main") {
      sceneClock.actElapsed += dt;
      sceneClock.heartMix = 0;
      sceneClock.treeMix = 1;
      sceneClock.buildProgress = 1;
      sceneClock.starIntensity = THREE.MathUtils.lerp(
        sceneClock.starIntensity,
        1,
        Math.min(1, dt * 5),
      );
      sceneClock.floorGlow = THREE.MathUtils.lerp(sceneClock.floorGlow, 1, Math.min(1, dt * 4));
      controlsRef.current?.update();
    }
  });

  return null;
}
