// For courier staff: the work list and status updates.

const express = require('express');
const { publicRecord } = require('../lib/record');
const { requireRole } = require('../lib/sessions');
const { find, listWaiting, setStatus } = require('../lib/shipments');
const { nextStatuses } = require('../lib/statuses');

const router = express.Router();
router.use(requireRole('staff'));

const withNext = (s) => ({ ...publicRecord(s), next: nextStatuses(s.status) });

router.get('/', async (req, res) => {
  res.json({ shipments: (await listWaiting()).map(withNext) });
});

router.get('/:trackingNo', async (req, res) => {
  res.json(withNext(await find(req.params.trackingNo)));
});

router.post('/:trackingNo/status', async (req, res) => {
  res.json(withNext(await setStatus(req.account, req.params.trackingNo, req.body?.status)));
});

module.exports = router;
