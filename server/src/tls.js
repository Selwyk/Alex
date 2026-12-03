/* Certificado HTTPS: usa el tuyo si lo pones en data/certs, o crea uno autofirmado la primera vez. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function ensureCert(dir, hostnames) {
  const cert = path.join(dir, 'cert.pem');
  const key = path.join(dir, 'key.pem');
  if (!fs.existsSync(cert) || !fs.existsSync(key)) {
    fs.mkdirSync(dir, { recursive: true });
    const san = hostnames.map((h) => (/^\d+\.\d+\.\d+\.\d+$/.test(h) ? `IP:${h}` : `DNS:${h}`)).join(',');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
      '-keyout', key, '-out', cert, '-days', '3650', '-subj', '/CN=Alex HomeLab',
      '-addext', `subjectAltName=${san || 'DNS:localhost'}`,
    ], { stdio: 'ignore' });
    fs.chmodSync(key, 0o600);
  }
  const pem = fs.readFileSync(cert);
  return { cert: pem, key: fs.readFileSync(key), fingerprint: new crypto.X509Certificate(pem).fingerprint256 };
}

module.exports = { ensureCert };
