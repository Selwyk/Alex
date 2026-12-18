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

## Puesta en marcha (construyendo la imagen)

```bash
cd server
# edita docker-compose.yml: en ALEX_HOSTNAMES pon la IP o el nombre de tu servidor en la red local
docker compose up -d --build
docker compose logs alex-server        # verás la huella del certificado
```

Después **crea tu usuario desde la app** (ver [Primer usuario](#primer-usuario-desde-la-app)) o, si prefieres la consola:

```bash
docker exec -it -u node alex-server node src/cli.js create-user victor
```

`create-user` pide una contraseña (mínimo 10 caracteres) y muestra una **clave** para añadir en tu app de
autenticación ("introducir clave manualmente"). Guarda bien esa clave.

## Instalar con Dockge (imagen publicada)

No hace falta clonar el repositorio ni construir nada: la imagen `ghcr.io/selwyk/alex-server` se publica sola desde
GitHub Actions (`latest` es la última de `main`; cada release añade su versión, p. ej. `0.4.2`). Sirve para `amd64` y `arm64`.

1. En Dockge: **+ Compose**, nombre de la pila `alex-server` y pega [`docker-compose.dockge.yml`](docker-compose.dockge.yml).
2. Cambia `ALEX_HOSTNAMES` por la IP o nombre del HomeLab (van en el certificado HTTPS) y pulsa **Deploy**.
3. Los datos quedan en `./data` dentro de la carpeta de la pila de Dockge (normalmente `/opt/stacks/alex-server/data`).
4. Huella del certificado: pestaña de logs de la pila, o `docker logs alex-server`.
5. Crear el usuario: no hace falta tocar el servidor. Conecta desde la app de escritorio y créalo allí (ver [Primer usuario](#primer-usuario-desde-la-app)).

Para actualizar: en Dockge, **Update** (descarga la última imagen y reinicia). Si el paquete en GHCR es privado, haz
antes `docker login ghcr.io` en el HomeLab con un token de GitHub con permiso `read:packages`.

## Primer usuario desde la app

Si el servidor todavía no tiene ningún usuario, la app te deja crearlo sin usar la línea de comandos:

1. En Alex: **Ajustes › Tus datos › Servidor del HomeLab**, escribe la dirección y pulsa **Comprobar**.
2. Compara la **huella** con la del log del servidor. Es importante: mientras no haya usuario, quien llegue primero a
   la dirección puede crear el primero, así que conviene hacerlo nada más desplegar y solo en tu red local.
3. Elige usuario y contraseña (mínimo 10 caracteres). Alex te muestra un **QR** (y la clave escrita) para tu app de autenticación.
4. Escribe el código de 6 dígitos que te dé el autenticador. El servidor crea el usuario solo si el código es correcto y
   abre la sesión, así que la cuenta nunca queda con una clave que no hayas podido añadir.

En cuanto existe un usuario, el registro desde fuera queda **cerrado** (`409`). Más usuarios, cambios de contraseña
o claves nuevas siguen haciéndose con la consola (`cli.js`, abajo).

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
docker exec -it -u node alex-server node src/cli.js inbox-token victor    # token del buzón para otras apps
docker exec -it -u node alex-server node src/cli.js inbox-revoke victor
```

## API

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/health` | Estado (sin sesión) |
| POST | `/api/setup/start` | Solo sin usuarios: `{ username, password }` → `{ setupId, secret, uri }` (nada se guarda aún) |
| POST | `/api/setup/finish` | `{ setupId, code, device }` → crea el primer usuario y devuelve `{ token }`; después responde `409` |
| POST | `/api/login` | `{ username, password, code, device }` → `{ token, expiresAt }` |
| POST | `/api/logout` | Cierra la sesión |
| GET | `/api/me` | Usuario y número de tareas y eventos |
| POST | `/api/sync` | `{ cursor, changes: [{ kind, item }] }` → `{ cursor, changes, more, applied }` |
| GET / POST / DELETE | `/api/inbox/token` | Ver, crear (o renovar) y anular el token del buzón |
| POST | `/api/inbox` | **Buzón para otras apps**: JSON o iCal → crea tareas y eventos |
| POST | `/api/inbox/ics` | Igual, pero siempre iCal (`.ics`) |

Las sesiones duran 30 días desde el último uso. Todas las rutas salvo `health`, `login`, `setup` y el buzón necesitan
`Authorization: Bearer <token de sesión>`.

### Buzón para otras apps

El buzón usa **su propio token** (`alex_…`), que se crea desde la app (Ajustes › Recibir de otras apps) o con
`cli.js inbox-token`. Solo sirve para añadir: no abre el resto de la API. Va en `Authorization: Bearer alex_…` o en la
dirección con `?token=alex_…`, para apps que solo admiten una URL. Tras 5 tokens erróneos desde la misma IP se bloquea
15 minutos. Lo recibido se guarda como un cambio más y llega a todos los dispositivos al sincronizar. El formato
aceptado está en [`src/shared/inbox.js`](src/shared/inbox.js) y en el README principal.

`src/shared/` es una copia de los módulos de la app (`../src/shared/`), para que el contenedor se construya solo con esta
carpeta. Si cambias alguno, cópialo aquí (una prueba avisa si no coinciden).

## Desarrollo

```bash
cd server
npm test                      # pruebas (TOTP, login, bloqueo, sincronización, buzón)
ALEX_TLS=off npm start        # sin HTTPS, solo para probar en local
```
