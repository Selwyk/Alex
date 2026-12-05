/* Audio para la voz: prepara las muestras y las codifica como WAV PCM de 16 bits, mono (lo que espera Whisper). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.AlexShared = root.AlexShared || {}).wav = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function encode(samples, sampleRate) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
  }

  /**
   * Remuestreo (p. ej. de 48 kHz a 16 kHz). Al bajar de frecuencia promedia las muestras de cada hueco,
   * que hace de filtro paso bajo y evita el "aliasing" que ensucia la voz y confunde a Whisper.
   */
  function resample(samples, from, to) {
    if (from === to) return samples;
    const ratio = from / to;
    const out = new Float32Array(Math.floor(samples.length / ratio));
    if (ratio > 1) {
      for (let i = 0; i < out.length; i++) {
        const a = Math.floor(i * ratio);
        const b = Math.min(samples.length, Math.max(a + 1, Math.floor((i + 1) * ratio)));
        let sum = 0;
        for (let j = a; j < b; j++) sum += samples[j];
        out[i] = sum / (b - a);
      }
      return out;
    }
    for (let i = 0; i < out.length; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(i0 + 1, samples.length - 1);
      out[i] = samples[i0] + (samples[i1] - samples[i0]) * (pos - i0);
    }
    return out;
  }

  /**
   * Prepara la voz para el reconocedor:
   *  - quita el zumbido grave (filtro paso alto a ~80 Hz),
   *  - recorta el silencio del principio y del final (Whisper se inventa frases con el silencio),
   *  - sube el volumen si se habló bajo o lejos del micro.
   * Devuelve null si no parece haber voz.
   */
  function prepare(samples, rate) {
    if (!samples || !samples.length) return null;
    // paso alto de primer orden
    const rc = 1 / (2 * Math.PI * 80);
    const alpha = rc / (rc + 1 / rate);
    const x = new Float32Array(samples.length);
    let prevIn = samples[0];
    let prevOut = 0;
    for (let i = 0; i < samples.length; i++) {
      prevOut = alpha * (prevOut + samples[i] - prevIn);
      prevIn = samples[i];
      x[i] = prevOut;
    }
    // energía por tramos de 20 ms
    const frame = Math.max(1, Math.round(rate * 0.02));
    const n = Math.ceil(x.length / frame);
    const rms = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      let sum = 0;
      const end = Math.min(x.length, (f + 1) * frame);
      for (let i = f * frame; i < end; i++) sum += x[i] * x[i];
      rms[f] = Math.sqrt(sum / Math.max(1, end - f * frame));
    }
    const sorted = Array.from(rms).sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length * 0.15)] || 0;
    const peakRms = sorted[sorted.length - 1] || 0;
    const thr = Math.max(0.006, floor * 3, peakRms * 0.08);
    let first = -1;
    let last = -1;
    for (let f = 0; f < n; f++) if (rms[f] > thr) { if (first < 0) first = f; last = f; }
    if (first < 0) return null;
    // dejar un margen para no cortar la primera o la última sílaba
    const pad = Math.round(0.3 * rate);
    const start = Math.max(0, first * frame - pad);
    const stop = Math.min(x.length, (last + 1) * frame + pad);
    const out = x.slice(start, stop);
    // normalizar el pico a ~0,9, sin subir más de 8 veces (para no amplificar ruido)
    let peak = 0;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const gain = peak > 0 ? Math.min(8, 0.9 / peak) : 1;
    if (gain > 1.05 || gain < 0.95) for (let i = 0; i < out.length; i++) out[i] *= gain;
    return out;
  }

  return { encode, resample, prepare };
});
