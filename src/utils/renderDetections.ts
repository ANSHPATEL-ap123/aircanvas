import type { GlowIntensity, SmoothDetection } from '../types/vision';
import { hexToRgba } from './objectTracker';

interface GlowProfile {
  outerBlur: number;
  bracketBlur: number;
  bracketWidth: number;
  pillBlur: number;
  fillAlpha: number;
  inspectedFillAlpha: number;
}

const GLOW_PROFILES: Record<GlowIntensity, GlowProfile> = {
  low: {
    outerBlur: 8,
    bracketBlur: 12,
    bracketWidth: 2.8,
    pillBlur: 6,
    fillAlpha: 0.05,
    inspectedFillAlpha: 0.14,
  },
  high: {
    outerBlur: 18,
    bracketBlur: 24,
    bracketWidth: 3.5,
    pillBlur: 12,
    fillAlpha: 0.08,
    inspectedFillAlpha: 0.18,
  },
  max: {
    outerBlur: 28,
    bracketBlur: 36,
    bracketWidth: 4,
    pillBlur: 20,
    fillAlpha: 0.11,
    inspectedFillAlpha: 0.22,
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function formatTrackId(id: number): string {
  return `#${String(id).padStart(2, '0')}`;
}

/**
 * Renders high-visibility, multi-object layered neon bounding boxes:
 * 1. Translucent class-tinted fill (brightens when hovered in HYBRID mode)
 * 2. Crisp glowing dashed outer/inner perimeter
 * 3. Thick sharp L-shaped corner brackets with brighter glow pass
 * 4. Radial center reticle / crosshair dot
 * 5. Dark frosted label pill with colored left accent bar + `#02 BOTTLE 89%`
 *
 * CRITICAL: Always resets `shadowBlur = 0` after rendering so 60fps hand strokes stay fast.
 */
export function renderDetections(
  ctx: CanvasRenderingContext2D,
  detections: SmoothDetection[],
  nowMs: number,
  viewportWidth = window.innerWidth,
  glowIntensity: GlowIntensity = 'high'
): void {
  if (detections.length === 0) return;

  const profile = GLOW_PROFILES[glowIntensity];
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.0085);

  ctx.save();
  try {
    for (const det of detections) {
      if (det.alpha <= 0.02) continue;

      const { x, y, w, h, inspected } = det;
      const classColor = det.color;
      const cornerLen = Math.max(14, Math.min(34, Math.min(w, h) * 0.25));
      const pct = Math.round(det.score * 100);
      const idText = formatTrackId(det.trackId);
      const labelText = det.label.toUpperCase();
      const scoreText = `${pct}%`;

      ctx.save();
      ctx.globalAlpha = det.alpha;

      // 1. Translucent class-tinted fill
      const fillAlpha = inspected
        ? profile.inspectedFillAlpha + pulse * 0.04
        : profile.fillAlpha;
      ctx.fillStyle = hexToRgba(classColor, fillAlpha);
      ctx.fillRect(x, y, w, h);

      // 2. Crisp glowing outer box with thin dashed inner perimeter
      ctx.shadowColor = classColor;
      ctx.shadowBlur = inspected ? profile.outerBlur + 6 : profile.outerBlur;
      ctx.strokeStyle = hexToRgba(classColor, inspected ? 0.72 : 0.35);
      ctx.lineWidth = inspected ? 1.5 : 1.1;
      if (!inspected) {
        ctx.setLineDash([6, 5]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);

      // 3. Thick sharp L-shaped corner brackets with brighter neon glow pass
      ctx.strokeStyle = classColor;
      ctx.lineWidth = inspected ? profile.bracketWidth + 0.8 : profile.bracketWidth;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      ctx.shadowColor = classColor;
      ctx.shadowBlur = inspected ? profile.bracketBlur + 10 : profile.bracketBlur;

      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + cornerLen);
      ctx.lineTo(x, y);
      ctx.lineTo(x + cornerLen, y);
      // Top-right
      ctx.moveTo(x + w - cornerLen, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + cornerLen);
      // Bottom-right
      ctx.moveTo(x + w, y + h - cornerLen);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - cornerLen, y + h);
      // Bottom-left
      ctx.moveTo(x + cornerLen, y + h);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x, y + h - cornerLen);
      ctx.stroke();

      // Ultra-crisp inner white specular highlight on corner tips for daylight/busy webcam contrast
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1;
      const tipLen = Math.min(8, cornerLen * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y + tipLen);
      ctx.lineTo(x, y);
      ctx.lineTo(x + tipLen, y);
      ctx.moveTo(x + w - tipLen, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + tipLen);
      ctx.moveTo(x + w, y + h - tipLen);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - tipLen, y + h);
      ctx.moveTo(x + tipLen, y + h);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x, y + h - tipLen);
      ctx.stroke();

      // 4. Subtle radial center reticle / crosshair dot
      const cx = x + w / 2;
      const cy = y + h / 2;
      const reticleR = inspected ? 11 + pulse * 3 : 6.5;

      ctx.strokeStyle = hexToRgba(classColor, inspected ? 0.85 : 0.45);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, reticleR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - reticleR - 5, cy);
      ctx.lineTo(cx - reticleR + 2, cy);
      ctx.moveTo(cx + reticleR - 2, cy);
      ctx.lineTo(cx + reticleR + 5, cy);
      ctx.moveTo(cx, cy - reticleR - 5);
      ctx.lineTo(cx, cy - reticleR + 2);
      ctx.moveTo(cx, cy + reticleR - 2);
      ctx.lineTo(cx, cy + reticleR + 5);
      ctx.stroke();

      ctx.fillStyle = classColor;
      ctx.shadowColor = classColor;
      ctx.shadowBlur = inspected ? 12 : 6;
      ctx.beginPath();
      ctx.arc(cx, cy, inspected ? 2.6 : 1.8, 0, Math.PI * 2);
      ctx.fill();

      // 5. High-contrast dark frosted Label Pill (`#02 BOTTLE 89%`)
      ctx.font = '600 10px "JetBrains Mono", monospace';
      const idW = ctx.measureText(idText).width;
      ctx.font = '700 10.5px Inter, sans-serif';
      const nameW = ctx.measureText(labelText).width;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      const scoreW = ctx.measureText(scoreText).width;

      const accentBarW = 3.5;
      const pillH = 24;
      const padL = 9;
      const padR = 9;
      const gap = 6;
      const pillW = accentBarW + padL + idW + gap + nameW + gap + scoreW + padR;
      const pillX = Math.max(8, Math.min(x, viewportWidth - pillW - 8));
      const pillY = y >= pillH + 10 ? y - pillH - 7 : y + 8;

      ctx.shadowColor = classColor;
      ctx.shadowBlur = inspected ? profile.pillBlur + 6 : profile.pillBlur;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
      ctx.fillStyle = 'rgba(9, 9, 11, 0.88)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(classColor, inspected ? 0.9 : 0.55);
      ctx.lineWidth = inspected ? 1.4 : 1.1;
      ctx.stroke();

      // Colored left accent bar clipped cleanly inside pill
      ctx.shadowBlur = 0;
      ctx.save();
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
      ctx.clip();
      ctx.fillStyle = classColor;
      ctx.fillRect(pillX, pillY, accentBarW, pillH);
      ctx.restore();

      const textY = pillY + pillH / 2 + 0.5;
      let cursorX = pillX + accentBarW + padL;

      // Track ID
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = classColor;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(idText, cursorX, textY);
      cursorX += idW + gap;

      // Object Name (uppercase)
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10.5px Inter, sans-serif';
      ctx.fillText(labelText, cursorX, textY);
      cursorX += nameW + gap;

      // Confidence %
      ctx.fillStyle = hexToRgba('#E4E4E7', 0.95);
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(scoreText, cursorX, textY);

      // Floating "PINNED" badge when hovered by index finger in HYBRID mode
      if (inspected) {
        const pinText = 'PINNED';
        ctx.font = '700 9px "JetBrains Mono", monospace';
        const pinW = ctx.measureText(pinText).width + 14;
        const pinH = 20;
        const pinX = pillX + pillW + 6;
        const pinY = pillY + (pillH - pinH) / 2;

        if (pinX + pinW < viewportWidth - 6) {
          ctx.shadowColor = classColor;
          ctx.shadowBlur = profile.pillBlur + 4;
          drawRoundedRect(ctx, pinX, pinY, pinW, pinH, 5);
          ctx.fillStyle = classColor;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#09090B';
          ctx.textAlign = 'center';
          ctx.fillText(pinText, pinX + pinW / 2, pinY + pinH / 2 + 0.5);
        }
      }

      ctx.restore();
    }
  } finally {
    // Hard reset shadow state so 60fps hand-tracking strokes never pay shadow cost
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.restore();
  }
}
