import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AgcProcessor,
  DB_FLOOR,
  DEFAULT_AGC_CONFIG,
  computeFrameMetrics,
} from '../dsp/agcEngine';
import type { AgcConfig, AgcStepResult } from '../types';
import { EchoSuppressor } from '../dsp/echoSuppressor';
import { logger } from '../utils/logger';
import { isReferenceActive, registerPlaybackTap, unregisterPlaybackTap } from '../utils/playbackTap';
import { safeGetJson, safeSetJson } from '../utils/storage';

export type MicrophoneAgcStatus = 'idle' | 'starting' | 'live' | 'error';

const CALIBRATION_STORAGE_KEY = 'agc-calibration-v2';
const ECHO_COUPLING_STORAGE_KEY = 'agc-echo-coupling-v1';
const UI_UPDATE_INTERVAL_MS = 33;
const CALIBRATION_MS = 3000;
/** Analysed band: speech only, so fans, rumble and hiss weigh little. */
const SPEECH_HIGHPASS_HZ = 120;
const SPEECH_LOWPASS_HZ = 4000;

type SavedCalibration = { baselineDb: number; thresholdDb: number };

function loadCalibration(): SavedCalibration | null {
  const raw = safeGetJson<unknown>(CALIBRATION_STORAGE_KEY, null);
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const { baselineDb, thresholdDb } = raw as Record<string, unknown>;
  if (
    typeof baselineDb === 'number' &&
    Number.isFinite(baselineDb) &&
    typeof thresholdDb === 'number' &&
    Number.isFinite(thresholdDb)
  ) {
    return { baselineDb, thresholdDb };
  }
  return null;
}

