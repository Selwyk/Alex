// Copia las muestras del micrófono al hilo principal (Float32, mono).
class AlexRecorder extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('alex-recorder', AlexRecorder);
