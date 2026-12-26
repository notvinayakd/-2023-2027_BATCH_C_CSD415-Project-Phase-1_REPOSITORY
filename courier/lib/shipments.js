// Everything that reads or changes a shipment.

const crypto = require('crypto');
const { query } = require('./db');
const { notFound, conflict, forbidden, invalid } = require('./errors');
const { isStatus, nextStatuses } = require('./statuses');

const now = () => `${new Date().toISOString().slice(0, 19)}Z`;

const fromRow = (r) => ({
  trackingNo: r.tracking_no,
  senderId: r.sender_id,
  transportDocNo: r.transport_doc_no,
  originCity: r.origin_city,
  originCountry: r.origin_country,
  recipientName: r.recipient_name,
  street: r.street,
  city: r.city,
  country: r.country,
  packages: r.packages,
  weightKg: Number(r.weight_kg),
  contents: r.contents,
  status: r.status,
  statusSetBy: r.status_set_by,
  statusSetAt: r.status_set_at
});

/** Accepts "trk 12345678" or "12345678" for TRK-12345678. */
function cleanTrackingNo(input) {
  const digits = /^(?:TRK)?[\s-]*(\d{5,8})$/i.exec(String(input).trim());
  return digits ? `TRK-${digits[1]}` : null;
}

async function find(input) {
  const trackingNo = cleanTrackingNo(input);
  const [row] = trackingNo ? await query('SELECT * FROM shipments WHERE tracking_no = $1', [trackingNo]) : [];
  if (!row) throw notFound('No shipment has this tracking number. Check it and try again.');
  return fromRow(row);
}

const history = (trackingNo) => query(
  `SELECT status, set_by AS "statusSetBy", set_at AS "statusSetAt"
   FROM shipment_events WHERE tracking_no = $1 ORDER BY id DESC`, [trackingNo]);

const listForSender = async (senderId) => (await query(
  'SELECT * FROM shipments WHERE sender_id = $1 ORDER BY status_set_at DESC, tracking_no DESC', [senderId])).map(fromRow);

/** Shipments that still need a staff step, those closest to delivery first. */
const listWaiting = async () => (await query(
  `SELECT * FROM shipments
   WHERE status IN ('Out for delivery', 'Delivery failed', 'In transit', 'Picked up', 'Booked')
   ORDER BY array_position(ARRAY['Out for delivery', 'Delivery failed', 'In transit', 'Picked up', 'Booked'], status),
            status_set_at, tracking_no`)).map(fromRow);

async function book(sender, b) {
  // Random, so that nobody can guess the next number. A clash is unlikely, so just try again.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const trackingNo = `TRK-${crypto.randomInt(10_000_000, 100_000_000)}`;
    const [row] = await query(`
      WITH added AS (
        INSERT INTO shipments VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'Booked', $2, $13)
        ON CONFLICT DO NOTHING RETURNING *
      ), event AS (
        INSERT INTO shipment_events (tracking_no, status, set_by, set_at)
        SELECT tracking_no, status, status_set_by, status_set_at FROM added
      )
      SELECT * FROM added`,
    [trackingNo, sender.id, b.transportDocNo, sender.city, sender.country, b.recipientName, b.street,
      b.city, b.country, b.packages, b.weightKg, b.contents, now()]);
    if (row) return fromRow(row);
  }
  throw new Error('Could not find a free tracking number.');
}

/** Changes the status only if it is still what the caller saw, so two people cannot both do it. */
async function changeStatus(shipment, status, accountId) {
  const [row] = await query(`
    WITH changed AS (
      UPDATE shipments SET status = $3, status_set_by = $4, status_set_at = $5
      WHERE tracking_no = $1 AND status = $2 RETURNING *
    ), event AS (
      INSERT INTO shipment_events (tracking_no, status, set_by, set_at)
      SELECT tracking_no, status, status_set_by, status_set_at FROM changed
    )
    SELECT * FROM changed`, [shipment.trackingNo, shipment.status, status, accountId, now()]);
  if (!row) throw conflict('Someone else just updated this shipment. Check its status and try again.');
  return fromRow(row);
}

async function setStatus(staff, trackingNo, status) {
  if (!isStatus(status)) throw invalid({ status: 'This is not a known status.' });
  const shipment = await find(trackingNo);
  if (!nextStatuses(shipment.status).includes(status)) {
    throw conflict(`The status is now ${shipment.status}, so it can’t be changed to ${status}.`);
  }
  return changeStatus(shipment, status, staff.id);
}

async function findOwn(sender, trackingNo) {
  const shipment = await find(trackingNo);
  if (shipment.senderId !== sender.id) throw forbidden('This shipment belongs to another sender.');
  return shipment;
}

async function cancel(sender, trackingNo) {
  const shipment = await findOwn(sender, trackingNo);
  if (shipment.status !== 'Booked') {
    throw conflict(`The status is now ${shipment.status}, so it can’t be cancelled.`);
  }
  return changeStatus(shipment, 'Cancelled', sender.id);
}

module.exports = { find, findOwn, history, listForSender, listWaiting, book, setStatus, cancel };
