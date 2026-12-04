const test = require('node:test');
const assert = require('node:assert/strict');
const ics = require('../src/shared/ics');

const SAMPLE = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:festivo-1',
  'DTSTART;VALUE=DATE:20261225',
  'DTEND;VALUE=DATE:20261226',
  'SUMMARY:Navidad',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:serie-1',
  'DTSTART:20261207T080000',
  'DTEND:20261207T090000',
  'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4',
  'EXDATE:20261209T080000',
  'SUMMARY:Reunión\\, semanal',
  'DESCRIPTION:Línea uno\\nlínea',
  '  dos',
  'BEGIN:VALARM',
  'TRIGGER:-PT10M',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:serie-1',
  'RECURRENCE-ID:20261214T080000',
  'DTSTART:20261214T100000',
  'DTEND:20261214T110000',
  'SUMMARY:Reunión movida',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:cancelado',
  'DTSTART:20261210T100000',
  'STATUS:CANCELLED',
  'SUMMARY:No',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('lee eventos de día completo, series, excepciones y cancelados', () => {
  const evs = ics.parse(SAMPLE);
  assert.equal(evs.length, 3);
  const nav = evs.find((e) => e.uid === 'festivo-1');
  assert.equal(nav.start, '2026-12-25');
  assert.equal(nav.allDay, true);
  const serie = evs.find((e) => e.uid === 'serie-1' && e.recurrence);
  assert.equal(serie.title, 'Reunión, semanal');
  assert.equal(serie.notes, 'Línea uno\nlínea dos');
  assert.deepEqual(serie.recurrence, { freq: 'weekly', interval: 1, byWeekday: [1, 3], count: 4 });
  assert.deepEqual(serie.exdates, ['2026-12-09T08:00', '2026-12-14T08:00']);
  const moved = evs.find((e) => e.title === 'Reunión movida');
  assert.equal(moved.start, '2026-12-14T10:00');
});

test('convierte UTC y zonas horarias a hora local', () => {
  const utc = ics.parseDate('20260715T120000Z');
  const expected = new Date(Date.UTC(2026, 6, 15, 12, 0));
  assert.equal(utc.value, `2026-07-15T${String(expected.getHours()).padStart(2, '0')}:${String(expected.getMinutes()).padStart(2, '0')}`);
  const tz = ics.parseDate('20260715T140000', { TZID: 'Europe/Madrid' }); // 12:00 UTC en verano
  assert.equal(tz.value, utc.value);
  const unknown = ics.parseDate('20260715T140000', { TZID: 'Romance Standard Time' });
  assert.equal(unknown.value, '2026-07-15T14:00');
});

test('importa "el primer lunes" y "el último día" de cada mes', () => {
  const { parse } = require('../src/shared/ics');
  const cal = (rrule) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART;VALUE=DATE:20261207\r\nSUMMARY:X\r\nRRULE:${rrule}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  assert.deepEqual(parse(cal('FREQ=MONTHLY;BYDAY=1MO'))[0].recurrence, { freq: 'monthly', interval: 1, byWeekday: [1], bySetPos: 1 });
  assert.deepEqual(parse(cal('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1'))[0].recurrence, { freq: 'monthly', interval: 1, byWeekday: [5], bySetPos: -1 });
  assert.deepEqual(parse(cal('FREQ=MONTHLY;BYMONTHDAY=-1'))[0].recurrence, { freq: 'monthly', interval: 1, byMonthDay: [-1] });
});
