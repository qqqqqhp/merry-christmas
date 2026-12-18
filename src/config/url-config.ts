import type { TreeConfig } from "@/types/scene.ts";

export const DEFAULT_CONFIG: TreeConfig = {
  garlands: 3,
  particleDensity: 1.0,
  bloomIntensity: 0.85,
  snowDensity: 1.0,
  fireworkFrequency: 1.15,
  title: "",
  subtitle: "",
  recipient: "",
  leftText: "",
  rightText: "",
};

export function parseConfigFromUrl(): Partial<TreeConfig> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const partial: Partial<TreeConfig> = {};

  const to = params.get("to")?.trim();
  if (to) {
    partial.recipient = to.slice(0, 20);
    if (!params.get("subtitle")) {
      partial.subtitle = `愿 ${partial.recipient} 岁岁常欢愉 · 天天开心`;
    }
  }

  const title = params.get("title")?.trim();
  if (title) partial.title = title.slice(0, 36);

  const subtitle = params.get("subtitle")?.trim();
  if (subtitle) partial.subtitle = subtitle.slice(0, 36);

  const left = params.get("left")?.trim();
  if (left) partial.leftText = left.slice(0, 16);

  const right = params.get("right")?.trim();
  if (right) partial.rightText = right.slice(0, 16);

  const garlandsRaw = params.get("garlands");
  if (garlandsRaw !== null && garlandsRaw.trim() !== "") {
    const garlands = Number(garlandsRaw);
    if (Number.isFinite(garlands) && garlands >= 0 && garlands <= 5) {
      partial.garlands = Math.round(garlands);
    }
  }

  return partial;
}
