import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AgcProcessor,
  DB_FLOOR,
  DEFAULT_AGC_CONFIG,
  computeFrameMetrics,
} from '../dsp/agcEngine';
import type { AgcConfig, AgcStepResult } from '../types';
import { logger } from '../utils/logger';
import { safeGetJson, safeSetJson } from '../utils/storage';

export type MicrophoneAgcStatus = 'idle' | 'starting' | 'live' | 'simulation' | 'error';

const CONFIG_STORAGE_KEY = 'agc-config';
const UI_UPDATE_INTERVAL_MS = 33;

function pickFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeAgcConfig(raw: unknown): AgcConfig {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_AGC_CONFIG };
  }
  const record = raw as Record<string, unknown>;
  return {
    thresholdDb: pickFiniteNumber(record.thresholdDb, DEFAULT_AGC_CONFIG.thresholdDb),
    hysteresisDb: pickFiniteNumber(record.hysteresisDb, DEFAULT_AGC_CONFIG.hysteresisDb),
    attackMs: pickFiniteNumber(record.attackMs, DEFAULT_AGC_CONFIG.attackMs),
    releaseMs: pickFiniteNumber(record.releaseMs, DEFAULT_AGC_CONFIG.releaseMs),
    cooldownSec: pickFiniteNumber(record.cooldownSec, DEFAULT_AGC_CONFIG.cooldownSec),
    baselineDb: pickFiniteNumber(record.baselineDb, DEFAULT_AGC_CONFIG.baselineDb),
  };
}

