# Courier specification

DemoShip Courier is a made-up courier company. Senders book shipments, courier staff move
them along, and anyone can track them. Other systems may read the public record described
here, so treat the record and the statuses as fixed: changing a field name, the field order
or a status number breaks whoever reads them.

## Who can do what

| Who | Signs in | Can |
|---|---|---|
| Anyone | No | Track a shipment and read its public record |
| Sender (`sender-01`) | Yes | Book shipments, list their own, print labels, cancel before pickup |
| Courier staff (`staff-01`, `staff-02`) | Yes | See the work list and set the next status |

## Statuses

| Status | Number | Set by | What may follow |
|---|---|---|---|
| Booked | 1 | Sender, by booking | Picked up, or Cancelled |
| Picked up | 2 | Staff | In transit |
| In transit | 3 | Staff | Out for delivery |
| Out for delivery | 4 | Staff | Delivered, or Delivery failed |
| Delivered | 5 | Staff | Nothing, it is final |
| Delivery failed | 90 | Staff | Out for delivery again, or Returned |
| Returned | 97 | Staff | Nothing, it is final |
| Cancelled | 98 | Sender, only while Booked | Nothing, it is final |

The server enforces these rules. If two people update a shipment at the same moment, the
first one counts and the second is told to look again.

## The public record

`GET /api/track/TRK-10001` needs no sign-in and may be read from any website:

```json
{
  "trackingNo": "TRK-10001",
  "status": "Delivered",
  "statusCode": 5,
  "transportDocNo": "AWB-DEMO-4471",
  "origin": "Kochi, India",
  "destination": "Rotterdam, Netherlands",
  "packages": 12,
  "weightKg": 184.5,
  "statusSetBy": "staff-02",
  "statusSetAt": "2026-12-22T11:48:00Z",
  "recordHash": "4e8fa2776245df93d3991751dfc313c285ca1784bf652c6a1d7ec973f45743e7"
}
```

- **It never varies on its own.** The body is the same, byte for byte, until the shipment
  changes. Never add a request time, a request number or anything else that differs between
  two readings.
- **`recordHash`** is the SHA-256 of the ten fields above it, in that order, written as JSON
  with no spaces. It is lowercase hexadecimal with no `0x` in front.
- **`origin` and `destination`** hold the city and country only. The recipient's name, the
  street and the contents are never public.
- **`statusSetAt`** is in UTC, to the second.
- An unknown tracking number answers 404.

## Tracking numbers

`TRK-` and eight random digits, so that nobody can guess the next one. The seven sample
shipments use the shorter `TRK-10001` to `TRK-10007`.

## All addresses of the API

| Address | Who | Does |
|---|---|---|
| `GET /api/track/:trackingNo` | Anyone | The public record |
| `GET /api/track/:trackingNo/history` | Anyone | Every status, newest first |
| `GET /api/session` | Anyone | Who is signed in |
| `POST /api/session` | Anyone | Sign in with `accountId` and `password` |
| `DELETE /api/session` | Anyone | Sign out |
| `GET /api/shipments` | Sender | Their own shipments, with label details |
| `POST /api/shipments` | Sender | Book a shipment |
| `GET /api/shipments/:trackingNo` | Its sender | One shipment, with label details |
| `POST /api/shipments/:trackingNo/cancel` | Its sender | Cancel it |
| `GET /api/work` | Staff | Unfinished shipments, closest to delivery first |
| `GET /api/work/:trackingNo` | Staff | One shipment and the statuses that may follow |
| `POST /api/work/:trackingNo/status` | Staff | Set the next status, sent as `status` |
| `GET /healthz` | Anyone | Whether the server is running |

A failed call answers `{ "error": "<code>", "message": "<sentence>" }`. When fields are
wrong it also has `fields`, with one sentence for each.
