"use client";

import { useEffect, useRef, useState } from "react";

export function estimatePitchHz(timeDomain: Uint8Array, sampleRate: number = 48000): number {
  const n = timeDomain.length;
  if (n < 64) return 0;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += timeDomain[i];
  mean /= n;

  let energy = 0;
  for (let i = 0; i < n; i++) {
    const d = timeDomain[i] - mean;
    energy += d * d;
  }
  if (energy / n < 12) return 0; // silence

  const minLag = Math.floor(sampleRate / 350); // 350 Hz max human fundamental
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 75)); // 75 Hz min human fundamental
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < n - lag; i++) {
      corr += (timeDomain[i] - mean) * (timeDomain[i + lag] - mean);
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  return bestLag > 0 ? sampleRate / bestLag : 0;
}

export function extractVoiceEmbeddingFromSpectrum(
  bins: Uint8Array,
  bands: number = 24,
  sampleRate: number = 48000,
  pitchHz: number = 0
): number[] {
  const totalDims = bands + 2; // 24 vocal-band dims + pitch feature + spectral tilt
  const vec = new Array<number>(totalDims).fill(0);
  if (!bins || bins.length === 0) return vec;

  // Focus strictly on human vocal range (80 Hz - 4000 Hz) so room/high-freq noise doesn't dominate
  const nyquist = sampleRate / 2;
  const minBin = Math.max(1, Math.floor((80 / nyquist) * bins.length));
  const maxBin = Math.min(bins.length - 1, Math.ceil((4000 / nyquist) * bins.length));
  const span = Math.max(bands, maxBin - minBin);

  let lowEnergy = 0;
  let highEnergy = 0;
  for (let b = 0; b < bands; b++) {
    const t0 = b / bands;
    const t1 = (b + 1) / bands;
    const start = minBin + Math.floor(Math.pow(t0, 1.35) * span);
    const end = Math.max(start + 1, minBin + Math.floor(Math.pow(t1, 1.35) * span));
    let sum = 0;
    let count = 0;
    for (let i = start; i < Math.min(bins.length, end); i++) {
      sum += bins[i];
      count++;
    }
    const val = Math.log1p(sum / Math.max(1, count));
    vec[b] = val;
    if (b < bands / 2) lowEnergy += val;
    else highEnergy += val;
  }

  // Mean-center the 24 vocal bands
  let bandMean = 0;
  for (let b = 0; b < bands; b++) bandMean += vec[b];
  bandMean /= bands;
  for (let b = 0; b < bands; b++) vec[b] -= bandMean;

  // Add normalized fundamental pitch (F0) & spectral tilt (weighted strongly for speaker separation)
  const normPitch = pitchHz > 60 ? ((pitchHz - 165) / 85) * 1.5 : 0;
  const tilt = (lowEnergy - highEnergy) / bands;
  vec[bands] = normPitch;
  vec[bands + 1] = tilt;

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function useVoiceActivity(
  stream: MediaStream | null | undefined,
  enabled: boolean = true
): { isSpeaking: boolean; level: number; getLatestEmbedding: () => number[] | null } {
  const [state, setState] = useState<{ isSpeaking: boolean; level: number }>({
    isSpeaking: false,
    level: 0,
  });
  const latestEmbeddingRef = useRef<number[] | null>(null);

  useEffect(() => {
    if (!enabled || !stream || stream.getAudioTracks().length === 0) {
      setState({ isSpeaking: false, level: 0 });
      latestEmbeddingRef.current = null;
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let rafId = 0;
    let cancelled = false;

    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastUpdate = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        if (now - lastUpdate > 90) {
          lastUpdate = now;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const level = Math.min(100, Math.round((avg / 80) * 100));
          const isSpeaking = avg > 8;
          if (isSpeaking) {
            latestEmbeddingRef.current = extractVoiceEmbeddingFromSpectrum(data, 32);
          }
          setState((prev) =>
            prev.isSpeaking === isSpeaking && Math.abs(prev.level - level) < 4
              ? prev
              : { isSpeaking, level }
          );
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    } catch {
      setState({ isSpeaking: false, level: 0 });
    }

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [stream, enabled]);

  return {
    ...state,
    getLatestEmbedding: () => latestEmbeddingRef.current,
  };
}
