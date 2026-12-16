// Se ejecuta antes de `npm test` (pretest): si faltan dependencias, las instala.
// Así las pruebas no fallan con "Cannot find module" en un clon recién hecho.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const needed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
const missing = needed.filter((n) => !fs.existsSync(path.join(root, 'node_modules', n, 'package.json')));

if (missing.length === 0) process.exit(0);

console.log(`Faltan dependencias (${missing.join(', ')}). Ejecutando npm install...`);
// Para las pruebas no hace falta el binario de Electron: se omite la descarga.
const env = { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '1' };
const r = spawnSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], {
  cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32',
});
if (r.status !== 0) {
  console.error('\nNo se pudo ejecutar npm install. Ejecútalo a mano en la carpeta del proyecto y vuelve a lanzar npm test.');
  process.exit(1);
}
