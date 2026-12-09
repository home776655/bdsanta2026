export type QualityTier = 'high' | 'med' | 'low';

export interface QualityProfile {
  tier: QualityTier;
  dprCap: number;
  particleScale: number;
  enablePostGlow: boolean;
  shaderSteps: number;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    dprCap: 2,
    particleScale: 1,
    enablePostGlow: true,
    shaderSteps: 64,
  },
  med: {
    tier: 'med',
    dprCap: 1.5,
    particleScale: 0.65,
    enablePostGlow: true,
    shaderSteps: 32,
  },
  low: {
    tier: 'low',
    dprCap: 1,
    particleScale: 0.35,
    enablePostGlow: false,
    shaderSteps: 16,
  },
};

const WINDOW_SIZE = 45;
const DOWNGRADE_TO_MED_FPS = 46;
const DOWNGRADE_TO_LOW_FPS = 34;
const UPGRADE_STABLE_FPS = 56;
const MAX_VALID_DT_MS = 1000;

function detectInitialTier(): QualityTier {
  if (typeof navigator === 'undefined') {
    return 'high';
  }
  const ua = navigator.userAgent ?? '';
  const isMobileUa = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isMobile = isMobileUa || isCoarsePointer;
  const cores = navigator.hardwareConcurrency;

  if (isMobile && typeof cores === 'number' && cores > 0 && cores <= 4) {
    return 'med';
  }
  return 'high';
}

export class AdaptiveQualityMonitor {
  private readonly samples = new Float64Array(WINDOW_SIZE);
  private head = 0;
  private sampleCount = 0;
  private sampleSum = 0;
  private framesSinceTierChange = 0;
  private stableHighFrames = 0;
  private currentTier: QualityTier;
  private manualTier: QualityTier | null = null;

  constructor(initialTier?: QualityTier) {
    this.currentTier = initialTier ?? detectInitialTier();
  }

  sampleFrame(dtMs: number): QualityTier {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > MAX_VALID_DT_MS) {
      return this.manualTier ?? this.currentTier;
    }

    if (this.sampleCount < WINDOW_SIZE) {
      this.samples[this.head] = dtMs;
      this.sampleSum += dtMs;
      this.sampleCount += 1;
      this.head = (this.head + 1) % WINDOW_SIZE;
    } else {
      const evicted = this.samples[this.head];
      this.samples[this.head] = dtMs;
      this.sampleSum += dtMs - evicted;
      this.head = (this.head + 1) % WINDOW_SIZE;
    }

    this.framesSinceTierChange += 1;

    if (this.manualTier !== null) {
      return this.manualTier;
    }

    if (this.sampleCount < WINDOW_SIZE || this.framesSinceTierChange < WINDOW_SIZE) {
      return this.currentTier;
    }

    const avgDtMs = this.sampleSum / this.sampleCount;
    if (avgDtMs <= 0) {
      return this.currentTier;
    }
    const avgFps = 1000 / avgDtMs;

    if (this.currentTier === 'high' && avgFps < DOWNGRADE_TO_MED_FPS) {
      this.transitionTo('med');
      return this.currentTier;
    }

    if (this.currentTier === 'med' && avgFps < DOWNGRADE_TO_LOW_FPS) {
      this.transitionTo('low');
      return this.currentTier;
    }

    if (avgFps > UPGRADE_STABLE_FPS && this.currentTier !== 'high') {
      this.stableHighFrames += 1;
      if (this.stableHighFrames >= WINDOW_SIZE) {
        this.transitionTo(this.currentTier === 'low' ? 'med' : 'high');
      }
    } else {
      this.stableHighFrames = 0;
    }

    return this.currentTier;
  }

  getProfile(): QualityProfile {
    return QUALITY_PROFILES[this.manualTier ?? this.currentTier];
  }

  setManualTier(tier: QualityTier | null): void {
    this.manualTier = tier;
    if (tier !== null) {
      this.currentTier = tier;
    }
    this.resetWindow();
  }

  private transitionTo(nextTier: QualityTier): void {
    this.currentTier = nextTier;
    this.resetWindow();
  }

  private resetWindow(): void {
    this.head = 0;
    this.sampleCount = 0;
    this.sampleSum = 0;
    this.framesSinceTierChange = 0;
    this.stableHighFrames = 0;
  }
}
