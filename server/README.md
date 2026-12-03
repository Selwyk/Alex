# Servidor de Alex para el HomeLab

Un único contenedor Docker que guarda tus tareas y eventos y los sincroniza entre la app de escritorio
(y, más adelante, el móvil). Es intencionadamente sencillo:

- **SQLite** en un solo fichero (`data/alex.db`): para hacer copia de seguridad basta con copiar la carpeta `data`.
- **Sin dependencias**: Node.js 24 trae SQLite integrado.
- **HTTPS** con certificado autofirmado generado la primera vez (o el tuyo propio en `data/certs/cert.pem` y `key.pem`).
- **Contraseña + segundo factor (TOTP)** con cualquier app de autenticación (Google Authenticator, Aegis, 2FAS…).
  Las contraseñas se guardan con scrypt, cada código TOTP solo vale una vez y tras 5 intentos fallidos se bloquea 15 minutos.
- Pensado para usarse **solo en la red local** por ahora. Para acceder desde fuera, mejor Tailscale o un proxy inverso
  que abrir puertos (lo veremos más adelante).

## Puesta en marcha

```bash
cd server
# edita docker-compose.yml: en ALEX_HOSTNAMES pon la IP o el nombre de tu servidor en la red local
docker compose up -d --build
docker compose logs alex-server        # verás la huella del certificado
docker exec -it -u node alex-server node src/cli.js create-user victor
```

`create-user` pide una contraseña (mínimo 10 caracteres) y muestra una **clave** para añadir en tu app de
autenticación ("introducir clave manualmente"). Guarda bien esa clave.

## Conectar la app de escritorio

En Alex: **Ajustes › Tus datos › Servidor del HomeLab**.

1. Escribe la dirección, por ejemplo `192.168.1.50:8443`, y pulsa **Comprobar**.
2. Compara la **huella** que aparece con la del log del servidor (`docker compose logs alex-server`). Si coinciden, es tu servidor.
3. Usuario, contraseña y el código de 6 dígitos de tu app de autenticación → **Conectar**.

Al conectar por primera vez se suben todos los datos del equipo. Después, Alex sincroniza cada 2 minutos y unos segundos
después de cada cambio. Si no hay conexión sigue funcionando con su copia local y se pone al día al volver.
Si dos dispositivos cambian lo mismo, gana el cambio más reciente.

## Administración

```bash
docker exec -it -u node alex-server node src/cli.js list-users
docker exec -it -u node alex-server node src/cli.js set-password victor   # cierra las sesiones abiertas
docker exec -it -u node alex-server node src/cli.js reset-2fa victor      # nueva clave TOTP (móvil perdido)
docker exec -it -u node alex-server node src/cli.js fingerprint
```

## API

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/health` | Estado (sin sesión) |
| POST | `/api/login` | `{ username, password, code, device }` → `{ token, expiresAt }` |
| POST | `/api/logout` | Cierra la sesión |
| GET | `/api/me` | Usuario y número de tareas y eventos |
| POST | `/api/sync` | `{ cursor, changes: [{ kind, item }] }` → `{ cursor, changes, more, applied }` |

Las sesiones duran 30 días desde el último uso. Todas las rutas salvo `health` y `login` necesitan
`Authorization: Bearer <token>`.

## Desarrollo

```bash
cd server
npm test                      # pruebas (TOTP, login, bloqueo, sincronización)
ALEX_TLS=off npm start        # sin HTTPS, solo para probar en local
```
