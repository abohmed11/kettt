/**
 * Offline Web Audio API sound feedback for barcode scanning and checkout
 */

let audioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, durationSec: number, type: OscillatorType = 'sine', volume = 0.08, delaySec = 0) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  } catch {
    // Ignore audio errors when blocked by autoplay policy
  }
}

export function playScanSuccessBeep(enabled = true) {
  if (!enabled) return;
  playTone(1320, 0.075, 'sine', 0.07, 0);
}

export function playScanErrorBeep(enabled = true) {
  if (!enabled) return;
  playTone(260, 0.12, 'triangle', 0.1, 0);
  playTone(210, 0.14, 'triangle', 0.1, 0.13);
}

export function playCheckoutChime(enabled = true) {
  if (!enabled) return;
  playTone(880, 0.08, 'sine', 0.07, 0);
  playTone(1318, 0.12, 'sine', 0.08, 0.08);
}
