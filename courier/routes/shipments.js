// For senders: book, list, print and cancel their own shipments.

const express = require('express');
const { publicRecord } = require('../lib/record');
const { requireRole } = require('../lib/sessions');
const { listForSender, book, findOwn, cancel } = require('../lib/shipments');
const { readBooking } = require('../lib/validate');

const router = express.Router();
router.use(requireRole('sender'));

/** The public record plus what is printed on the label. Only its own sender sees this. */
const withLabel = (sender, s) => ({
  ...publicRecord(s),
  label: {
    from: `${sender.name}, ${publicRecord(s).origin}`,
    recipientName: s.recipientName,
    street: s.street
  }
});

router.get('/', async (req, res) => {
  res.json({ shipments: (await listForSender(req.account.id)).map((s) => withLabel(req.account, s)) });
});

router.post('/', async (req, res) => {
  res.status(201).json(withLabel(req.account, await book(req.account, readBooking(req.body))));
});

router.get('/:trackingNo', async (req, res) => {
  res.json(withLabel(req.account, await findOwn(req.account, req.params.trackingNo)));
});

router.post('/:trackingNo/cancel', async (req, res) => {
  res.json(withLabel(req.account, await cancel(req.account, req.params.trackingNo)));
});

module.exports = router;
