/*
 * Pistas para el reconocimiento de voz: Whisper (y gpt-transcribe) aciertan más si saben de qué se suele hablar.
 * El "prompt" se escribe como si fuera lo dicho justo antes, en español y con la puntuación que queremos de vuelta.
 */
const PROMPT = 'Alex, recuérdame mañana a las nueve llamar al dentista. Pon una reunión con Marta los martes de diez a once. '
  + 'Apunta en un post-it comprar pan. Tarea, cita, evento, hábito, nota, calendario.';

const KEYWORDS = ['Alex', 'recuérdame', 'tarea', 'cita', 'reunión', 'evento', 'post-it', 'nota', 'hábito', 'calendario', 'cada día', 'laborables'];

/** Si Whisper no oye nada a veces "repite" el prompt: se descarta. */
function echoesPrompt(text) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const t = norm(text);
  return t.length > 12 && norm(PROMPT).includes(t);
}

module.exports = { PROMPT, KEYWORDS, echoesPrompt };
