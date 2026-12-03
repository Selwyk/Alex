/*
 * Avisos de Alex.
 *
 * Un aviso ({ key, kind, itemId, title, body, at }) se envía por todos los "canales" activos.
 * En esta versión solo hay un canal: el escritorio (notificación de Windows + alarma + mascota).
 * Más adelante se registrarán otros canales (Telegram, WhatsApp, Gmail, alarma del móvil…)
 * con la misma forma: { id, name, enabled(): bool, send(alert): Promise|void, clear?(key) }.
 *
 * Los avisos activos quedan pendientes hasta que se marcan como hechos, se posponen o se descartan.
 * Los pospuestos se guardan en el almacén para no perderlos si se cierra Alex.
 */
const { EventEmitter } = require('events');

const SNOOZE_MIN = 10;

class Alerts extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.channels = new Map();
    this.active = [];
    if (!Array.isArray(this.store.data.meta.snoozed)) this.store.data.meta.snoozed = [];
  }

  registerChannel(channel) {
    this.channels.set(channel.id, channel);
  }

  list() {
    return this.active.slice();
  }

  fire(alert) {
    const a = { ...alert, at: alert.at || new Date().toISOString() };
    this.active = this.active.filter((x) => x.key !== a.key).concat(a);
    for (const ch of this.channels.values()) {
      try {
        if (!ch.enabled || ch.enabled()) Promise.resolve(ch.send(a)).catch((err) => this.emit('error', ch.id, err));
      } catch (err) { this.emit('error', ch.id, err); }
    }
    this.emit('change', this.list());
  }

  /** action: 'done' | 'snooze' | 'dismiss' */
  resolve(key, action, minutes = SNOOZE_MIN) {
    const a = this.active.find((x) => x.key === key);
    if (!a) return null;
    this.active = this.active.filter((x) => x.key !== key);
    for (const ch of this.channels.values()) if (ch.clear) ch.clear(key);
    if (action === 'snooze') {
      const until = new Date(Date.now() + minutes * 60000).toISOString();
      this.store.data.meta.snoozed = this.store.data.meta.snoozed.filter((s) => s.alert.key !== key).concat({ until, alert: a });
      this.store.save();
    }
    this.emit('change', this.list());
    return a;
  }

  /** Vuelve a lanzar los avisos pospuestos cuya hora ha llegado. */
  tick(now = new Date()) {
    const due = this.store.data.meta.snoozed.filter((s) => new Date(s.until) <= now);
    if (!due.length) return;
    this.store.data.meta.snoozed = this.store.data.meta.snoozed.filter((s) => new Date(s.until) > now);
    this.store.save();
    for (const s of due) this.fire({ ...s.alert, snoozed: true, at: null });
  }
}

module.exports = { Alerts, SNOOZE_MIN };
