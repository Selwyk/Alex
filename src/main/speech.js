/*
 * Reconocimiento de voz sin servicios de pago.
 *
 * Usa el reconocedor de voz que trae Windows (System.Speech, sin conexión) a través de PowerShell.
 * Necesita tener instalado el paquete de voz en español de Windows
 * (Configuración → Hora e idioma → Voz). Si no está, se avisa a la persona y puede usar
 * el dictado de Windows (Win + H) directamente sobre la caja de texto.
 */
const { spawn } = require('child_process');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Out($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }
try {
  Add-Type -AssemblyName System.Speech
  $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
    Where-Object { $_.Culture.Name -like 'es*' } | Select-Object -First 1
  if (-not $info) { Out @{ error = 'no-recognizer' }; exit 0 }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $engine.SetInputToDefaultAudioDevice()
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(7)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(5)
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(1100)
  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1400)
  Out @{ status = 'listening' }
  $r = $engine.Recognize([TimeSpan]::FromSeconds(20))
  if ($r -and $r.Text) { Out @{ text = $r.Text; confidence = $r.Confidence; culture = $info.Culture.Name } }
  else { Out @{ error = 'no-speech' } }
  $engine.Dispose()
} catch {
  Out @{ error = 'failed'; detail = $_.Exception.Message }
}
`;

let current = null;

function listen(onStatus) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ error: 'unsupported' });
  }
  stop();
  return new Promise((resolve) => {
    const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
    current = child;
    let buf = '';
    let result = null;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.status && onStatus) onStatus(msg.status);
          else result = msg;
        } catch (_) { /* línea no JSON */ }
      }
    });
    const timer = setTimeout(() => child.kill(), 30000);
    child.on('error', () => resolve({ error: 'failed', detail: 'No se pudo iniciar PowerShell' }));
    child.on('close', () => {
      clearTimeout(timer);
      if (current === child) current = null;
      if (!result && buf.trim()) { try { result = JSON.parse(buf.trim()); } catch (_) { /* nada */ } }
      resolve(result || { error: 'cancelled' });
    });
  });
}

function stop() {
  if (current) { current.kill(); current = null; }
}

module.exports = { listen, stop };
