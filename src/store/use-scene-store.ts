import { create } from "zustand";

import { soundEngine } from "@/audio/sound-engine.ts";
import { DEFAULT_CONFIG, parseConfigFromUrl } from "@/config/url-config.ts";
import type { ShowAct, TreeConfig } from "@/types/scene.ts";

/**
 * Mutable frame-synchronized animation state shared across R3F `useFrame` loops.
 * Avoids React re-renders during 60fps shader uniform updates.
 */
export const sceneClock = {
  actElapsed: 0,
  elapsed: 0,
  heartMix: 0, // 0..1 stardust veil <-> sculpted 3D heart
  treeMix: 0, // 0..1 -> sculpted living conifer
  vortexBurst: 0, // 0..1 curl-bloom mid-transition swell
  heartBeat: 0, // 0..1 luminous drum-locked heartbeat pulse
  heartSnare: 0, // 0..1 snare diamond sparkle pulse
  heartSongTime: 0, // audio-locked seconds during heart -> morph wave release
  heartWavePos: 0, // 0..1 center-to-rim cardiac shockwave progress
  buildProgress: 0, // tracks treeMix for garlands/constellations/orbits
  starIntensity: 0, // 0..1 apex celestial star flare
  floorGlow: 0.38, // 0.38 (idle black-ice mirror) -> 1 (full illumination)
  scatterValue: 0, // 0 (tree) <-> 1 (3D curl-noise galaxy)
  audioBass: 0,
  audioTreble: 0,
  isWebGPU: false,
  activeParticles: 0,
  azimuthDeg: 0,
  activeShells: 0,
  reducedMotion:
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
};

interface SceneState {
  act: ShowAct;
  showRunId: number;
  scattered: boolean;
  muted: boolean;
  audioUnlocked: boolean;
  config: TreeConfig;
  fireworkSalvoNonce: number;

  bootProgress: number;
  bootStage: string;
  bootDetail: string;
  bootReady: boolean;

  setBootState: (progress: number, stage: string, detail?: string) => void;
  markBootReady: () => void;
  startShow: () => void;
  setAct: (act: ShowAct) => void;
  skipIntro: () => void;
  toggleScatter: () => void;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  triggerFireworkSalvo: () => void;
}

const initialConfig: TreeConfig = {
  ...DEFAULT_CONFIG,
  ...parseConfigFromUrl(),
};

export const useSceneStore = create<SceneState>((set, get) => ({
  act: "idle",
  showRunId: 0,
  scattered: false,
  muted: false,
  audioUnlocked: false,
  config: initialConfig,
  fireworkSalvoNonce: 0,

  bootProgress: 6,
  bootStage: "正在加载 3D 渲染引擎...",
  bootDetail: "Three.js WebGPU · Scene Core",
  bootReady: false,

  setBootState: (progress, stage, detail) => {
    const clamped = Math.max(0, Math.min(100, progress));
    set((s) => ({
      bootProgress: s.bootReady ? 100 : Math.max(s.bootProgress, clamped),
      bootStage: s.bootReady ? s.bootStage : stage,
      bootDetail: detail ?? s.bootDetail,
    }));
  },

  markBootReady: () => {
    set((s) =>
      s.bootReady
        ? s
        : {
            bootProgress: 100,
            bootStage: "星夜已就绪",
            bootReady: true,
          },
    );
  },

  startShow: () => {
    if (get().act !== "idle") return;
    soundEngine.unlockAndStart();
    sceneClock.actElapsed = 0;
    sceneClock.heartMix = 0;
    sceneClock.treeMix = 0;
    sceneClock.vortexBurst = 0;
    sceneClock.heartBeat = 0;
    sceneClock.heartSnare = 0;
    sceneClock.heartSongTime = 0;
    sceneClock.heartWavePos = 0;
    sceneClock.buildProgress = 0;
    sceneClock.starIntensity = 0;
    sceneClock.floorGlow = 0.38;
    sceneClock.scatterValue = 0;
    set((s) => ({
      act: "heart",
      audioUnlocked: true,
      scattered: false,
      showRunId: s.showRunId + 1,
    }));
  },

  setAct: (act) => {
    sceneClock.actElapsed = 0;
    set({ act });
  },

  skipIntro: () => {
    const state = get();
    if (!state.audioUnlocked) {
      soundEngine.unlockAndStart();
    }
    sceneClock.actElapsed = 0;
    sceneClock.heartMix = 0;
    sceneClock.treeMix = 1;
    sceneClock.vortexBurst = 0;
    sceneClock.heartBeat = 0;
    sceneClock.heartSnare = 0;
    sceneClock.heartSongTime = 0;
    sceneClock.heartWavePos = 0;
    sceneClock.buildProgress = 1;
    sceneClock.starIntensity = 1;
    sceneClock.floorGlow = 1;
    sceneClock.scatterValue = 0;
    soundEngine.playStarIgnite();
    set({
      act: "main",
      audioUnlocked: true,
      scattered: false,
    });
  },

  toggleScatter: () => {
    const { act, scattered } = get();
    if (act !== "main") return;
    const next = !scattered;
    soundEngine.playScatter(next);
    set({ scattered: next });
  },

  setMuted: (muted) => {
    soundEngine.setMuted(muted);
    set({ muted });
  },

  toggleMuted: () => {
    const next = !get().muted;
    soundEngine.setMuted(next);
    if (!next && !get().audioUnlocked) {
      soundEngine.unlockAndStart();
      set({ muted: false, audioUnlocked: true });
      return;
    }
    set({ muted: next });
  },

  triggerFireworkSalvo: () => {
    if (get().act !== "main") return;
    set((s) => ({ fireworkSalvoNonce: s.fireworkSalvoNonce + 1 }));
  },
}));
