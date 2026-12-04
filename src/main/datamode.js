/*
 * Modo de datos: «solo este dispositivo» o «sincronizar con mi servidor».
 *
 * El instalador guarda la elección (y si quieres la IA y la voz) en `alex-install.json`, junto al ejecutable. La app la lee
 * solo la primera vez que arranca (cuando el ajuste aún no existe); después manda el ajuste,
 * que se puede cambiar cuando se quiera en Ajustes › Tus datos.
 */
const fs = require('fs');
const path = require('path');

const INSTALL_FILE = 'alex-install.json';

/** Lo elegido en el instalador: { dataMode: 'local'|'sync'|null, ai: bool, voice: bool }. */
function readInstallFile(file) {
  let j = {};
  try { j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) || {}; } catch (_) { /* sin instalador */ }
  return {
    dataMode: j.dataMode === 'sync' || j.dataMode === 'local' ? j.dataMode : null,
    ai: j.ai === true,
    voice: j.voice === true,
  };
}

function readInstallChoice(file) { return readInstallFile(file).dataMode; }

/**
 * Devuelve el modo inicial o null si ya estaba decidido.
 * - Quien ya sincronizaba (versiones anteriores) sigue en 'sync'.
 * - Si no, lo que se eligió al instalar; sin instalador (versión portable) 'local'.
 */
function initialMode(settings, installFile) {
  if (settings.dataMode === 'local' || settings.dataMode === 'sync') return null;
  if (settings.sync && settings.sync.enabled) return 'sync';
  return readInstallChoice(installFile) || 'local';
}

function defaultInstallFile(execPath) {
  return process.env.ALEX_INSTALL_FILE || path.join(path.dirname(execPath), INSTALL_FILE);
}

module.exports = { initialMode, readInstallFile, readInstallChoice, defaultInstallFile, INSTALL_FILE };
