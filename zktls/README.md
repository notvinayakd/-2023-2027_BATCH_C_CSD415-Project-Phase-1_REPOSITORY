# TrustLC zkTLS checker

Proves what the courier's website said about a parcel, with
[TLSNotary](https://tlsnotary.org) `v0.1.0-beta.1`.

## Why

A blockchain cannot open a website, so somebody has to tell it that a parcel arrived. A
screenshot can be faked, and so can a page in the browser. Here two programs open the
courier's page together:

- the **attestor's checker** carries the encrypted traffic to the courier over its own
  connection, but cannot read it;
- the **prover** holds the session keys and reads the page, then gives a zero-knowledge proof
  that the page really is what those encrypted bytes said.

The checker accepts the page only if the website's certificate, the address, the tracking
number and the record's fingerprint are all right. The prover cannot change anything. It can
only refuse to help, so anybody may run one.

```
app in the browser  ->  checker (7047)  ->  prover (7048)
                             |
                             +---- encrypted ---->  courier's website
```

## On your own computer

`npm start` in the `app` folder starts it by itself. It uses `bin\trustlc-witness.exe` on
Windows. It also puts HTTPS (port 4443) in front of the local courier, because there is
nothing to prove without HTTPS.

## For a courier that is online

Every attestor runs these two in separate windows, on their own computer:

```
cd zktls
bin\trustlc-witness.exe prover --courier https://YOUR-COURIER.vercel.app
```
```
cd zktls
bin\trustlc-witness.exe attestor --courier https://YOUR-COURIER.vercel.app --app https://YOUR-APP.vercel.app
```

To use somebody else's prover, add `--prover THEIR-ADDRESS:7048` to the second one. Chrome asks
once whether the site may reach programs on this computer. Allow it.

To try it without the app, open `http://127.0.0.1:7047/check/TRK-10001` in the browser.

## Build it yourself

Needs [Rust](https://rustup.rs). The right version installs itself.

```
cd zktls
cargo test --release
cargo build --release
```

A build in `target\release` is used before the one in `bin`.

## Limits, stated openly

- TLSNotary says itself that it is not ready for production and has not promised a stable
  format. The version is therefore pinned.
- This release proves **TLS 1.2** only. The courier's host must still accept it. To test a
  host: `openssl s_client -connect HOST:443 -tls1_2`
- The proof convinces the attestor who took part. It is not a file that convinces others later.
  What others can check is the vote on the blockchain, which holds the record's fingerprint,
  and that two attestors voted for the same one.
- DemoShip's record is public, so a careful attestor could also open the page directly. The
  method matters when the page is behind a login, as real couriers' account pages are, where
  only the seller can open it.
- It proves what the courier's website said, not what is inside the package.

## Files

| Path | What it is |
|---|---|
| `src/attestor.rs` | The checker, and the address the app asks |
| `src/prover.rs` | Opens the page and makes the proof |
| `src/record.rs` | Checks the proven page, with its tests |
| `src/courier.rs` | Which website and which certificates are trusted |
| `src/local_https.rs` | HTTPS for a courier on this computer |
