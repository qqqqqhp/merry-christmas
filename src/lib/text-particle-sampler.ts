export interface CalligraphyParticleCloud {
  count: number;
  positions: Float32Array;
  writeOrder: Float32Array;
  roles: Float32Array;
  gradT: Float32Array;
}

export function sampleCalligraphyTo3D(
  rawText: string,
  maxPoints: number,
  worldWidth = 8.4,
  archHeight = 0.44,
): CalligraphyParticleCloud {
  const empty: CalligraphyParticleCloud = {
    count: 0,
    positions: new Float32Array(0),
    writeOrder: new Float32Array(0),
    roles: new Float32Array(0),
    gradT: new Float32Array(0),
  };

  const text = rawText.trim();
  if (!text || typeof document === "undefined") {
    return empty;
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return empty;

  const cw = 1360;
  const ch = 280;
  canvas.width = cw;
  canvas.height = ch;

  const chars: string[] = [];
  const segmenter =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? new Intl.Segmenter("zh-CN", { granularity: "grapheme" })
      : null;
  if (segmenter) {
    for (const { segment } of segmenter.segment(text)) chars.push(segment);
  } else {
    for (let i = 0; i < text.length; i++) chars.push(text[i]);
  }

  const isCJK = (chItem: string) => /[\u4e00-\u9fff]/.test(chItem);
  const charUnits = chars.reduce((acc, c) => acc + (isCJK(c) ? 1.0 : c === " " ? 0.36 : 0.62), 0);
  const baseFontSize = Math.max(
    64,
    Math.min(138, Math.floor((cw * 0.84) / Math.max(3.4, charUnits * 1.14))),
  );

  const fontForChar = (c: string): string => {
    if (isCJK(c)) {
      return `400 ${baseFontSize}px "Noto Serif SC", "STKaiti", "KaiTi", serif`;
    }
    const latinSize = Math.round(baseFontSize * 1.04);
    return `italic 600 ${latinSize}px Georgia, serif`;
  };

  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const widths = chars.map((c) => {
    ctx.font = fontForChar(c);
    return c === " " ? baseFontSize * 0.28 : ctx.measureText(c).width;
  });

  const gaps = chars.map((c, idx) => {
    if (idx === chars.length - 1) return 0;
    const next = chars[idx + 1];
    if (c === " " || next === " ") return 0;
    if (!isCJK(c) && !isCJK(next)) return baseFontSize * 0.03;
    return baseFontSize * 0.14;
  });

  const totalPxW = widths.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
  let cursorX = (cw - totalPxW) * 0.5;

  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c !== " ") {
      ctx.font = fontForChar(c);
      const yOffset = isCJK(c) ? ch * 0.52 : ch * 0.535;
      ctx.fillText(c, cursorX + widths[i] * 0.5, yOffset);
    }
    cursorX += widths[i] + gaps[i];
  }

  const img = ctx.getImageData(0, 0, cw, ch).data;
  const edgePts: number[] = [];
  const corePts: number[] = [];

  let minX = cw;
  let maxX = 0;
  let minY = ch;
  let maxY = 0;

  const alphaAt = (x: number, y: number): number => {
    if (x < 0 || x >= cw || y < 0 || y >= ch) return 0;
    return img[(y * cw + x) * 4 + 3];
  };

  const step = 2;
  for (let y = 2; y < ch - 2; y += step) {
    for (let x = 2; x < cw - 2; x += step) {
      const a = alphaAt(x, y);
      if (a < 100) continue;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const isEdge =
        alphaAt(x - 2, y) < 82 ||
        alphaAt(x + 2, y) < 82 ||
        alphaAt(x, y - 2) < 82 ||
        alphaAt(x, y + 2) < 82;

      if (isEdge) {
        edgePts.push(x, y);
      } else {
        corePts.push(x, y);
      }
    }
  }

  const edgeTotal = edgePts.length / 2;
  const coreTotal = corePts.length / 2;
  if (edgeTotal + coreTotal === 0) return empty;

  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const spanX = Math.max(120, maxX - minX);
  const scale = worldWidth / spanX;

  const edgeBudget = Math.min(edgeTotal, Math.floor(maxPoints * 0.58));
  const coreBudget = Math.min(coreTotal, maxPoints - edgeBudget);
  const count = edgeBudget + coreBudget;

  const positions = new Float32Array(count * 3);
  const writeOrder = new Float32Array(count);
  const roles = new Float32Array(count);
  const gradT = new Float32Array(count);

  let outIdx = 0;

  const emitPoint = (px: number, py: number, isEdge: boolean) => {
    const normX = (px - minX) / spanX;
    const centeredU = normX * 2 - 1;

    const wx = (px - centerX) * scale + (Math.random() - 0.5) * (isEdge ? 0.011 : 0.02);
    const archY = (1 - centeredU * centeredU) * archHeight;
    const wy = -(py - centerY) * scale + archY + (Math.random() - 0.5) * (isEdge ? 0.011 : 0.02);
    const curveZ = -centeredU * centeredU * 0.42;
    const wz = curveZ + (Math.random() - 0.5) * (isEdge ? 0.08 : 0.16);

    positions[outIdx * 3] = wx;
    positions[outIdx * 3 + 1] = wy;
    positions[outIdx * 3 + 2] = wz;

    const normY = (py - minY) / Math.max(20, maxY - minY);
    writeOrder[outIdx] = Math.max(0, Math.min(1, normX * 0.92 + normY * 0.08));

    if (isEdge && Math.random() < 0.14) {
      roles[outIdx] = 1.0;
    } else if (isEdge) {
      roles[outIdx] = 0.5;
    } else {
      roles[outIdx] = 0.0;
    }

    gradT[outIdx] = normX;
    outIdx++;
  };

  if (edgeBudget > 0) {
    const stride = edgeTotal / edgeBudget;
    for (let i = 0; i < edgeBudget; i++) {
      const pick = Math.min(
        edgeTotal - 1,
        Math.floor(i * stride + Math.random() * Math.min(1, stride)),
      );
      emitPoint(edgePts[pick * 2], edgePts[pick * 2 + 1], true);
    }
  }

  if (coreBudget > 0) {
    const stride = coreTotal / coreBudget;
    for (let i = 0; i < coreBudget; i++) {
      const pick = Math.min(
        coreTotal - 1,
        Math.floor(i * stride + Math.random() * Math.min(1, stride)),
      );
      emitPoint(corePts[pick * 2], corePts[pick * 2 + 1], false);
    }
  }

  return { count, positions, writeOrder, roles, gradT };
}
