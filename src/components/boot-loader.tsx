import { useEffect, useState } from "react";

import { useSceneStore } from "@/store/use-scene-store.ts";

/**
 * Game-style observatory preloader displaying live JS, WebGPU, shader, and audio warmup stages.
 * Uses pure CSS transitions so it renders instantaneously from the initial tiny entry bundle.
 */
export function BootLoader() {
  const bootProgress = useSceneStore((s) => s.bootProgress);
  const bootStage = useSceneStore((s) => s.bootStage);
  const bootDetail = useSceneStore((s) => s.bootDetail);
  const bootReady = useSceneStore((s) => s.bootReady);

  const [fading, setFading] = useState(false);
  const [unmounted, setUnmounted] = useState(false);

  useEffect(() => {
    if (!bootReady) return;
    const holdTimer = setTimeout(() => {
      setFading(true);
    }, 220);
    const removeTimer = setTimeout(() => {
      setUnmounted(true);
    }, 760);

    return () => {
      clearTimeout(holdTimer);
      clearTimeout(removeTimer);
    };
  }, [bootReady]);

  if (unmounted) return null;

  return (
    <div
      aria-live="polite"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#02050b] px-6 text-center transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        fading ? "pointer-events-none scale-[1.015] opacity-0" : "opacity-100"
      }`}
    >
      <div className="pointer-events-none absolute inset-0 bg-radial from-[#0c2638]/40 via-[#040a16]/60 to-[#02050b]" />

      <div className="relative flex flex-col items-center">
        <div className="relative mb-6 flex h-20 w-20 items-center justify-center">
          <svg
            viewBox="0 0 80 80"
            className="absolute inset-0 h-full w-full animate-[spin_5.5s_linear_infinite]"
            aria-hidden="true"
          >
            <circle
              cx="40"
              cy="40"
              r="37"
              fill="none"
              stroke="rgba(191,239,255,0.12)"
              strokeWidth="1"
            />
            <circle
              cx="40"
              cy="40"
              r="37"
              fill="none"
              stroke="url(#bootArcGrad)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="62 172"
            />
            <defs>
              <linearGradient id="bootArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6be2ff" />
                <stop offset="100%" stopColor="#ffd586" />
              </linearGradient>
            </defs>
          </svg>

          <img
            src="/logo.svg"
            alt="W.WF. 徽标"
            width={52}
            height={52}
            fetchPriority="high"
            className="h-[52px] w-[52px] rounded-full ring-1 ring-[#ffd586]/25"
          />
        </div>

        <span className="font-mono-code text-[10px] tracking-[0.34em] text-[#ffd586]/80 uppercase">
          INITIALIZING · W.WF.
        </span>

        <p className="font-ui mt-3 min-h-[20px] text-xs tracking-[0.12em] text-[#dce8f8]">
          {bootStage}
        </p>

        <div className="mt-4 h-[2px] w-56 overflow-hidden rounded-full bg-[#edf3fa]/10 sm:w-64">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#28b8dc] via-[#8fe6ff] to-[#ffd586] shadow-[0_0_12px_rgba(107,226,255,0.65)] transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(4, Math.min(100, bootProgress))}%` }}
          />
        </div>

        <div className="font-mono-code mt-2.5 flex w-56 items-center justify-between text-[10px] tracking-[0.06em] text-[#7f93b0] sm:w-64">
          <span className="truncate pr-3">{bootDetail}</span>
          <span className="shrink-0 text-[#bfefff] tabular-nums">{Math.round(bootProgress)}%</span>
        </div>
      </div>
    </div>
  );
}
