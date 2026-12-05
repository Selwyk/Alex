/*
 * Graba la voz desde el micrófono y para sola cuando dejas de hablar
 * (o al pulsar otra vez el botón). Devuelve un WAV de 16 kHz para Whisper.
 */
(function () {
  'use strict';
  const RATE = 16000;

  async function record({ onLevel, onSpeech, maxMs = 15000, silenceMs = 1300 } = {}) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule('recorder-worklet.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'alex-recorder');
    const chunks = [];
    let stopResolve;
    const stopped = new Promise((r) => { stopResolve = r; });
    let heard = false;
    let lastVoice = performance.now();
    const started = performance.now();
    let noise = 0.01;

    node.port.onmessage = (e) => {
      const data = e.data;
      chunks.push(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      if (onLevel) onLevel(Math.min(1, rms * 8));
      const now = performance.now();
      if (!heard && now - started < 500) noise = Math.max(noise, rms * 1.5); // ruido de fondo al empezar
      if (rms > Math.max(0.02, noise * 2)) {
        if (!heard && onSpeech) onSpeech();
        heard = true;
        lastVoice = now;
      }
      if ((heard && now - lastVoice > silenceMs) || now - started > maxMs || (!heard && now - started > 7000)) stopResolve();
    };
    src.connect(node);

    let manual = false;
    const controller = {
      // al parar a mano se envía lo grabado aunque no se haya detectado voz clara: Whisper decide
      stop: () => { manual = true; stopResolve(); },
      result: stopped.then(async () => {
        src.disconnect();
        node.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        const rate = ctx.sampleRate;
        await ctx.close();
        if (!heard && !(manual && performance.now() - started > 600)) return null;
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const all = new Float32Array(total);
        let off = 0;
        for (const c of chunks) { all.set(c, off); off += c.length; }
        const voice = AlexShared.wav.prepare(AlexShared.wav.resample(all, rate, RATE), RATE);
        return voice ? AlexShared.wav.encode(voice, RATE) : null;
      }),
    };
    return controller;
  }

  window.AlexRecorder = { record };
})();
