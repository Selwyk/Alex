const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { initialMode, readInstallChoice, readInstallFile } = require('../src/main/datamode');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alex-mode-'));
const file = (name, content) => { const p = path.join(tmp, name); fs.writeFileSync(p, content); return p; };

test('lee la elección del instalador (con o sin BOM)', () => {
  assert.strictEqual(readInstallChoice(file('a.json', '{"dataMode":"sync"}')), 'sync');
  assert.strictEqual(readInstallChoice(file('b.json', '﻿{"dataMode":"local"}')), 'local');
  assert.strictEqual(readInstallChoice(file('c.json', '{"dataMode":"otra"}')), null);
  assert.strictEqual(readInstallChoice(path.join(tmp, 'no-existe.json')), null);
});

test('modo inicial: instalador, portable y quien ya sincronizaba', () => {
  const sync = file('s.json', '{"dataMode":"sync"}');
  const none = path.join(tmp, 'nada.json');
  assert.strictEqual(initialMode({ dataMode: null, sync: { enabled: false } }, sync), 'sync');
  assert.strictEqual(initialMode({ dataMode: null, sync: { enabled: false } }, none), 'local');
  assert.strictEqual(initialMode({ dataMode: null, sync: { enabled: true } }, none), 'sync');
  // ya decidido: no se toca aunque el fichero diga otra cosa
  assert.strictEqual(initialMode({ dataMode: 'local', sync: { enabled: false } }, sync), null);
});

test('lee si se pidió la IA y la voz al instalar', () => {
  assert.deepStrictEqual(readInstallFile(file('d.json', '{"dataMode":"local","ai":true,"voice":false}')), { dataMode: 'local', ai: true, voice: false });
  // instalador anterior (sin esas opciones) o versión portable
  assert.deepStrictEqual(readInstallFile(file('e.json', '{"dataMode":"sync"}')), { dataMode: 'sync', ai: false, voice: false });
  assert.deepStrictEqual(readInstallFile(path.join(tmp, 'no-existe.json')), { dataMode: null, ai: false, voice: false });
});
