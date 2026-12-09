import { useEffect, useRef, useState } from 'react';
import { DB_FLOOR } from '../dsp/agcEngine';

export interface VuMeterCanvasProps {
  smoothedDb: number;
  peakHoldDb: number;
  thresholdDb: number;
  baselineDb: number;
  isClipping: boolean;
  isSimulation: boolean;
  historyDb?: readonly number[];
  compact?: boolean;
  /** Fill the parent height (flex child) instead of using a width based height. */
  fill?: boolean;
}

const DB_MIN = DB_FLOOR;
const DB_MAX = 0;
const LED_COUNT = 30;
const LED_SCALE_TICKS = [-60, -48, -36, -24, -12, 0] as const;

const MIN_DIAL_ANGLE = (-54 * Math.PI) / 180;
const MAX_DIAL_ANGLE = (54 * Math.PI) / 180;

const SPRING_STIFFNESS = 140;
const SPRING_DAMPING = 17.5;

const DIAL_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [-60, 0.0],
  [-48, 0.145],
  [-36, 0.305],
  [-24, 0.48],
  [-12, 0.66],
  [-6, 0.835],
  [0, 1.0],
];

const DIAL_LABELS: ReadonlyArray<number> = [-60, -48, -36, -24, -12, -6, 0];

const DIAL_MINOR_TICKS: ReadonlyArray<{ db: number; major: boolean; accentRed: boolean }> = (() => {
  const ticks: Array<{ db: number; major: boolean; accentRed: boolean }> = [];
  for (let db = -60; db < -12; db += 2) {
    ticks.push({
      db,
      major: db % 12 === 0,
      accentRed: false,
    });
  }
  for (let db = -12; db <= 0; db += 1) {
    ticks.push({
      db,
      major: db === -12 || db === -6 || db === 0 || db === -9,
      accentRed: db >= -9,
    });
  }
  return ticks;
})();

function clampDb(db: number): number {
  if (!Number.isFinite(db)) {
    return DB_MIN;
  }
  return Math.max(DB_MIN, Math.min(DB_MAX, db));
}

function dbToLinearRatio(db: number): number {
  const clamped = clampDb(db);
  return (clamped - DB_MIN) / (DB_MAX - DB_MIN);
}

function dbToDialNorm(db: number): number {
  const clamped = clampDb(db);
  for (let i = 0; i < DIAL_ANCHORS.length - 1; i += 1) {
    const [d0, n0] = DIAL_ANCHORS[i];
    const [d1, n1] = DIAL_ANCHORS[i + 1];
    if (clamped <= d1) {
      return n0 + ((clamped - d0) / (d1 - d0)) * (n1 - n0);
    }
  }
  return 1;
}

function dbToDialAngle(db: number): number {
  const norm = dbToDialNorm(db);
  return MIN_DIAL_ANGLE + norm * (MAX_DIAL_ANGLE - MIN_DIAL_ANGLE);
}

interface CanvasLayout {
  dialH: number;
  gapAfterDial: number;
  ledH: number;
  ledScaleH: number;
  gapBeforeSpark: number;
  sparkH: number;
  total: number;
}