function createInitialStepResult(): AgcStepResult {
  return {
    smoothedDb: DB_FLOOR,
    peakHoldDb: DB_FLOOR,
    level: 1,
    isClipping: false,
    shouldTriggerAlert: false,
    cooldownRemainingSec: 0,
    isCalibrating: false,
    calibrationProgress: 0,
  };
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function formatMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Permesso microfono negato. Puoi attivare la modalità [SIMULAZIONE] per testare senza microfono.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'Nessun microfono rilevato sul dispositivo. Usa la modalità [SIMULAZIONE].';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Microfono occupato da un’altra applicazione (es. call attiva).';
    }
    return `Errore accesso microfono (${err.name}): ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Impossibile inizializzare il microfono.';
}

export type UseMicrophoneAgcReturn = {
  status: MicrophoneAgcStatus;
  error: string | null;
  config: AgcConfig;
  metrics: AgcStepResult;
  simDb: number;
  simWaveEnabled: boolean;
  startMicrophone: () => Promise<void>;
  startSimulation: () => void;
  stop: () => void;
  setSimDb: (db: number) => void;
  setSimWaveEnabled: (enabled: boolean) => void;
  updateConfig: (partial: Partial<AgcConfig>) => void;
  resetConfig: () => void;
  startCalibration: () => void;
};

export function useMicrophoneAgc(): UseMicrophoneAgcReturn {
  const [config, setConfig] = useState<AgcConfig>(() =>
    sanitizeAgcConfig(safeGetJson<unknown>(CONFIG_STORAGE_KEY, DEFAULT_AGC_CONFIG)),
  );
  const [status, setStatus] = useState<MicrophoneAgcStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<AgcStepResult>(createInitialStepResult);
  const [simDb, setSimDbState] = useState<number>(-32);
  const [simWaveEnabled, setSimWaveEnabledState] = useState<boolean>(false);

  const processorRef = useRef<AgcProcessor | null>(null);
  if (processorRef.current === null) {
    processorRef.current = new AgcProcessor(config, (calibratedConfig) => {
      setConfig(calibratedConfig);
      safeSetJson(CONFIG_STORAGE_KEY, calibratedConfig);
    });
  }

  const rafIdRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sessionTokenRef = useRef<number>(0);

  const simDbRef = useRef<number>(simDb);
  const simWaveRef = useRef<boolean>(simWaveEnabled);

  const cleanupResources = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop failures
        }
      }
      streamRef.current = null;
    }

    analyserRef.current = null;

    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      void ctx.close().catch(() => {
        // Ignore close errors
      });
    }
  }, []);

  const stop = useCallback(() => {
    sessionTokenRef.current += 1;
    cleanupResources();
    processorRef.current?.reset();
    setMetrics(createInitialStepResult());
    setError(null);
    setStatus('idle');
  }, [cleanupResources]);

  const startMicrophone = useCallback(async () => {
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;

    cleanupResources();
    processorRef.current?.reset();
    setError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('error');
      setError('API microfono non supportata in questo browser. Usa la modalità [SIMULAZIONE].');
      return;
    }

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      setStatus('error');
      setError('Web Audio API non disponibile in questo browser.');
      return;
    }

    setStatus('starting');

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (constraintErr) {
        if (
          constraintErr instanceof DOMException &&
          (constraintErr.name === 'NotAllowedError' ||
            constraintErr.name === 'PermissionDeniedError' ||
            constraintErr.name === 'NotFoundError')
        ) {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
    } catch (err) {
      if (sessionTokenRef.current !== token) {
        return;
      }
      logger.warn('useMicrophoneAgc', 'getUserMedia failed', err);
      setStatus('error');
      setError(formatMicError(err));
      return;
    }

    if (sessionTokenRef.current !== token) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }

    try {
      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      if (sessionTokenRef.current !== token) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        void audioCtx.close().catch(() => {});
        return;
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      const buffer = new Float32Array(analyser.fftSize);
      let lastFrameTime = performance.now();
      let lastUiUpdateTime = 0;

      setStatus('live');

      const tick = (now: number) => {
        if (sessionTokenRef.current !== token || !analyserRef.current || !processorRef.current) {
          return;
        }

        const dtMs = Math.max(1, now - lastFrameTime);
        lastFrameTime = now;

        analyserRef.current.getFloatTimeDomainData(buffer);
        const frame = computeFrameMetrics(buffer);
        const stepResult = processorRef.current.step(frame.rmsDb, dtMs);

        if (
          stepResult.shouldTriggerAlert ||
          now - lastUiUpdateTime >= UI_UPDATE_INTERVAL_MS
        ) {
          lastUiUpdateTime = now;
          setMetrics(stepResult);
        }

        rafIdRef.current = requestAnimationFrame(tick);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    } catch (err) {
      cleanupResources();
      if (sessionTokenRef.current !== token) {
        return;
      }
      logger.error('useMicrophoneAgc', 'AudioContext setup failed', err);
      setStatus('error');
      setError(formatMicError(err));
    }
  }, [cleanupResources]);

  const startSimulation = useCallback(() => {
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;

    cleanupResources();
    processorRef.current?.reset();
    setError(null);
    setStatus('simulation');

    let lastFrameTime = performance.now();
    let lastUiUpdateTime = 0;

    const tick = (now: number) => {
      if (sessionTokenRef.current !== token || !processorRef.current) {
        return;
      }

      const dtMs = Math.max(1, now - lastFrameTime);
      lastFrameTime = now;

      const baseSimDb = simDbRef.current;
      const tSec = now / 1000;
      const waveOffset = simWaveRef.current
        ? Math.sin(tSec * 2.1) * 5.5 + Math.sin(tSec * 6.3) * 2.5
        : 0;
      const effectiveDb = Math.max(DB_FLOOR, Math.min(0, baseSimDb + waveOffset));

      const stepResult = processorRef.current.step(effectiveDb, dtMs);

      if (
        stepResult.shouldTriggerAlert ||
        now - lastUiUpdateTime >= UI_UPDATE_INTERVAL_MS
      ) {
        lastUiUpdateTime = now;
        setMetrics(stepResult);
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [cleanupResources]);

  const setSimDb = useCallback((db: number) => {
    const clamped = Math.max(DB_FLOOR, Math.min(0, db));
    simDbRef.current = clamped;
    setSimDbState(clamped);
  }, []);

  const setSimWaveEnabled = useCallback((enabled: boolean) => {
    simWaveRef.current = enabled;
    setSimWaveEnabledState(enabled);
  }, []);

  const updateConfig = useCallback((partial: Partial<AgcConfig>) => {
    if (!processorRef.current) {
      return;
    }
    processorRef.current.updateConfig(partial);
    const nextConfig = processorRef.current.getConfig();
    setConfig(nextConfig);
    safeSetJson(CONFIG_STORAGE_KEY, nextConfig);
  }, []);

  const resetConfig = useCallback(() => {
    if (!processorRef.current) {
      return;
    }
    processorRef.current.updateConfig(DEFAULT_AGC_CONFIG);
    const nextConfig = processorRef.current.getConfig();
    setConfig(nextConfig);
    safeSetJson(CONFIG_STORAGE_KEY, nextConfig);
  }, []);

  const startCalibration = useCallback(() => {
    processorRef.current?.startCalibration(3000);
  }, []);

  useEffect(() => {
    return () => {
      sessionTokenRef.current += 1;
      cleanupResources();
    };
  }, [cleanupResources]);

  return {
    status,
    error,
    config,
    metrics,
    simDb,
    simWaveEnabled,
    startMicrophone,
    startSimulation,
    stop,
    setSimDb,
    setSimWaveEnabled,
    updateConfig,
    resetConfig,
    startCalibration,
  };
}