function createInitialStepResult(config: AgcConfig): AgcStepResult {
  return {
    smoothedDb: DB_FLOOR,
    peakHoldDb: DB_FLOOR,
    level: 1,
    isClipping: false,
    shouldTriggerAlert: false,
    noiseFloorDb: config.baselineDb,
    effectiveThresholdDb: config.thresholdDb,
    gapRemainingSec: 0,
    isCalibrating: false,
    calibrationProgress: 0,
    calibrationRetries: 0,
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
      return 'Permesso microfono negato.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'Nessun microfono rilevato sul dispositivo.';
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

export type UseMicrophoneAgcOptions = {
  /** The app is playing a phrase: the mic is ignored for triggering (speaker bleed). */
  phrasePlaying: boolean;
};

export type UseMicrophoneAgcReturn = {
  status: MicrophoneAgcStatus;
  error: string | null;
  config: AgcConfig;
  metrics: AgcStepResult;
  startMicrophone: () => Promise<void>;
  stop: () => void;
  startCalibration: () => void;
};

export function useMicrophoneAgc({ phrasePlaying }: UseMicrophoneAgcOptions): UseMicrophoneAgcReturn {
  const savedCalibrationRef = useRef<SavedCalibration | null | undefined>(undefined);
  if (savedCalibrationRef.current === undefined) {
    savedCalibrationRef.current = loadCalibration();
  }
  const [config, setConfig] = useState<AgcConfig>(() => ({
    ...DEFAULT_AGC_CONFIG,
    ...(savedCalibrationRef.current ?? {}),
  }));
  const [status, setStatus] = useState<MicrophoneAgcStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<AgcStepResult>(() => createInitialStepResult(config));

  const processorRef = useRef<AgcProcessor | null>(null);
  if (processorRef.current === null) {
    processorRef.current = new AgcProcessor(config, (calibratedConfig) => {
      setConfig(calibratedConfig);
      const saved: SavedCalibration = {
        baselineDb: calibratedConfig.baselineDb,
        thresholdDb: calibratedConfig.thresholdDb,
      };
      savedCalibrationRef.current = saved;
      safeSetJson(CALIBRATION_STORAGE_KEY, saved);
    });
  }

  const phrasePlayingRef = useRef<boolean>(phrasePlaying);
  phrasePlayingRef.current = phrasePlaying;

  const rafIdRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const refAnalyserRef = useRef<AnalyserNode | null>(null);
  const echoRef = useRef<EchoSuppressor | null>(null);
  if (echoRef.current === null) {
    echoRef.current = new EchoSuppressor();
    const saved = safeGetJson<unknown>(ECHO_COUPLING_STORAGE_KEY, null);
    if (typeof saved === 'number') {
      echoRef.current.setCouplingDb(saved);
    }
  }
  const savedCouplingRef = useRef<number>(echoRef.current.getCouplingDb());
  const sessionTokenRef = useRef<number>(0);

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
    refAnalyserRef.current = null;

    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      unregisterPlaybackTap(ctx);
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
    echoRef.current?.reset();
    setMetrics(createInitialStepResult(processorRef.current?.getConfig() ?? DEFAULT_AGC_CONFIG));
    setError(null);
    setStatus('idle');
  }, [cleanupResources]);

  const startMicrophone = useCallback(async () => {
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;

    cleanupResources();
    processorRef.current?.reset();
    echoRef.current?.reset();
    setError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('error');
      setError('API microfono non supportata in questo browser.');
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
            echoCancellation: true,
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
      logger.info('useMicrophoneAgc', 'mic track settings', stream.getAudioTracks()[0]?.getSettings());
    } catch {
      // getSettings is not available everywhere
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

      // Meter only the speech band: high-pass + low-pass before the analyser.
      // The analyser is not connected to the destination (no mic playback).
      const source = audioCtx.createMediaStreamSource(stream);
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = SPEECH_HIGHPASS_HZ;
      const lowpass = audioCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = SPEECH_LOWPASS_HZ;
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);

      // Echo reference: the played phrase, same speech band, tapped by audioPlayer.
      const refInput = audioCtx.createGain();
      const refHighpass = audioCtx.createBiquadFilter();
      refHighpass.type = 'highpass';
      refHighpass.frequency.value = SPEECH_HIGHPASS_HZ;
      const refLowpass = audioCtx.createBiquadFilter();
      refLowpass.type = 'lowpass';
      refLowpass.frequency.value = SPEECH_LOWPASS_HZ;
      const refAnalyser = audioCtx.createAnalyser();
      refAnalyser.fftSize = 2048;
      refInput.connect(refHighpass);
      refHighpass.connect(refLowpass);
      refLowpass.connect(refAnalyser);
      registerPlaybackTap(audioCtx, refInput);
      refAnalyserRef.current = refAnalyser;
      const refBuffer = new Float32Array(refAnalyser.fftSize);

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      const buffer = new Float32Array(analyser.fftSize);
      let lastFrameTime = performance.now();
      let lastUiUpdateTime = 0;

      setStatus('live');

      // First run without a saved calibration: measure the room right away.
      if (savedCalibrationRef.current === null) {
        processorRef.current?.startCalibration(CALIBRATION_MS);
      }

      const tick = (now: number) => {
        if (sessionTokenRef.current !== token || !analyserRef.current || !processorRef.current) {
          return;
        }

        const dtMs = Math.max(1, now - lastFrameTime);
        lastFrameTime = now;

        analyserRef.current.getFloatTimeDomainData(buffer);
        const frame = computeFrameMetrics(buffer);
        let refDb: number | null = null;
        if (refAnalyserRef.current && isReferenceActive()) {
          refAnalyserRef.current.getFloatTimeDomainData(refBuffer);
          refDb = computeFrameMetrics(refBuffer).rmsDb;
        }
        const echo = echoRef.current;
        if (!echo) {
          return;
        }
        const levelDb = echo.step(frame.rmsDb, refDb, phrasePlayingRef.current, dtMs);
        if (!echo.isSuppressing() && Math.abs(echo.getCouplingDb() - savedCouplingRef.current) >= 0.5) {
          savedCouplingRef.current = echo.getCouplingDb();
          safeSetJson(ECHO_COUPLING_STORAGE_KEY, savedCouplingRef.current);
        }
        const stepResult = processorRef.current.step(levelDb, dtMs, phrasePlayingRef.current);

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

  const startCalibration = useCallback(() => {
    echoRef.current?.resetCoupling();
    savedCouplingRef.current = echoRef.current?.getCouplingDb() ?? 3;
    safeSetJson(ECHO_COUPLING_STORAGE_KEY, savedCouplingRef.current);
    processorRef.current?.startCalibration(CALIBRATION_MS);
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
    startMicrophone,
    stop,
    startCalibration,
  };
}