/** In fill mode the whole canvas height is given and the dial takes what the other parts leave. */
function computeLayout(
  width: number,
  compact: boolean,
  fillHeight: number | null,
): CanvasLayout {
  if (fillHeight !== null) {
    const gapAfterDial = 6;
    const ledH = 16;
    const ledScaleH = 14;
    const gapBeforeSpark = 4;
    const sparkH = Math.max(24, Math.round(fillHeight * 0.11));
    const bottomPad = 2;
    const dialH = Math.max(
      90,
      fillHeight - (gapAfterDial + ledH + ledScaleH + gapBeforeSpark + sparkH + bottomPad),
    );
    return {
      dialH,
      gapAfterDial,
      ledH,
      ledScaleH,
      gapBeforeSpark,
      sparkH,
      total: dialH + gapAfterDial + ledH + ledScaleH + gapBeforeSpark + sparkH + bottomPad,
    };
  }
  const dialH = compact
    ? Math.round(Math.max(162, Math.min(242, width * 0.44)))
    : Math.round(Math.max(198, Math.min(316, width * 0.52)));
  const gapAfterDial = compact ? 10 : 12;
  const ledH = compact ? 24 : 30;
  const ledScaleH = 18;
  const gapBeforeSpark = compact ? 8 : 10;
  const sparkH = compact ? 44 : 56;
  const bottomPad = 6;
  return {
    dialH,
    gapAfterDial,
    ledH,
    ledScaleH,
    gapBeforeSpark,
    sparkH,
    total: dialH + gapAfterDial + ledH + ledScaleH + gapBeforeSpark + sparkH + bottomPad,
  };
}

function getLedBandColors(segMidDb: number): { active: string; dim: string; glow: string } {
  if (segMidDb >= -12) {
    return {
      active: '#EF4444',
      dim: 'rgba(239, 68, 68, 0.16)',
      glow: 'rgba(239, 68, 68, 0.62)',
    };
  }
  if (segMidDb >= -24) {
    return {
      active: '#EAB308',
      dim: 'rgba(212, 175, 55, 0.16)',
      glow: 'rgba(234, 179, 8, 0.56)',
    };
  }
  return {
    active: '#10B981',
    dim: 'rgba(16, 185, 129, 0.15)',
    glow: 'rgba(16, 185, 129, 0.52)',
  };
}

function drawTrackedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  trackingPx: number,
): void {
  const chars = Array.from(text);
  let totalWidth = 0;
  const charWidths: number[] = [];
  for (let i = 0; i < chars.length; i += 1) {
    const w = ctx.measureText(chars[i]).width;
    charWidths.push(w);
    totalWidth += w;
    if (i < chars.length - 1) {
      totalWidth += trackingPx;
    }
  }
  let cursorX = centerX - totalWidth / 2;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], cursorX, y);
    cursorX += charWidths[i] + trackingPx;
  }
}

function drawScrew(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  slotAngleRad: number,
): void {
  ctx.save();

  // Recessed shadow
  ctx.fillStyle = 'rgba(4, 8, 15, 0.72)';
  ctx.beginPath();
  ctx.arc(cx, cy + 0.6, radius + 1, 0, Math.PI * 2);
  ctx.fill();

  // Brushed screw dome
  const domeGrad = ctx.createRadialGradient(
    cx - radius * 0.35,
    cy - radius * 0.35,
    radius * 0.1,
    cx,
    cy,
    radius,
  );
  domeGrad.addColorStop(0, '#E2E8F0');
  domeGrad.addColorStop(0.55, '#94A3B8');
  domeGrad.addColorStop(1, '#475569');

  ctx.fillStyle = domeGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Slot line
  const slotHalf = radius * 0.65;
  const dx = Math.cos(slotAngleRad) * slotHalf;
  const dy = Math.sin(slotAngleRad) * slotHalf;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
  ctx.lineWidth = Math.max(1, radius * 0.25);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - dx, cy - dy);
  ctx.lineTo(cx + dx, cy + dy);
  ctx.stroke();

  ctx.restore();
}

