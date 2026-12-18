export interface BeatEvent {
  time: number;
  kind: "kick" | "snare";
  strength: number;
}

/**
 * Exact measured "咚 · 哒 · 咚咚 · 哒" drum onset timestamps from `music_pro.m4a`
 * (127.8 BPM, 3.752s per bar, 0.2345s per 16th note) across Bars 1-2.
 */
export const HEART_BEAT_EVENTS: readonly BeatEvent[] = [
  { time: 0.83, kind: "kick", strength: 0.95 },
  { time: 1.77, kind: "snare", strength: 0.9 },
  { time: 2.94, kind: "kick", strength: 0.82 },
  { time: 3.17, kind: "kick", strength: 1.0 },
  { time: 3.64, kind: "snare", strength: 0.92 },
  { time: 4.58, kind: "kick", strength: 0.96 },
  { time: 5.52, kind: "snare", strength: 0.86 },
  { time: 6.7, kind: "kick", strength: 0.85 },
  { time: 6.93, kind: "kick", strength: 1.0 },
  { time: 7.38, kind: "snare", strength: 0.96 },
];

/**
 * Timestamps (including the Bar 3 downbeat release at 8.33s) that launch
 * expanding 3D heart-shaped echo waves.
 */
export const HEART_KICK_WAVE_TIMES: readonly number[] = [0.83, 2.94, 3.17, 4.58, 6.7, 6.93, 8.33];

export const HEART_TO_MORPH_TIME = 8.33; // Bar 3 downbeat
export const MORPH_DURATION_SECONDS = 3.75; // 1 full bar -> Bar 4 downbeat (12.08s)

/**
 * Evaluates razor-sharp drum-locked cardiac kick pump, travelling center-to-rim wave position,
 * and crisp snare diamond sparkle in [0, 1].
 */
export function evaluateHeartBeatEnvelope(songTime: number): {
  kickPulse: number;
  snareSparkle: number;
  kickWavePos: number;
} {
  let kickPulse = 0;
  let snareSparkle = 0;
  let kickWavePos = 0;
  let latestWaveDt = Infinity;

  for (const ev of HEART_BEAT_EVENTS) {
    const dt = songTime - ev.time;
    if (ev.kind === "kick") {
      if (dt >= 0 && dt < 0.44 && dt < latestWaveDt) {
        latestWaveDt = dt;
        kickWavePos = dt / 0.44;
      }
      if (dt < -0.015 || dt >= 0.48) continue;
      const attack = dt < 0.008 ? (dt + 0.015) / 0.023 : 1.0;
      const decay = Math.exp(-Math.max(0, dt - 0.008) * 10.5);
      const pulse = Math.min(1, attack * decay) * ev.strength;
      if (pulse > kickPulse) kickPulse = pulse;
    } else {
      if (dt < -0.012 || dt >= 0.32) continue;
      const attack = dt < 0.004 ? (dt + 0.012) / 0.016 : 1.0;
      const crack = attack * Math.exp(-Math.max(0, dt - 0.004) * 12.5) * ev.strength;
      if (crack > snareSparkle) snareSparkle = crack;
    }
  }

  return {
    kickPulse: Math.max(0, Math.min(1, kickPulse)),
    snareSparkle: Math.max(0, Math.min(1, snareSparkle)),
    kickWavePos: Math.max(0, Math.min(1, kickWavePos)),
  };
}
