const path = require('path');

const DATA = process.env.ALEX_DATA_DIR || path.join(__dirname, '..', 'data');

module.exports = {
  dataDir: DATA,
  dbFile: process.env.ALEX_DB || path.join(DATA, 'alex.db'),
  certDir: process.env.ALEX_CERT_DIR || path.join(DATA, 'certs'),
  port: parseInt(process.env.ALEX_PORT || '8443', 10),
  host: process.env.ALEX_HOST || '0.0.0.0',
  tls: (process.env.ALEX_TLS || 'on') !== 'off',
  // nombres o IPs con los que se llegará al servidor (para el certificado autofirmado)
  hostnames: (process.env.ALEX_HOSTNAMES || 'localhost').split(',').map((s) => s.trim()).filter(Boolean),
};
