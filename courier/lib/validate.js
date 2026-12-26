// Checks a booking and reports every problem at once, field by field.

const { invalid } = require('./errors');

const TEXT_FIELDS = {
  transportDocNo: { label: 'the transport document number', max: 40 },
  recipientName: { label: 'the recipient name', max: 60 },
  street: { label: 'the street address', max: 100 },
  city: { label: 'the city', max: 50 },
  country: { label: 'the country', max: 50 },
  contents: { label: 'the contents', max: 120 }
};

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

function readBooking(body) {
  const booking = {};
  const fields = {};

  for (const [name, { label, max }] of Object.entries(TEXT_FIELDS)) {
    const value = body?.[name];
    if (isBlank(value)) { fields[name] = `Enter ${label}.`; continue; }
    const text = String(value).trim().replace(/\s+/g, ' ');
    if (text.length > max) fields[name] = `Use at most ${max} characters.`;
    else if (/\p{Cc}/u.test(text)) fields[name] = 'Remove the special characters.';
    else booking[name] = text;
  }

  const packages = Number(body?.packages);
  if (isBlank(body?.packages)) fields.packages = 'Enter the number of packages.';
  else if (!Number.isInteger(packages) || packages < 1 || packages > 9999) {
    fields.packages = 'Enter a whole number from 1 to 9999.';
  } else booking.packages = packages;

  const weight = Number(body?.weightKg);
  if (isBlank(body?.weightKg)) fields.weightKg = 'Enter the total weight.';
  else if (!(weight >= 0.001 && weight <= 100000)) fields.weightKg = 'Enter a weight from 0.001 to 100000 kg.';
  else if (Number(weight.toFixed(3)) !== weight) fields.weightKg = 'Use at most 3 decimal places.';
  else booking.weightKg = weight;

  if (Object.keys(fields).length) throw invalid(fields);
  return booking;
}

module.exports = { readBooking };
