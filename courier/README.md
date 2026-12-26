# DemoShip Courier

A mock courier website: book a shipment, print its label, move it along, and track it.
The rules and the public record are in [COURIER_SPEC.md](COURIER_SPEC.md).

## Run it on your computer

Needs Node.js 22 or later. In Command Prompt:

```
cd courier
npm install
npm start
```

Open <http://localhost:4000>. Records are kept in the `data` folder, so no database needs
installing. The first start adds seven sample shipments.

| Account | Local password |
|---|---|
| `sender-01` | `1234` |
| `staff-01` | `1234` |
| `staff-02` | `1234` |

`npm test` runs the tests. `npm run reset` deletes every shipment and puts the samples
back; stop the server first.

## Put it online

The site runs on [Vercel](https://vercel.com) and keeps its records in a
[Neon](https://neon.com) Postgres database. Both have a free plan. The database is needed
because Vercel does not keep files that a server writes.

1. On Vercel, choose **Add New > Project** and import this GitHub repository.
2. Set **Root Directory** to `courier`.
3. Under **Environment Variables**, add these three. Each needs its own private password of
   at least 12 characters. The local passwords above are refused.
   - `SENDER_01_PASSWORD`
   - `STAFF_01_PASSWORD`
   - `STAFF_02_PASSWORD`
4. Press **Deploy**. The site will say it is not set up yet, because it has no database.
5. In the project, open **Storage**, create a **Neon** database in Singapore on the free
   plan, and connect it to the project. This adds `DATABASE_URL`.
6. Under **Deployments**, redeploy the latest one. The site creates its own tables.

If the site still says it is not set up, the same page lists what is missing.

## The phone app

The site installs as an app that opens on the staff work list. It uses the same accounts
and records as the website. It needs the site to be online and does not work without internet.

- **Android:** open the site in Chrome, then choose **Install app** or **Add to Home screen**
  in the menu. The work list also shows an install button when Chrome allows it.
- **iPhone:** open the site in Safari, press **Share**, then **Add to Home Screen**.

## Before the final build

Set `TESTING_PHASE` to `false`. This turns off three things:

- the list of demo accounts on Sign in, which becomes a plain account and password form;
- the Public record card on Track, though `/api/track/...` itself stays;
- filling an empty database with sample shipments.

## Settings

All are listed in [.env.example](.env.example). Locally, copy it to `.env` to change them.

## Where things are

| Path | What it is |
|---|---|
| `app.js` | The server. Vercel starts it from here |
| `start.js` | Starts the same server on your computer |
| `routes/` | One file for each part of the API |
| `lib/` | Rules, records, accounts, sessions and the database |
| `public/` | The screens, the styles and the app icons |
| `test/` | The tests |
