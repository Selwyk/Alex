/*
 * Arranca y para los servidores locales de llama.cpp (llama-server) y whisper.cpp (whisper-server).
 * Escuchan solo en 127.0.0.1 en un puerto libre; nada sale del equipo.
 */
const { spawn } = require('child_process');
const net = require('net');
const os = require('os');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class LocalServer {
  /**
   * @param {string} name     'llm' | 'stt'
   * @param {() => {exe: string, args: (port:number) => string[], healthPath: string}} spec
   */
  constructor(name, spec) {
    this.name = name;
    this.spec = spec;
    this.proc = null;
    this.port = null;
    this.starting = null;
    this.idleTimer = null;
    this.idleMs = 10 * 60 * 1000; // se apaga tras 10 min sin uso para liberar memoria
  }

  get url() { return `http://127.0.0.1:${this.port}`; }

  async ensure() {
    this.touch();
    if (this.proc && this.port) return this.url;
    if (!this.starting) this.starting = this.start().finally(() => { this.starting = null; });
    return this.starting;
  }

  touch() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), this.idleMs);
  }

  async start() {
    const spec = this.spec();
    const port = await freePort();
    const proc = spawn(spec.exe, spec.args(port), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    proc.stderr.on('data', (d) => { log = (log + d).slice(-4000); });
    let exited = false;
    proc.on('exit', () => { exited = true; if (this.proc === proc) { this.proc = null; this.port = null; } });
    proc.on('error', () => { exited = true; });
    this.proc = proc;
    this.port = port;
    // esperar a que cargue el modelo (puede tardar unos segundos)
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      if (exited) throw new Error(`El motor de IA se cerró al arrancar. ${lastLine(log)}`);
      try {
        const r = await fetch(`http://127.0.0.1:${port}${spec.healthPath}`);
        if (r.ok) return this.url;
      } catch (_) { /* aún no escucha */ }
      await sleep(400);
    }
    this.stop();
    throw new Error('El motor de IA tarda demasiado en arrancar');
  }

  stop() {
    clearTimeout(this.idleTimer);
    if (this.proc) { try { this.proc.kill(); } catch (_) { /* nada */ } }
    this.proc = null;
    this.port = null;
  }
}

function lastLine(log) {
  const lines = String(log).trim().split(/\r?\n/).filter(Boolean);
  return lines.length ? lines[lines.length - 1].slice(0, 200) : '';
}

function threads() {
  return String(Math.max(2, Math.min(8, Math.floor((os.cpus() || []).length / 2) || 2)));
}

module.exports = { LocalServer, freePort, threads };
