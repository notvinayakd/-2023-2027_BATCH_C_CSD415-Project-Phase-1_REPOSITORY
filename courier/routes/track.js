// Public tracking. No sign-in, by design.

const express = require('express');
const cors = require('cors');
const { publicRecord } = require('../lib/record');
const { find, history } = require('../lib/shipments');

const router = express.Router();
router.use(cors());

/** The public record: byte for byte the same until the shipment changes. See COURIER_SPEC.md. */
router.get('/:trackingNo', async (req, res) => {
  const record = publicRecord(await find(req.params.trackingNo));
  res.type('json').send(`${JSON.stringify(record, null, 2)}\n`);
});

router.get('/:trackingNo/history', async (req, res) => {
  const { trackingNo } = await find(req.params.trackingNo);
  res.json({ trackingNo, history: await history(trackingNo) });
});

module.exports = router;
