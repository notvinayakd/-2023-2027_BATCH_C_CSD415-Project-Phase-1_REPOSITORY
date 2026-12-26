// The life of a shipment: each status, its number, and what may follow it.
// COURIER_SPEC.md describes the same rules in words.

const STATUSES = {
  'Booked':           { code: 1,  next: ['Picked up'] },
  'Picked up':        { code: 2,  next: ['In transit'] },
  'In transit':       { code: 3,  next: ['Out for delivery'] },
  'Out for delivery': { code: 4,  next: ['Delivered', 'Delivery failed'] },
  'Delivered':        { code: 5,  next: [] },
  'Delivery failed':  { code: 90, next: ['Out for delivery', 'Returned'] },
  'Returned':         { code: 97, next: [] },
  'Cancelled':        { code: 98, next: [] }
};

const isStatus = (name) => typeof name === 'string' && Object.hasOwn(STATUSES, name);

/** Statuses courier staff may set next. Cancelling is separate: only the sender does it. */
const nextStatuses = (name) => STATUSES[name].next;

module.exports = { STATUSES, isStatus, nextStatuses };
