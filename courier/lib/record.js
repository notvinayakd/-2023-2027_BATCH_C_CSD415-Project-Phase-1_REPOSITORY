// The public record of a shipment.
//
// Other systems compare this byte for byte, so the field order is fixed and nothing in it
// may vary between two readings of an unchanged shipment: no request time, no request id.
// Read COURIER_SPEC.md before changing anything here.

const crypto = require('crypto');
const { STATUSES } = require('./statuses');

/** "Kochi, India", or just "Singapore" when the city and the country are the same. */
const place = (city, country) =>
  (city.toLowerCase() === country.toLowerCase() ? country : `${city}, ${country}`);

function unhashed(s) {
  return {
    trackingNo: s.trackingNo,
    status: s.status,
    statusCode: STATUSES[s.status].code,
    transportDocNo: s.transportDocNo,
    origin: place(s.originCity, s.originCountry),
    destination: place(s.city, s.country),
    packages: s.packages,
    weightKg: s.weightKg,
    statusSetBy: s.statusSetBy,
    statusSetAt: s.statusSetAt
  };
}

/** SHA-256 of the fields above as JSON with no spaces, in lowercase hex. */
const recordHash = (s) =>
  crypto.createHash('sha256').update(JSON.stringify(unhashed(s)), 'utf8').digest('hex');

const publicRecord = (s) => ({ ...unhashed(s), recordHash: recordHash(s) });

module.exports = { publicRecord, place };
