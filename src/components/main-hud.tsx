import gsap from "gsap";
import { useEffect, useRef } from "react";

import { useSceneStore } from "@/store/use-scene-store.ts";

function RadialBurstIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path
        d="M8 1.75V4.25M8 11.75V14.25M1.75 8H4.25M11.75 8H14.25M3.58 3.58L5.35 5.35M10.65 10.65L12.42 12.42M12.42 3.58L10.65 5.35M5.35 10.65L3.58 12.42"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" />
    </svg>
  );
}

function MusicNoteIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path
        d="M6.5 11.75V3.4L13 2.25V10.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="4.75" cy="11.75" r="1.75" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="11.25" cy="10.5" r="1.75" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function VolumeMutedIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 text-[#59667a]"
    >
      <path
        d="M7.5 3.75L4.5 6.25H2.5V9.75H4.5L7.5 12.25V3.75Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M10.5 6.25L13.75 9.5M13.75 6.25L10.5 9.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const ICON_BTN_BASE =
  "flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#edf3fa]/[0.12] bg-[#070c16]/72 text-[#9fb1ca] shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#ffd586]/40 hover:bg-[#131d30]/90 hover:text-[#f4f8ff] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#edf3fa]/40";

export function MainHUD() {
  const bootReady = useSceneStore((s) => s.bootReady);
  const act = useSceneStore((s) => s.act);
  const scattered = useSceneStore((s) => s.scattered);
  const muted = useSceneStore((s) => s.muted);
  const toggleMuted = useSceneStore((s) => s.toggleMuted);
  const triggerFireworkSalvo = useSceneStore((s) => s.triggerFireworkSalvo);
  const title = useSceneStore((s) => s.config.title);
  const subtitle = useSceneStore((s) => s.config.subtitle);

  const badgeRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const fireworkBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (act !== "main" || !badgeRef.current) return;
    const tween = gsap.fromTo(
      badgeRef.current,
      { y: -8, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.55, ease: "power2.out" },
    );
    return () => {
      tween.kill();
    };
  }, [act]);

  // Animate persistent toolbar ONCE on initial boot; never flicker the mute icon on act switches
  useEffect(() => {
    if (!bootReady || !toolbarRef.current) return;
    const tween = gsap.fromTo(
      toolbarRef.current,
      { y: -8, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.45, ease: "power2.out" },
    );
    return () => {
      tween.kill();
    };
  }, [bootReady]);

  useEffect(() => {
    if (act !== "main" || !fireworkBtnRef.current) return;
    const tween = gsap.fromTo(
      fireworkBtnRef.current,
      { scale: 0.85, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.4, ease: "power2.out" },
    );
    return () => {
      tween.kill();
    };
  }, [act]);

  useEffect(() => {
    if (act !== "main") return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const st = useSceneStore.getState();
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        st.triggerFireworkSalvo();
      } else if (e.code === "Space") {
        e.preventDefault();
        st.toggleScatter();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        st.toggleMuted();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [act]);

  if (!bootReady) return null;

  return (
    <>
      {act === "main" && (
        <div
          ref={badgeRef}
          onClick={(e) => e.stopPropagation()}
          className="fixed top-6 left-6 z-30 flex items-center gap-2.5 rounded-full border border-[#edf3fa]/[0.12] bg-[#070c16]/72 py-1.5 pr-4 pl-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.45)] backdrop-blur-md"
        >
          <img
            src="/logo.svg"
            alt="W.WF. 徽标"
            width={28}
            height={28}
            className="h-7 w-7 rounded-full ring-1 ring-[#ffd586]/30"
          />
          <span className="font-mono-code text-xs tracking-[0.14em] text-[#f4f8ff]/95">W.WF.</span>
        </div>
      )}

      <div
        ref={toolbarRef}
        onClick={(e) => e.stopPropagation()}
        className="fixed top-6 right-6 z-30 flex items-center gap-2"
      >
        {act === "main" && (
          <button
            ref={fireworkBtnRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerFireworkSalvo();
            }}
            title="发射礼炮烟花 (F)"
            aria-label="发射礼炮烟花"
            className={ICON_BTN_BASE}
          >
            <RadialBurstIcon />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleMuted();
          }}
          title={muted ? "开启声音 (M)" : "静音 (M)"}
          aria-label={muted ? "开启声音" : "静音"}
          className={ICON_BTN_BASE}
        >
          {muted ? <VolumeMutedIcon /> : <MusicNoteIcon />}
        </button>
      </div>

      {act === "main" && (title || subtitle) && (
        <div
          className={`pointer-events-none fixed inset-x-0 bottom-7 z-20 flex flex-col items-center justify-center px-6 text-center transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:bottom-8 ${
            scattered ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          {title && (
            <h2 className="font-calligraphy mb-1.5 text-3xl leading-tight font-normal tracking-[0.14em] text-[#edf3fa] sm:text-4xl">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="font-ui text-xs tracking-[0.06em] text-[#8d9cb2]">{subtitle}</p>
          )}
        </div>
      )}
    </>
  );
}
