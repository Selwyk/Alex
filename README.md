# Alex · asistente personal de escritorio

Alex (nombre provisional) es un asistente personal para Windows que vive en tu escritorio como una pequeña mascota.
Te sigue con la mirada, y al pasar el cursor por encima se abre la aplicación, creciendo desde donde esté.
Desde ahí apuntas tareas y citas escribiéndole en español, como a una persona:

> «Alex, recuérdame mañana a las nueve llamar al dentista»
>
> «Alex, pon una reunión el próximo lunes a las ocho, que se repita los lunes durante cuatro semanas»

**Descarga:** el instalador de Windows está en [Releases](https://github.com/Selwyk/Asistente/releases).

![Inicio](docs/img/inicio.png)

## Qué hace esta primera versión

- **Mascota** pequeña y arrastrable a cualquier parte de la pantalla (recuerda su sitio).
  - Opción de estar **siempre encima** de las demás ventanas.
  - Sus **ojos siguen al cursor** y gira ligeramente hacia él para dar sensación de 3D.
  - **Expresiones**: contento, enamorado, sorpresa, guiño, sueño (se duerme si no mueves el ratón), molesto, mareado (si la zarandeas al arrastrarla), curioso, triste, escucha, piensa, aviso y orgulloso.
  - Clic derecho: menú rápido. También tiene icono en la bandeja del sistema.
- **Panel** que crece desde la mascota, con menú a la izquierda: Inicio, Tareas, Calendario y huecos para los próximos módulos (Hábitos, Notas, Enfoque).
  - **Inicio**: resumen del día (tareas pendientes y vencidas, eventos de hoy, próximo aviso) y agenda de los próximos días.
  - **Tareas**: pendientes agrupadas (vencidas, hoy, mañana, esta semana…), completadas, alta rápida, edición y **tareas periódicas** (cada día, días laborables, ciertos días de la semana, cada N semanas, el día X o el último día de cada mes, el primer/último lunes del mes, cada año). Al completarla pasa a la siguiente fecha; si iba atrasada, salta a la próxima a partir de mañana; y se puede «saltar esta vez». Pestaña *Periódicas* para verlas todas.
  - **Calendario**: vista mensual, lista del día, eventos de día completo o con hora, repeticiones (diaria, semanal con días concretos, laborables, mensual, anual; hasta una fecha o un número de veces).
  - **Calendarios externos de solo lectura**: suscripción por enlace iCal/ICS (Google Calendar, Outlook, festivos…), cada uno con su color.
- **Órdenes en lenguaje natural** en español, sin servicios externos: fechas («mañana», «pasado mañana», «el próximo lunes», «el 15 de diciembre», «dentro de 20 minutos»), horas («a las nueve y media de la tarde», «de 10 a 11:30»), repeticiones («todos los días», «cada martes y jueves», «de lunes a viernes», «todos los días laborables», «todas las mañanas», «los lunes cada dos semanas», «el último día de cada mes», «el primer lunes de cada mes», «tarea diaria: …», «durante cuatro semanas», «3 veces», «hasta el 31 de enero»). Mientras escribes ves cómo lo ha entendido, y siempre puedes **deshacer**.
- **Avisos**: notificación de Windows, alarma sonora y la mascota en modo aviso. Se pueden marcar como hechos, posponer 10 minutos o descartar.
- **Temas de color** (Lima, Océano, Atardecer, Lavanda, Chicle, Claro) y temas personalizados.
- **Atajos**: `Ctrl+Alt+A` abre o cierra Alex desde cualquier sitio · `Ctrl+K` va a la caja de órdenes · `Ctrl+1/2/3` cambia de módulo · `Esc` cierra.

| Calendario | Tareas | Ajustes |
| --- | --- | --- |
| ![Calendario](docs/img/calendario.png) | ![Tareas](docs/img/tareas.png) | ![Ajustes](docs/img/ajustes.png) |

![Expresiones de Alex](docs/img/expresiones.png)

## Tus datos

Alex es la **fuente de verdad** de tus tareas y tu calendario. Todo se guarda en tu equipo, en
`%APPDATA%\Alex\alex-data.json` (Ajustes › Tus datos › Abrir carpeta). Puedes exportar una copia cuando quieras.

Al instalar eliges dónde quieres tus datos:

- **Solo en este dispositivo**: lo más privado. Alex no se conecta a ningún servidor. Es también el modo de la versión
  portable.
- **Sincronizar con mi servidor**: tus datos se sincronizan con **tu propio servidor en el HomeLab** (carpeta
  [`server/`](server/README.md)), un contenedor Docker con SQLite, HTTPS y acceso con contraseña + segundo factor (TOTP).
  Al abrir Alex por primera vez te lleva a Ajustes para conectarlo.

Se puede cambiar cuando quieras en **Ajustes › Tus datos**. Si empezaste con «solo este dispositivo» y más adelante
montas el servidor, pulsa *Sincronizar con mi servidor* y conecta: Alex sube todos tus datos tal como están (si el
servidor ya tenía datos de otro equipo, se juntan y, en lo que se haya cambiado en los dos sitios, gana el cambio más
reciente). Alex guarda siempre una copia local, así que funciona aunque el servidor esté apagado.

## Recibir tareas y eventos de otras apps

Otras apps (atajos del móvil, Home Assistant, n8n, un script…) pueden **enviar tareas y eventos** a Alex con una simple
petición `POST` a una dirección, en **JSON** o en **iCal** (`.ics`, con `VEVENT` y `VTODO`). La dirección, el token y
ejemplos listos para copiar están en **Ajustes › Recibir de otras apps**.

- **Con servidor**: la dirección es la de tu servidor (`https://…:8443/api/inbox` y `/api/inbox/ics`). Funciona aunque
  el PC esté apagado y lo recibido llega a todos tus dispositivos al sincronizar. Pulsa *Crear dirección y token*.
- **Solo este dispositivo**: Alex puede abrir una dirección en el propio PC. Viene **desactivado**; al activarlo eliges
  si llega solo desde este PC (por defecto) o desde tu red de casa, y solo funciona mientras Alex está abierto.

El token va en la cabecera `Authorization: Bearer …` o al final de la dirección con `?token=…`, solo sirve para añadir
(no permite leer nada) y se puede cambiar o desactivar cuando quieras.

```bash
curl -X POST "https://192.168.1.50:8443/api/inbox" -k -H "Authorization: Bearer TU_TOKEN" \
  -H "Content-Type: application/json" -d '{"title":"Llamar al dentista","due":"2026-12-10T09:00"}'
curl -X POST "https://192.168.1.50:8443/api/inbox/ics?token=TU_TOKEN" -k --data-binary @evento.ics
```

Campos: tarea `title`, `due`, `notes`, `remind`; evento `title`, `start`, `end`, `allDay`, `location`, `notes`
(lo que lleva `start` es un evento). Repeticiones con `rrule` (`"FREQ=WEEKLY;BYDAY=MO"`). Fechas `2026-12-10`,
`2026-12-10T09:00` o con zona (`…Z`, `…+01:00`). Se pueden enviar varios en una lista `[ … ]`. Si incluyes `uid` (o el
UID del `.ics`), volver a enviarlo actualiza el mismo elemento en vez de duplicarlo.

Para instalar sin preguntas: `Alex-Setup.exe /S` (solo este dispositivo) o `Alex-Setup.exe /S /DATAMODE=sync`. Añade
`/AI=1` y `/VOICE=1` para que descargue también la IA y la voz.

## Instalar y probar

Necesitas [Node.js](https://nodejs.org) 20 o superior.

```bash
npm install
npm start          # arranca Alex (la mascota aparece arriba en el centro)
npm run start:open # arranca con el panel ya abierto
npm test           # pruebas del intérprete de órdenes, repeticiones, iCal y almacenamiento
npm run dist       # crea el instalador y la versión portable para Windows en dist/
```

Cada cambio en GitHub ejecuta las pruebas y genera el instalador de Windows; se descarga desde la pestaña
**Actions** del repositorio (artefacto `Alex-windows`). Al publicar una release (etiqueta `vX.Y.Z`, igual que la versión
de `package.json`), el instalador y la versión portable se adjuntan solos a la release.

## Tecnología

**Electron** (JavaScript, HTML y CSS, sin frameworks). Se eligió frente a Tauri porque:

- La mascota necesita una ventana transparente, sin marco y siempre encima, y leer la posición del cursor en toda la pantalla: Electron lo da de serie y funciona igual en todos los equipos con Windows (Tauri depende de WebView2 y requiere Rust para compilar).
- Todo el proyecto queda en un único lenguaje, lo que facilita ir añadiendo módulos.
- A cambio ocupa más (el instalador ronda los 90 MB), algo asumible para una aplicación de escritorio.

Estructura:

```
src/
  main/        proceso principal: ventanas, bandeja, avisos, almacenamiento, sincronización, calendarios externos, voz
  preload/     puente seguro entre las ventanas y el proceso principal
  renderer/
    mascot/    ventana de la mascota
    panel/     aplicación (vistas de Inicio, Tareas, Calendario y Ajustes)
    common/    cara de Alex y sus expresiones, temas, iconos
  shared/      intérprete de órdenes, repeticiones, fechas e iCal (con pruebas en test/)
server/        servidor Docker para el HomeLab (API + SQLite, contraseña + TOTP)
```

### Añadir una expresión nueva a la mascota

En `src/renderer/common/alex-face.js` se añade el nombre a `EXPRESSIONS`, y en `alex-face.css` sus reglas
`.expr-<nombre>` indicando qué piezas se ven (ojos, arcos, corazones, decoraciones…).

### Añadir un canal de avisos

Los avisos (`src/main/alerts.js`) se envían por canales. Hoy solo existe el de escritorio; un canal nuevo
(Telegram, WhatsApp, Gmail, alarma del móvil…) es un objeto `{ id, name, enabled(), send(alerta) }` que se registra con
`alerts.registerChannel(...)`.

## Inteligencia local y voz

Alex entiende las órdenes con un **intérprete por reglas** (instantáneo, sin nada instalado). Para las frases que no
entiende bien puede usar un **modelo de lenguaje pequeño en tu propio PC** con [llama.cpp](https://github.com/ggml-org/llama.cpp),
y para la voz usa [Whisper](https://github.com/ggml-org/whisper.cpp) también en local. Nada sale de tu ordenador.

El instalador pregunta si quieres la IA y la voz (vienen marcadas); si las eliges, Alex las descarga la primera vez que
lo abres y te enseña el progreso en Ajustes. También se activan en cualquier momento en **Ajustes › Inteligencia local**, donde cada parte tiene su botón *Instalar* (descarga el motor desde las
versiones oficiales de GitHub y el modelo desde Hugging Face a `%APPDATA%\Alex\ai`):

| Parte | Modelo | Tamaño aprox. |
|---|---|---|
| Entender órdenes (rápido) | Qwen2.5 0.5B Instruct Q4_K_M | ~400 MB |
| Entender órdenes (equilibrado, por defecto) | Qwen2.5 1.5B Instruct Q4_K_M | ~1 GB |
| Voz (base) | Whisper base | ~150 MB |
| Voz (small, por defecto) | Whisper small | ~470 MB |

- **Cuándo se usa la IA**: «Cuando haga falta» (solo si las reglas no están seguras) o «Siempre».
- Los motores se arrancan al usarlos en `127.0.0.1` y se paran tras 10 minutos sin uso, así no gastan memoria.
- La voz graba con el botón del micro y para sola cuando dejas de hablar. Funciona en CPU, sin tarjeta gráfica.
- Si prefieres, puedes copiar a mano los ficheros (`llama-server.exe`, `whisper-server.exe`, los `.gguf`/`.bin`) en esa
  carpeta; el botón *Abrir carpeta* te lleva a ella.
- Sigue disponible el reconocedor de Windows como alternativa (peor calidad en español), y siempre puedes dictar con
  **Win + H** en la caja de texto.

## Próximos pasos

1. Acceso desde el móvil al servidor del HomeLab y acceso desde fuera de casa (Tailscale o proxy inverso).
2. **Módulo de avisos** con canales externos (Telegram, WhatsApp, Gmail, alarma del móvil).
3. Nuevos módulos: Hábitos, Notas, Enfoque. Más expresiones de la mascota.

## Licencia

[MIT](LICENSE)