export function VuMeterCanvas({
  smoothedDb,
  peakHoldDb,
  thresholdDb,
  baselineDb,
  isClipping,
  isSimulation,
  historyDb,
  compact = false,
  fill = false,
}: VuMeterCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>(() => ({
    width: 600,
    height: computeLayout(600, compact, null).total,
  }));

  const latestPropsRef = useRef<{
    smoothedDb: number;
    peakHoldDb: number;
    thresholdDb: number;
    baselineDb: number;
    isClipping: boolean;
    isSimulation: boolean;
    historyDb?: readonly number[];
    compact: boolean;
    fill: boolean;
  }>({
    smoothedDb,
    peakHoldDb,
    thresholdDb,
    baselineDb,
    isClipping,
    isSimulation,
    historyDb,
    compact,
    fill,
  });

  latestPropsRef.current = {
    smoothedDb,
    peakHoldDb,
    thresholdDb,
    baselineDb,
    isClipping,
    isSimulation,
    historyDb,
    compact,
    fill,
  };

  const sizeRef = useRef(size);
  sizeRef.current = size;

  const physicsRef = useRef<{
    angleRad: number;
    velocityRad: number;
    lastTimeMs: number;
  }>({
    angleRad: dbToDialAngle(smoothedDb),
    velocityRad: 0,
    lastTimeMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return undefined;
    }

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextWidth = Math.max(260, Math.floor(rect.width - 16));
      const nextHeight = fill
        ? Math.max(120, Math.floor(rect.height - 16))
        : computeLayout(nextWidth, compact, null).total;
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    };

    updateSize();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => {
        window.removeEventListener('resize', updateSize);
      };
    }

    const observer = new ResizeObserver(() => {
      updateSize();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [compact, fill]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return undefined;
    }

    let rafId = 0;

    const renderFrame = (nowMs: number) => {
      const props = latestPropsRef.current;
      const { width, height } = sizeRef.current;
      const phys = physicsRef.current;

      const dpr =
        typeof window !== 'undefined'
          ? Math.max(1, Math.min(3, window.devicePixelRatio || 1))
          : 1;
      const targetPixelW = Math.floor(width * dpr);
      const targetPixelH = Math.floor(height * dpr);
      if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
        canvas.width = targetPixelW;
        canvas.height = targetPixelH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 2nd-order spring-damper physics for analog needle inertia
      const rawDtSec = Math.min(0.05, Math.max(0.001, (nowMs - phys.lastTimeMs) / 1000));
      phys.lastTimeMs = nowMs;
      const targetAngle = dbToDialAngle(props.smoothedDb);

      let remaining = rawDtSec;
      while (remaining > 0) {
        const subDt = Math.min(remaining, 0.008);
        const accel =
          SPRING_STIFFNESS * (targetAngle - phys.angleRad) -
          SPRING_DAMPING * phys.velocityRad;
        phys.velocityRad += accel * subDt;
        phys.angleRad += phys.velocityRad * subDt;
        remaining -= subDt;
      }

      const hardMinAngle = MIN_DIAL_ANGLE - 0.05;
      const hardMaxAngle = MAX_DIAL_ANGLE + 0.05;
      if (phys.angleRad < hardMinAngle) {
        phys.angleRad = hardMinAngle;
        if (phys.velocityRad < 0) {
          phys.velocityRad = 0;
        }
      } else if (phys.angleRad > hardMaxAngle) {
        phys.angleRad = hardMaxAngle;
        if (phys.velocityRad > 0) {
          phys.velocityRad = 0;
        }
      }

      ctx.clearRect(0, 0, width, height);

      const { dialH, gapAfterDial, ledH, ledScaleH, gapBeforeSpark, sparkH } =
        computeLayout(width, props.compact, props.fill ? height : null);

      // =========================================================================
      // PART 1: Analog VU Instrument (Brushed Metal Bezel + Warm Illuminated Dial)
      // =========================================================================
      const bezelGrad = ctx.createLinearGradient(0, 0, 0, dialH);
      bezelGrad.addColorStop(0, '#2D3A49');
      bezelGrad.addColorStop(0.18, '#273341');
      bezelGrad.addColorStop(0.82, '#16202C');
      bezelGrad.addColorStop(1, '#131B26');

      ctx.fillStyle = bezelGrad;
      ctx.beginPath();
      ctx.roundRect(0, 0, width, dialH, 14);
      ctx.fill();

      // Satin bezel rim highlight
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(0.5, 0.5, width - 1, dialH - 1, 13.5);
      ctx.stroke();

      const bezelPad = Math.max(15, Math.round(dialH * 0.078));
      const screwInset = Math.max(8.5, bezelPad * 0.54);
      const screwR = Math.max(3.6, Math.min(5.2, width * 0.0085));
      drawScrew(ctx, screwInset, screwInset, screwR, -0.55);
      drawScrew(ctx, width - screwInset, screwInset, screwR, 0.4);
      drawScrew(ctx, screwInset, dialH - screwInset, screwR, 0.9);
      drawScrew(ctx, width - screwInset, dialH - screwInset, screwR, -0.25);

      // Dark rounded inner housing
      const innerX = bezelPad;
      const innerY = bezelPad;
      const innerW = width - bezelPad * 2;
      const innerH = dialH - bezelPad * 2;

      const innerFrameGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
      innerFrameGrad.addColorStop(0, '#090E15');
      innerFrameGrad.addColorStop(1, '#121A26');
      ctx.fillStyle = innerFrameGrad;
      ctx.beginPath();
      ctx.roundRect(innerX, innerY, innerW, innerH, 10);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Warm Amber-Gold Illuminated Dial Face
      const frameThick = Math.max(6, Math.round(dialH * 0.032));
      const dialX = innerX + frameThick;
      const dialY = innerY + frameThick;
      const dialW = innerW - frameThick * 2;
      const dialHInner = innerH - frameThick * 2;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(dialX, dialY, dialW, dialHInner, 7);
      ctx.clip();

      const lampGlow = ctx.createRadialGradient(
        dialX + dialW * 0.5,
        dialY + dialHInner * 0.62,
        dialHInner * 0.06,
        dialX + dialW * 0.5,
        dialY + dialHInner * 0.55,
        Math.max(dialW, dialHInner) * 0.72,
      );
      lampGlow.addColorStop(0, '#E1BF77');
      lampGlow.addColorStop(0.35, '#D3B065');
      lampGlow.addColorStop(0.75, '#B38D44');
      lampGlow.addColorStop(1, '#9A7837');
      ctx.fillStyle = lampGlow;
      ctx.fillRect(dialX, dialY, dialW, dialHInner);

      // Recessed inner shadow around dial edges
      const topShadow = ctx.createLinearGradient(0, dialY, 0, dialY + 18);
      topShadow.addColorStop(0, 'rgba(26, 18, 5, 0.34)');
      topShadow.addColorStop(1, 'rgba(26, 18, 5, 0)');
      ctx.fillStyle = topShadow;
      ctx.fillRect(dialX, dialY, dialW, 18);

      // Scale geometry
      const pivotX = dialX + dialW * 0.5;
      const pivotY = dialY + dialHInner * 0.875;
      const arcR = Math.min(dialHInner * 0.725, dialW * 0.495);
      const majorLen = Math.max(8.5, arcR * 0.078);
      const minorLen = Math.max(5, arcR * 0.046);

      // Arc track (black up to -9 dB, dark red -9..0 dB)
      const redBoundaryAngle = dbToDialAngle(-9);
      ctx.lineWidth = Math.max(1.2, arcR * 0.0085);
      ctx.strokeStyle = 'rgba(30, 27, 22, 0.85)';
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, arcR, -Math.PI / 2 + MIN_DIAL_ANGLE, -Math.PI / 2 + redBoundaryAngle);
      ctx.stroke();

      ctx.strokeStyle = '#B91C1C';
      ctx.lineWidth = Math.max(1.5, arcR * 0.011);
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, arcR, -Math.PI / 2 + redBoundaryAngle, -Math.PI / 2 + MAX_DIAL_ANGLE);
      ctx.stroke();

      // Scale ticks
      for (const tick of DIAL_MINOR_TICKS) {
        const theta = dbToDialAngle(tick.db);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const tickLen = tick.major ? majorLen : minorLen;

        const x0 = pivotX + arcR * sinT;
        const y0 = pivotY - arcR * cosT;
        const x1 = pivotX + (arcR + tickLen) * sinT;
        const y1 = pivotY - (arcR + tickLen) * cosT;

        ctx.strokeStyle = tick.accentRed ? '#B91C1C' : '#1E1B16';
        ctx.lineWidth = tick.major
          ? Math.max(1.7, arcR * 0.0125)
          : Math.max(1.0, arcR * 0.0068);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      // Scale numbers (-60, -48, -36, -24, -12, -6, 0)
      const labelR = arcR - Math.max(15, arcR * 0.145);
      const labelFontSize = Math.max(9.5, Math.round(arcR * 0.088));
      ctx.font = `700 ${labelFontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const dbTick of DIAL_LABELS) {
        const theta = dbToDialAngle(dbTick);
        const lx = pivotX + labelR * Math.sin(theta);
        const ly = pivotY - labelR * Math.cos(theta);
        ctx.fillStyle = dbTick >= -6 ? '#B91C1C' : '#1E1B16';
        ctx.fillText(String(dbTick), lx, ly);
      }

      // Typography: VU & VOCAL UNSTABILITY
      const vuFontSize = Math.max(16, Math.round(arcR * 0.21));
      ctx.font = `700 ${vuFontSize}px Georgia, "Times New Roman", Times, serif`;
      ctx.fillStyle = '#1E1B16';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VU', pivotX, pivotY - arcR * 0.455);

      const subFontSize = Math.max(7.2, Math.round(arcR * 0.062));
      ctx.font = `600 ${subFontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillStyle = 'rgba(30, 27, 22, 0.85)';
      drawTrackedCenteredText(
        ctx,
        'VOCAL UNSTABILITY',
        pivotX,
        pivotY - arcR * 0.305,
        Math.max(1.6, subFontSize * 0.32),
      );

      // Threshold Marker Triangle on dial arc
      const thrTheta = dbToDialAngle(props.thresholdDb);
      const thrSin = Math.sin(thrTheta);
      const thrCos = Math.cos(thrTheta);
      const tipR = arcR + majorLen * 0.3;
      const baseR = arcR + majorLen + Math.max(6, arcR * 0.055);
      const halfTriW = Math.max(3.6, arcR * 0.032);

      const tipX = pivotX + thrSin * tipR;
      const tipY = pivotY - thrCos * tipR;
      const baseCenterX = pivotX + thrSin * baseR;
      const baseCenterY = pivotY - thrCos * baseR;
      const perpX = thrCos * halfTriW;
      const perpY = thrSin * halfTriW;

      ctx.save();
      ctx.fillStyle = '#00E6FF';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(baseCenterX - perpX, baseCenterY - perpY);
      ctx.lineTo(baseCenterX + perpX, baseCenterY + perpY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Analog Needle + Projected Soft Shadow
      const needleTheta = phys.angleRad;
      const nSin = Math.sin(needleTheta);
      const nCos = Math.cos(needleTheta);
      const nPerpX = nCos;
      const nPerpY = nSin;

      const pivotR = Math.max(7.5, Math.round(arcR * 0.08));
      const needleTipR = arcR + majorLen * 0.68;
      const needleBaseR = pivotR * 0.35;
      const baseHalfW = Math.max(1.8, arcR * 0.0135);
      const tipHalfW = 0.45;

      const nTipX = pivotX + needleTipR * nSin;
      const nTipY = pivotY - needleTipR * nCos;
      const nBaseX = pivotX + needleBaseR * nSin;
      const nBaseY = pivotY - needleBaseR * nCos;

      // Shadow cast onto warm dial
      ctx.save();
      ctx.translate(2.8, 3.6);
      ctx.shadowColor = 'rgba(20, 14, 4, 0.35)';
      ctx.shadowBlur = 4;
      ctx.fillStyle = 'rgba(25, 18, 6, 0.28)';
      ctx.beginPath();
      ctx.moveTo(nBaseX - nPerpX * baseHalfW, nBaseY - nPerpY * baseHalfW);
      ctx.lineTo(nTipX - nPerpX * tipHalfW, nTipY - nPerpY * tipHalfW);
      ctx.lineTo(nTipX + nPerpX * tipHalfW, nTipY + nPerpY * tipHalfW);
      ctx.lineTo(nBaseX + nPerpX * baseHalfW, nBaseY + nPerpY * baseHalfW);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Needle body
      ctx.fillStyle = '#191714';
      ctx.beginPath();
      ctx.moveTo(nBaseX - nPerpX * baseHalfW, nBaseY - nPerpY * baseHalfW);
      ctx.lineTo(nTipX - nPerpX * tipHalfW, nTipY - nPerpY * tipHalfW);
      ctx.lineTo(nTipX + nPerpX * tipHalfW, nTipY + nPerpY * tipHalfW);
      ctx.lineTo(nBaseX + nPerpX * baseHalfW, nBaseY + nPerpY * baseHalfW);
      ctx.closePath();
      ctx.fill();

      // Metallic pivot cap
      ctx.save();
      ctx.shadowColor = 'rgba(15, 10, 2, 0.45)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      const capGrad = ctx.createRadialGradient(
        pivotX - pivotR * 0.3,
        pivotY - pivotR * 0.3,
        pivotR * 0.12,
        pivotX,
        pivotY,
        pivotR,
      );
      capGrad.addColorStop(0, '#4A4338');
      capGrad.addColorStop(0.65, '#25211B');
      capGrad.addColorStop(1, '#12100D');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, pivotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(246, 226, 156, 0.2)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(pivotX, pivotY, pivotR - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Curved Glass Reflection across upper portion of dial
      const glassGrad = ctx.createLinearGradient(0, dialY, 0, dialY + dialHInner * 0.48);
      glassGrad.addColorStop(0, 'rgba(255, 250, 232, 0.16)');
      glassGrad.addColorStop(0.6, 'rgba(255, 250, 232, 0.05)');
      glassGrad.addColorStop(1, 'rgba(255, 250, 232, 0)');
      ctx.fillStyle = glassGrad;
      ctx.beginPath();
      ctx.moveTo(dialX, dialY);
      ctx.lineTo(dialX + dialW, dialY);
      ctx.lineTo(dialX + dialW, dialY + dialHInner * 0.34);
      ctx.quadraticCurveTo(
        dialX + dialW * 0.5,
        dialY + dialHInner * 0.52,
        dialX,
        dialY + dialHInner * 0.34,
      );
      ctx.closePath();
      ctx.fill();

      // Discrete Corner Badges (never overlapping scale ticks/text)
      const badgeFontSize = Math.max(8.5, Math.min(10, Math.round(width * 0.019)));
      ctx.font = `700 ${badgeFontSize}px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace`;
      ctx.textBaseline = 'middle';

      if (props.isSimulation) {
        const simLabel = '[SIM]';
        const simW = Math.max(40, ctx.measureText(simLabel).width + 12);
        const simH = 18;
        const simX = dialX + 7;
        const simY = dialY + 6;
        ctx.fillStyle = 'rgba(11, 18, 32, 0.82)';
        ctx.beginPath();
        ctx.roundRect(simX, simY, simW, simH, 5);
        ctx.fill();
        ctx.strokeStyle = '#D4AF37';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#F6E29C';
        ctx.textAlign = 'center';
        ctx.fillText(simLabel, simX + simW / 2, simY + simH / 2 + 0.5);
      }

      const clipLabel = 'CLIPPING';
      const clipW = Math.max(58, ctx.measureText(clipLabel).width + 14);
      const clipH = 18;
      const clipX = dialX + dialW - clipW - 7;
      const clipY = dialY + 6;
      const clipPulse = props.isClipping ? 0.55 + 0.45 * Math.sin(nowMs * 0.012) : 0;

      ctx.save();
      if (props.isClipping) {
        ctx.shadowColor = `rgba(239, 68, 68, ${(0.75 * clipPulse).toFixed(2)})`;
        ctx.shadowBlur = 10;
        ctx.fillStyle = `rgba(220, 38, 38, ${(0.55 + 0.4 * clipPulse).toFixed(2)})`;
      } else {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
      }
      ctx.beginPath();
      ctx.roundRect(clipX, clipY, clipW, clipH, 5);
      ctx.fill();
      ctx.strokeStyle = props.isClipping ? '#FCA5A5' : 'rgba(30, 27, 22, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = props.isClipping ? '#FFFFFF' : 'rgba(30, 27, 22, 0.52)';
      ctx.textAlign = 'center';
      ctx.fillText(clipLabel, clipX + clipW / 2, clipY + clipH / 2 + 0.5);
      ctx.restore();

      ctx.restore(); // End dial face clip

      // =========================================================================
      // PART 2: 30-Segment Digital LED Bar + Peak Hold + Scale (-60..0)
      // =========================================================================
      const barX = 2;
      const barW = width - 4;
      const ledY = dialH + gapAfterDial;
      const segGap = Math.max(2, Math.min(4, Math.round(barW * 0.006)));
      const segW = Math.max(2, (barW - segGap * (LED_COUNT - 1)) / LED_COUNT);

      const litCount =
        props.smoothedDb <= DB_MIN + 0.25
          ? 0
          : Math.ceil(dbToLinearRatio(props.smoothedDb) * LED_COUNT);

      const hasPeakHold = props.peakHoldDb > DB_MIN + 0.25;
      const peakHoldIdx = hasPeakHold
        ? Math.min(LED_COUNT - 1, Math.max(0, Math.floor(dbToLinearRatio(props.peakHoldDb) * LED_COUNT)))
        : -1;

      for (let i = 0; i < LED_COUNT; i += 1) {
        const segMidRatio = (i + 0.5) / LED_COUNT;
        const segMidDb = DB_MIN + segMidRatio * (DB_MAX - DB_MIN);
        const colors = getLedBandColors(segMidDb);

        const isRmsLit = i < litCount;
        const isPeakLit = i === peakHoldIdx;
        const sx = barX + i * (segW + segGap);

        ctx.save();
        if (isRmsLit || isPeakLit) {
          ctx.shadowColor = colors.glow;
          ctx.shadowBlur = isPeakLit ? 9 : 5;
        }
        ctx.fillStyle = isRmsLit || isPeakLit ? colors.active : colors.dim;
        ctx.beginPath();
        ctx.roundRect(sx, ledY, segW, ledH, 2.5);
        ctx.fill();

        if (isPeakLit) {
          ctx.fillStyle = 'rgba(255, 252, 232, 0.72)';
          ctx.beginPath();
          ctx.roundRect(sx + 1, ledY + 1.5, Math.max(1, segW - 2), 3, 1);
          ctx.fill();
        }
        ctx.restore();
      }

      // LED scale labels (-60, -48, -36, -24, -12, 0)
      const scaleY = ledY + ledH + 12;
      ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';
      for (const tick of LED_SCALE_TICKS) {
        const tx = barX + dbToLinearRatio(tick) * barW;
        ctx.fillStyle = tick === 0 ? '#FCA5A5' : '#94A3B8';
        ctx.textAlign = tick === -60 ? 'left' : tick === 0 ? 'right' : 'center';
        ctx.fillText(String(tick), tx, scaleY);
      }

      // =========================================================================
      // PART 3: Compact 15s Vocal Level Sparkline
      // =========================================================================
      const sparkY = ledY + ledH + ledScaleH + gapBeforeSpark;
      const sparkX = 2;
      const sparkW = width - 4;

      ctx.save();
      ctx.fillStyle = '#070D17';
      ctx.beginPath();
      ctx.roundRect(sparkX, sparkY, sparkW, sparkH, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(sparkX, sparkY, sparkW, sparkH, 8);
      ctx.clip();

      const plotLeft = sparkX + 6;
      const plotRight = sparkX + sparkW - 6;
      const plotW = Math.max(10, plotRight - plotLeft);
      const plotTop = sparkY + 6;
      const plotBottom = sparkY + sparkH - 6;
      const plotH = Math.max(10, plotBottom - plotTop);

      const dbToSparkY = (dbVal: number): number =>
        plotBottom - dbToLinearRatio(dbVal) * plotH;

      // Subtle dB grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      for (const gridDb of [-48, -36, -24, -12]) {
        const gy = dbToSparkY(gridDb);
        ctx.beginPath();
        ctx.moveTo(plotLeft, gy);
        ctx.lineTo(plotRight, gy);
        ctx.stroke();
      }

      // Faint baseline reference
      const baseY = dbToSparkY(props.baselineDb);
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 230, 255, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, baseY);
      ctx.lineTo(plotRight, baseY);
      ctx.stroke();
      ctx.restore();

      // Dashed Gold Threshold Line
      const thrY = dbToSparkY(props.thresholdDb);
      ctx.save();
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, thrY);
      ctx.lineTo(plotRight, thrY);
      ctx.stroke();
      ctx.restore();

      const samples = props.historyDb;
      if (samples && samples.length >= 2) {
        const slotCount = Math.max(120, samples.length);
        const startIdx = slotCount - samples.length;

        const points: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < samples.length; i += 1) {
          const px = plotLeft + ((startIdx + i) / (slotCount - 1)) * plotW;
          const py = dbToSparkY(samples[i]);
          points.push({ x: px, y: py });
        }

        const fillGrad = ctx.createLinearGradient(0, plotTop, 0, plotBottom);
        fillGrad.addColorStop(0, 'rgba(0, 230, 255, 0.26)');
        fillGrad.addColorStop(1, 'rgba(0, 230, 255, 0.02)');

        ctx.beginPath();
        ctx.moveTo(points[0].x, plotBottom);
        for (let i = 0; i < points.length; i += 1) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.lineTo(points[points.length - 1].x, plotBottom);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.fill();

        ctx.save();
        ctx.shadowColor = 'rgba(0, 230, 255, 0.45)';
        ctx.shadowBlur = 5;
        ctx.strokeStyle = '#00E6FF';
        ctx.lineWidth = 1.65;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i += 1) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.stroke();

        const lastPt = points[points.length - 1];
        ctx.fillStyle = '#E0FBFF';
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.56)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('STORICO VOCALE · 15s', sparkX + sparkW / 2, sparkY + sparkH / 2);
      }

      // Sparkline tiny labels
      ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText('15s', plotLeft, sparkY + 3);

      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(246, 226, 156, 0.82)';
      const thrLabelY = Math.max(sparkY + 12, Math.min(sparkY + sparkH - 2, thrY - 2));
      ctx.fillText(`THR ${props.thresholdDb.toFixed(0)}`, plotRight, thrLabelY);

      ctx.restore(); // End sparkline clip

      rafId = requestAnimationFrame(renderFrame);
    };

    physicsRef.current.lastTimeMs = performance.now();
    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={containerRef} className={fill ? 'vu-canvas-wrap vu-canvas-fill' : 'vu-canvas-wrap'}>
      <canvas
        ref={canvasRef}
        className="vu-canvas"
        style={{ height: `${size.height}px` }}
        aria-label={`VU Meter analogico e LED: ${smoothedDb.toFixed(1)} dBFS relativi, picco ${peakHoldDb.toFixed(1)} dBFS, soglia ${thresholdDb.toFixed(1)} dBFS${isClipping ? ', clipping attivo' : ''}`}
      />
    </div>
  );
}
