import gsap from "gsap";
import { useEffect, useRef, useState } from "react";

import { useSceneStore } from "@/store/use-scene-store.ts";

export function IntroOverlay() {
  const bootReady = useSceneStore((s) => s.bootReady);
  const act = useSceneStore((s) => s.act);
  const startShow = useSceneStore((s) => s.startShow);
  const skipIntro = useSceneStore((s) => s.skipIntro);
  const subtitle = useSceneStore((s) => s.config.subtitle);

  const [exiting, setExiting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Staggered editorial entrance on idle landing once WebGPU/shader boot is complete
  useEffect(() => {
    if (!bootReady || act !== "idle" || !containerRef.current) return;
    setExiting(false);
    const ctx = gsap.context(() => {
      gsap.fromTo(
        "[data-intro-item]",
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, stagger: 0.08, duration: 0.8, ease: "power3.out" },
      );
    }, containerRef);

    return () => ctx.revert();
  }, [act, bootReady]);

  const handleEnter = () => {
    if (exiting || act !== "idle") return;
    setExiting(true);
    startShow();
    if (containerRef.current) {
      gsap.to(containerRef.current, {
        y: -18,
        opacity: 0,
        filter: "blur(8px)",
        duration: 0.58,
        ease: "power3.out",
        onComplete: () => setExiting(false),
      });
    }
  };

  const showTransitionControls = act === "heart" || act === "morph";

  if (!bootReady) return null;

  return (
    <>
      {(act === "idle" || exiting) && (
        <div
          ref={containerRef}
          className={`fixed inset-0 z-20 flex flex-col items-center justify-center bg-transparent px-6 text-center ${
            exiting ? "pointer-events-none" : ""
          }`}
        >
          <div data-intro-item="" className="relative mb-6 flex items-center justify-center">
            <div className="pointer-events-none absolute -inset-3 rounded-full bg-radial from-[#ffd586]/12 via-[#54d8ff]/8 to-transparent blur-md" />
            <div className="rounded-full border border-[#ffd586]/25 p-1 shadow-[0_0_24px_rgba(84,216,255,0.16)]">
              <img
                src="/logo.svg"
                alt="W.WF. 专属徽标"
                width={72}
                height={72}
                fetchPriority="high"
                className="h-[72px] w-[72px] rounded-full"
              />
            </div>
          </div>

          <span
            data-intro-item=""
            className="font-mono-code mb-2 text-[10px] tracking-[0.34em] text-[#ffd586]/75 uppercase"
          >
            FOR W.WF.
          </span>

          <h1
            data-intro-item=""
            className="font-script text-4xl leading-snug font-normal tracking-[0.03em] text-[#f7faff] drop-shadow-[0_2px_20px_rgba(255,213,134,0.26)] sm:text-5xl"
          >
            Merry Christmas W.WF.
          </h1>

          <p
            data-intro-item=""
            className="mt-3 max-w-xs text-xs leading-relaxed tracking-[0.08em] text-[#9fb1ca]/90"
          >
            {subtitle}
          </p>

          <button
            data-intro-item=""
            type="button"
            onClick={handleEnter}
            className="font-ui mt-8 h-10 cursor-pointer rounded-full border border-[#edf3fa]/22 bg-[#070c16]/75 px-7 text-xs tracking-[0.18em] text-[#f4f8ff] shadow-[0_6px_26px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#ffd586]/48 hover:bg-[#10192a]/90 hover:text-white hover:shadow-[0_0_26px_rgba(255,213,134,0.18)] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#edf3fa]/45"
          >
            点亮星愿
          </button>
        </div>
      )}

      {showTransitionControls && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            skipIntro();
          }}
          className="font-ui fixed right-6 bottom-6 z-30 h-8 cursor-pointer rounded-full border border-[#edf3fa]/[0.12] bg-[#070c16]/70 px-3.5 text-[11px] tracking-[0.1em] text-[#9fb1ca] backdrop-blur-md transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#edf3fa]/30 hover:text-[#edf3fa] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#edf3fa]/40"
        >
          跳过
        </button>
      )}
    </>
  );
}
