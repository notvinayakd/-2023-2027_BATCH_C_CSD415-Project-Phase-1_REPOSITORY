// Seven sample shipments, one for almost every status, so that no screen starts empty.

const S = 'sender-01';
const A = 'staff-01';
const B = 'staff-02';

const SAMPLES = [
  { no: 'TRK-10001', doc: 'AWB-DEMO-4471', to: ['Sample Trading BV', '12 Example Quay', 'Rotterdam', 'Netherlands'],
    packages: 12, weight: 184.5, contents: 'Black pepper, whole', events: [
      ['Booked', S, '2026-12-14T09:12:00Z'], ['Picked up', A, '2026-12-15T04:40:00Z'],
      ['In transit', A, '2026-12-15T11:25:00Z'], ['Out for delivery', B, '2026-12-22T07:05:00Z'],
      ['Delivered', B, '2026-12-22T11:48:00Z']] },
  { no: 'TRK-10002', doc: 'AWB-DEMO-4483', to: ['Muster Import GmbH', '8 Beispielweg', 'Hamburg', 'Germany'],
    packages: 5, weight: 68, contents: 'Green cardamom', events: [
      ['Booked', S, '2026-12-16T08:05:00Z'], ['Picked up', A, '2026-12-17T05:10:00Z'],
      ['In transit', A, '2026-12-17T13:30:00Z'], ['Out for delivery', B, '2026-12-23T06:50:00Z']] },
  { no: 'TRK-10003', doc: 'AWB-DEMO-4486', to: ['Voorbeeld NV', '3 Demo Street', 'Antwerp', 'Belgium'],
    packages: 2, weight: 21, contents: 'Dried ginger', events: [
      ['Booked', S, '2026-12-16T09:20:00Z'], ['Cancelled', S, '2026-12-16T13:44:00Z']] },
  { no: 'TRK-10004', doc: 'AWB-DEMO-4498', to: ['Example Foods Ltd', '1 Sample Street', 'Felixstowe', 'United Kingdom'],
    packages: 3, weight: 42, contents: 'Ground cardamom, vacuum packed', events: [
      ['Booked', S, '2026-12-22T09:02:00Z']] },
  { no: 'TRK-10005', doc: 'AWB-DEMO-4490', to: ['Sample Trading BV', '12 Example Quay', 'Rotterdam', 'Netherlands'],
    packages: 8, weight: 120.75, contents: 'Nutmeg and mace', events: [
      ['Booked', S, '2026-12-19T07:45:00Z'], ['Picked up', A, '2026-12-20T05:30:00Z'],
      ['In transit', A, '2026-12-20T12:15:00Z']] },
  { no: 'TRK-10006', doc: 'AWB-DEMO-4495', to: ['Demo General Trading', '40 Sample Road', 'Dubai', 'UAE'],
    packages: 1, weight: 9.5, contents: 'Cinnamon quills', events: [
      ['Booked', S, '2026-12-21T10:10:00Z'], ['Picked up', B, '2026-12-22T10:30:00Z']] },
  { no: 'TRK-10007', doc: 'AWB-DEMO-4479', to: ['Example Spices Pte Ltd', '21 Demo Avenue', 'Singapore', 'Singapore'],
    packages: 4, weight: 55, contents: 'Turmeric powder', events: [
      ['Booked', S, '2026-12-17T06:30:00Z'], ['Picked up', A, '2026-12-18T04:55:00Z'],
      ['In transit', A, '2026-12-18T14:00:00Z'], ['Out for delivery', B, '2026-12-22T08:10:00Z'],
      ['Delivery failed', B, '2026-12-22T15:20:00Z']] }
];

/** The samples as database rows. */
function sampleRows() {
  const shipments = [];
  const events = [];
  for (const s of SAMPLES) {
    const [status, setBy, setAt] = s.events.at(-1);
    const [recipient, street, city, country] = s.to;
    shipments.push({
      tracking_no: s.no, sender_id: S, transport_doc_no: s.doc, origin_city: 'Kochi', origin_country: 'India',
      recipient_name: recipient, street, city, country, packages: s.packages, weight_kg: s.weight,
      contents: s.contents, status, status_set_by: setBy, status_set_at: setAt
    });
    for (const [eventStatus, by, at] of s.events) {
      events.push({ n: events.length, tracking_no: s.no, status: eventStatus, set_by: by, set_at: at });
    }
  }
  return { shipments, events };
}

module.exports = { sampleRows };
