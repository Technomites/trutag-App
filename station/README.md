# TRUTAG Encoding station (Windows desktop)

Electron app that iinovon operators use on a factory PC with a USB NFC reader (ACS ACR122U) to
personalise NTAG 424 DNA tags for a client's batch. Screens and copy follow
`design/docs/02` §4, `03` F12–F13 and the prototype `TRUTAG Signal - Encoding station.html`.

## Run (development)

From the repository root:

```sh
npm run db          # MySQL (first time: npm run db:init)
npm run dev         # API on :4200 and web on :3100
npm run station     # this app
```

`npm test -w station` runs the engine tests (mock API + simulated reader + the real `VirtualTag`).

## Build the installer

```sh
npm run station:dist     # electron-builder --win → station/dist/TRUTAG Encoding Station Setup 1.0.0.exe (NSIS)
```

The installer contains `src/**`, the `ntag424` package and koffi's Windows native files (unpacked
from the asar so `koffi.node` can load).

## First-time setup on a PC

1. A Super Admin opens the console → **Stations → Add station**, enters the PC name and location,
   and copies the token it shows **once** (`stn_` + 40 characters).
2. Start the station. Under **Station settings** set the server address (default
   `http://localhost:4200`; anything other than localhost must be `https://`).
3. Paste the token and press **Connect station**. The token is stored encrypted with Windows DPAPI
   (`safeStorage`) in `%APPDATA%\TRUTAG Encoding Station\station.json`; it only works for this
   Windows user on this PC.
4. Operators sign in with email, password and the 6-digit code. Their two-factor sign-in has to be
   set up in the iinovon console first.

If iinovon revokes the station, the app shows **This station is turned off**; add the PC again as a
new station and paste the new token.

## Security model

- Everything that talks to the API or the reader runs in the **main process** (`src/main.js`,
  `src/engine.js`, `src/api.js`, `src/reader/*`). The renderer (`src/renderer/*`) is local files only,
  sandboxed, with context isolation, no Node, a strict CSP and all network requests blocked; it gets
  state snapshots through `src/preload.js` and never sees the station token, the operator session or
  any key.
- Per tag: read UID → `POST /runs/:id/keys {serial, uid}` → personalise → `POST /runs/:id/result`.
  The five keys live in main-process memory for that one tag and are overwritten (`fill(0)`) as soon
  as personalisation ends, whether it worked or not.
- The operator session is kept in memory only (sign in again after a restart).

## Reader: ACS ACR122U on Windows

- Windows 10/11 loads the inbox **Microsoft Usbccid Smartcard Reader (WUDF)** driver; that works.
  If the reader is not listed, install the ACS "ACR122U PC/SC driver" (MSI from acs.com.hk) and
  re-plug it.
- The **Smart Card** service (`SCardSvr`) must be allowed to start (Windows starts it when a reader
  is plugged in). Without any reader, PC/SC reports "no service"; the app just shows *Reader not found*.
- Only one program may hold the reader: close NFC Tools / vendor demo apps.
- The app polls PC/SC every 300 ms for card presence and for unplugging, uses the pseudo-APDU
  `FF CA 00 00 00` for the UID, and turns the ACR122U buzzer off (`FF 00 52 00 00`).
- Put one tag flat in the middle of the reader and keep other tags at least an arm's length away.

## Simulated reader (no hardware)

The Reader list also offers **Simulated reader (no hardware)**, backed by `VirtualTag` from
`packages/ntag424`. With it selected, **Tag settings** shows buttons to place a blank tag, a tag that
isn't blank, a tag that fails at step 2–6, take the tag off, and unplug/plug the reader — so the whole
flow (saved, set aside, reader lost) can be shown without hardware.

It is on by default when running from source and **off in the installed app** (turn it on under
Station settings → "Offer a simulated reader"). Note that simulated tags still request real keys and
record results on the server (reason `simulated reader`), so use it against a demo server only.
