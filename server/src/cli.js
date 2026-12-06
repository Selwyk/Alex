/*
 * Administración desde la consola del contenedor:
 *   node src/cli.js create-user <usuario>      crea usuario (pide contraseña) y muestra la clave TOTP
 *   node src/cli.js reset-2fa <usuario>        genera una clave TOTP nueva y cierra sus sesiones
 *   node src/cli.js set-password <usuario>     cambia la contraseña y cierra sus sesiones
 *   node src/cli.js list-users
 *   node src/cli.js delete-user <usuario>      ¡borra también sus datos!
 *   node src/cli.js fingerprint                huella del certificado HTTPS
 *   node src/cli.js inbox-token <usuario>      crea (o renueva) el token del buzón para otras apps
 *   node src/cli.js inbox-revoke <usuario>     anula el token del buzón
 */
const readline = require('readline');
const config = require('./config');
const store = require('./db');
const { Auth, hashPassword } = require('./auth');
const totp = require('./totp');
const { ensureCert } = require('./tls');

function askHidden(question) {
  if (process.env.ALEX_PASSWORD) return Promise.resolve(process.env.ALEX_PASSWORD);
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

async function askNewPassword() {
  const a = await askHidden('Contraseña (mín. 10 caracteres): ');
  if (process.env.ALEX_PASSWORD) return a;
  const b = await askHidden('Repite la contraseña: ');
  if (a !== b) throw new Error('Las contraseñas no coinciden');
  return a;
}

function showTotp(username, secret) {
  console.log('\nSegundo factor: añade esta cuenta en tu app de autenticación (Google Authenticator, Aegis, 2FAS…)');
  console.log('eligiendo "introducir clave manualmente":\n');
  console.log(`  Cuenta: Alex (${username})`);
  console.log(`  Clave:  ${secret.match(/.{1,4}/g).join(' ')}`);
  console.log('  Tipo:   basada en el tiempo, 6 dígitos\n');
  console.log(`O usa este enlace en un generador de QR de confianza:\n  ${totp.otpauthUri(secret, username)}\n`);
}

async function main() {
  const [cmd, name] = process.argv.slice(2);
  const db = store.open(config.dbFile);
  const auth = new Auth(db);
  const user = name ? db.q.userByName.get(name) : null;
  const need = () => { if (!user) throw new Error(`No existe el usuario ${name || ''}`); };
  switch (cmd) {
    case 'create-user': {
      if (!name) throw new Error('Uso: create-user <usuario>');
      const pass = await askNewPassword();
      const r = auth.createUser(name, pass);
      console.log(`Usuario ${name} creado.`);
      showTotp(name, r.secret);
      break;
    }
    case 'reset-2fa': {
      need();
      const secret = totp.generateSecret();
      db.q.updateTotp.run(secret, user.id);
      db.q.deleteUserSessions.run(user.id);
      showTotp(user.username, secret);
      break;
    }
    case 'set-password': {
      need();
      const pass = await askNewPassword();
      if (pass.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres');
      db.q.updatePass.run(hashPassword(pass), user.id);
      db.q.deleteUserSessions.run(user.id);
      console.log('Contraseña cambiada. Las sesiones abiertas se han cerrado.');
      break;
    }
    case 'list-users':
      db.q.listUsers.all().forEach((u) => console.log(`${u.id}\t${u.username}\t${u.created_at}`));
      break;
    case 'delete-user':
      need();
      db.q.deleteUser.run(user.username);
      console.log(`Usuario ${user.username} y sus datos eliminados.`);
      break;
    case 'fingerprint':
      console.log(ensureCert(config.certDir, config.hostnames).fingerprint);
      break;
    case 'inbox-token':
      need();
      console.log('Token del buzón (el anterior deja de funcionar):\n');
      console.log(`  ${auth.createInboxToken(user.id)}\n`);
      console.log('Envía tareas y eventos con POST a https://<tu-servidor>:8443/api/inbox (JSON) o /api/inbox/ics (iCal)');
      console.log('con la cabecera "Authorization: Bearer <token>" o añadiendo ?token=<token> a la dirección.');
      break;
    case 'inbox-revoke':
      need();
      db.q.deleteInboxToken.run(user.id);
      console.log('Token del buzón anulado.');
      break;
    default:
      console.log('Órdenes: create-user, reset-2fa, set-password, list-users, delete-user, fingerprint, inbox-token, inbox-revoke');
  }
  db.close();
}

main().catch((err) => { console.error(`Error: ${err.message}`); process.exit(1); });
