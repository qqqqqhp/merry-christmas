export type ShowAct = "idle" | "heart" | "morph" | "main";

export interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  core: string;
  primary: string;
  tip: string;
  garland: string;
  star: string;
  accent: string;
  floorGlow: string;
  heartCore: string;
  heartRim: string;
  heartGlow: string;
  fireworkColors: [string, string, string, string];
}

export interface TreeConfig {
  garlands: number;
  particleDensity: number; // 0.4 - 1.4 multiplier
  bloomIntensity: number; // 0.3 - 2.0
  snowDensity: number; // 0 - 1.6
  fireworkFrequency: number; // 0 - 2.0
  title: string;
  subtitle: string;
  recipient: string;
  leftText: string;
  rightText: string;
}
