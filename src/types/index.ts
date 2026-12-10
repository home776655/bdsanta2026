export type EscalationLevel = 1 | 2 | 3 | 4 | 5;

export type VuBand = 'warn' | 'clip' | 'red';

export type ViewId = 'home' | 'vu' | 'zen' | 'reset' | 'smorza' | 'estimator' | 'holdem';

export type AppRoute = {
  view: ViewId;
  session?: string;
  game?: string;
  /** Gargantua mission inside `game=gargantua`. */
  mission?: string;
};

export type VuPhrase = {
  id: string;
  band: VuBand;
  text: string;
  audioFile: string;
};

export type BreathPattern = {
  inhaleSec: number;
  holdSec: number;
  exhaleSec: number;
  restSec: number;
};

export type ZenSlotCue = {
  id: string;
  text: string;
  audioFile: string;
};

export type ZenSession = {
  id: string;
  title: string;
  subtitle: string;
  durationSec: number;
  breath: BreathPattern;
  slots: {
    open: {
      atSec: number;
      variants: ZenSlotCue[];
    };
    mid: {
      atSec: number;
      variants: ZenSlotCue[];
    };
    end: {
      atSec: number;
      variants: ZenSlotCue[];
    };
  };
};

export type MusicTrack = {
  id: string;
  title: string;
  file: string;
};

export type GameCategory = 'scifi' | 'dsp' | 'hw' | 'code';

export type GameId =
  | 'gargantua'
  | 'phase-lock'
  | 'notch-hunter'
  | 'hex-calm'
  | 'asrc-surfer'
  | 'pcb-dash'
  | 'bug-invaders'
  | 'beamformer-defender'
  | 'memory-stack'
  | 'osc-flappy'
  | 'prompt-arkanoid';

export type AgcConfig = {
  /** Absolute trigger threshold (relative dBFS), set by calibration. */
  thresholdDb: number;
  /** Measured room noise floor (relative dBFS), set by calibration. */
  baselineDb: number;
  /** Margin above the adaptive noise floor required to count as speech. */
  marginDb: number;
  /** Level must stay above the effective threshold this long before a trigger. */
  holdMs: number;
  /** Pause after a phrase has ended before the next trigger is allowed. */
  gapMs: number;
  attackMs: number;
  releaseMs: number;
};

export type FrameMetrics = {
  rms: number;
  peak: number;
  rmsDb: number;
  peakDb: number;
};

export type AgcStepResult = {
  smoothedDb: number;
  peakHoldDb: number;
  level: EscalationLevel;
  /** Level is above the effective threshold (display only). */
  isClipping: boolean;
  shouldTriggerAlert: boolean;
  /** Adaptive noise floor estimate. */
  noiseFloorDb: number;
  /** max(threshold, noise floor + margin). */
  effectiveThresholdDb: number;
  /** Seconds left of the pause after a phrase (0 when none). */
  gapRemainingSec: number;
  isCalibrating: boolean;
  calibrationProgress: number;
  /** Retries done because speech/noise was detected during calibration. */
  calibrationRetries: number;
};

export type PlaybackSource = 'file' | 'tts' | 'silent';

export type PlaybackRequest = {
  audioPath?: string;
  fallbackText: string;
  lang?: string;
  rate?: number;
};
