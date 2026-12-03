# Alex · asistente personal de escritorio

Alex (nombre provisional) es un asistente personal para Windows que vive en tu escritorio como una pequeña mascota.
Te sigue con la mirada, y al pasar el cursor por encima se abre la aplicación, creciendo desde donde esté.
Desde ahí apuntas tareas y citas escribiéndole en español, como a una persona:

> «Alex, recuérdame mañana a las nueve llamar al dentista»
>
> «Alex, pon una reunión el próximo lunes a las ocho, que se repita los lunes durante cuatro semanas»

![Inicio](docs/img/inicio.png)

## Qué hace esta primera versión

- **Mascota** pequeña y arrastrable a cualquier parte de la pantalla (recuerda su sitio).
  - Opción de estar **siempre encima** de las demás ventanas.
  - Sus **ojos siguen al cursor** y gira ligeramente hacia él para dar sensación de 3D.
  - **Expresiones**: contento, enamorado, sorpresa, guiño, sueño (se duerme si no mueves el ratón), molesto, mareado (si la zarandeas al arrastrarla), curioso, triste, escucha, piensa, aviso y orgulloso.
  - Clic derecho: menú rápido. También tiene icono en la bandeja del sistema.
- **Panel** que crece desde la mascota, con menú a la izquierda: Inicio, Tareas, Calendario y huecos para los próximos módulos (Hábitos, Notas, Enfoque).
  - **Inicio**: resumen del día (tareas pendientes y vencidas, eventos de hoy, próximo aviso) y agenda de los próximos días.
  - **Tareas**: pendientes agrupadas (vencidas, hoy, mañana, esta semana…), completadas, alta rápida, edición, repeticiones.
  - **Calendario**: vista mensual, lista del día, eventos de día completo o con hora, repeticiones (diaria, semanal con días concretos, laborables, mensual, anual; hasta una fecha o un número de veces).
  - **Calendarios externos de solo lectura**: suscripción por enlace iCal/ICS (Google Calendar, Outlook, festivos…), cada uno con su color.
- **Órdenes en lenguaje natural** en español, sin servicios externos: fechas («mañana», «pasado mañana», «el próximo lunes», «el 15 de diciembre», «dentro de 20 minutos»), horas («a las nueve y media de la tarde», «de 10 a 11:30»), repeticiones («todos los días», «cada martes y jueves», «de lunes a viernes», «durante cuatro semanas», «3 veces», «hasta el 31 de enero»). Mientras escribes ves cómo lo ha entendido, y siempre puedes **deshacer**.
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

El formato está pensado para sincronizar más adelante con un servidor propio: cada registro tiene un identificador único,
fecha de creación y de último cambio, y los borrados se marcan en lugar de eliminarse.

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
**Actions** del repositorio (artefacto `Alex-windows`).

## Tecnología

**Electron** (JavaScript, HTML y CSS, sin frameworks). Se eligió frente a Tauri porque:

- La mascota necesita una ventana transparente, sin marco y siempre encima, y leer la posición del cursor en toda la pantalla: Electron lo da de serie y funciona igual en todos los equipos con Windows (Tauri depende de WebView2 y requiere Rust para compilar).
- Todo el proyecto queda en un único lenguaje, lo que facilita ir añadiendo módulos.
- A cambio ocupa más (el instalador ronda los 90 MB), algo asumible para una aplicación de escritorio.

Estructura:

```
src/
  main/        proceso principal: ventanas, bandeja, avisos, almacenamiento, calendarios externos, voz
  preload/     puente seguro entre las ventanas y el proceso principal
  renderer/
    mascot/    ventana de la mascota
    panel/     aplicación (vistas de Inicio, Tareas, Calendario y Ajustes)
    common/    cara de Alex y sus expresiones, temas, iconos
  shared/      intérprete de órdenes, repeticiones, fechas e iCal (con pruebas en test/)
```

### Añadir una expresión nueva a la mascota

En `src/renderer/common/alex-face.js` se añade el nombre a `EXPRESSIONS`, y en `alex-face.css` sus reglas
`.expr-<nombre>` indicando qué piezas se ven (ojos, arcos, corazones, decoraciones…).

### Añadir un canal de avisos

Los avisos (`src/main/alerts.js`) se envían por canales. Hoy solo existe el de escritorio; un canal nuevo
(Telegram, WhatsApp, Gmail, alarma del móvil…) es un objeto `{ id, name, enabled(), send(alerta) }` que se registra con
`alerts.registerChannel(...)`.

## Voz

La entrada por voz está **desactivada por defecto** (Ajustes › General › Entrada por voz, experimental). Usa el
reconocedor que trae Windows, sin conexión, pero su calidad en español es limitada. Si no tienes instalado el
reconocimiento de voz en español, puedes dictar con **Win + H** directamente en la caja de texto.

## Próximos pasos

1. **Servidor para el HomeLab**: un contenedor Docker sencillo (API pequeña + SQLite) que será la fuente de verdad compartida,
   con acceso por contraseña y segundo factor (TOTP), de momento solo en la red local. La app de escritorio guardará copia
   local y sincronizará, para seguir funcionando sin conexión. Así se podrá usar también desde el móvil.
2. **Inteligencia local**: un modelo de lenguaje pequeño en el propio PC (llama.cpp) para las órdenes que el intérprete por
   reglas no entienda bien, y voz con Whisper local, que entiende mucho mejor el español.
3. **Módulo de avisos** con canales externos y nuevos módulos: Hábitos, Notas, Enfoque.

## Licencia

[MIT](LICENSE)
