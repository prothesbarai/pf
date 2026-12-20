# Salary & PF Manager

```
pf_projects/
├── index.html            The whole app (single URL, the address bar never changes)
├── manifest.webmanifest  Installable web app
├── assets/               favicon.svg + PNG icons
├── pages/*.html          Tiny redirects to the root (for old bookmarks)
├── css/style.css         Design system (dark + light)
├── js/config.js          URL, employee details, salary split
├── js/core.js            Data layer: API, offline-first queue, PF calculation
├── js/gate.js            Login session gate, loader and toast UI
├── js/vault.js           Encryption (AES-GCM): encrypts/decrypts every data cell
├── js/app.js             Router and all views (login, setup, home, increment, records, PF, settings)
└── backend/apps-script.gs  Paste into your Google Sheet
```

## Setup

(Updating from the unencrypted version: paste the new `apps-script.gs`, run **setup** again, then deploy a **New version**. After login, choose your secret key and your existing rows are encrypted automatically. If you tried the earlier "Daily Key" build, delete row 3 of the Login tab and enter that old key under "Switching to a new key?" once.)

1. Open your Google Sheet > Extensions > Apps Script, paste `backend/apps-script.gs` and save.
2. Pick **setup** in the function dropdown and click Run (grant the permissions).
3. A **Login** tab is created. Put your password in cell `B2` (default `ChangeMe@123`).
4. Deploy > New deployment > Web app (Execute as: Me, Access: Anyone) and paste the `.../exec` URL into `js/config.js`.
   After changing the code: Deploy > Manage deployments > Edit > Version: **New version** > Deploy.
5. Open `index.html` and log in.

## How login works

- No page opens without logging in, and the server rejects every request without a valid session.
- After one login you stay signed in across tabs and windows while the browser is open. Closing the browser requires a new login.
- Five wrong passwords lock the login for five minutes.
- A salary record can be undone for 24 hours after it was saved. After that it is locked (the server enforces this too).
- The password is stored in the Login tab of your sheet and can be changed there or in Settings.

## Encryption

- Every data cell in the **Profile**, **Increments** and **Records** tabs is stored as ciphertext (`enc1.…`). It is encrypted in the browser, so the Sheet, the network, the browser cache and the offline queue never hold readable data.
- **You choose the secret key** (for example `splove1619`) and type it in the app. It is never sent to the server and never stored in the sheet.
- Every login starts **locked**: the whole app is visible, but every value is hidden as `••••••`. A **Decrypt** button (top bar, plus a banner on every page) asks for your secret key. Enter it once and all values appear.
- After decrypting, the data stays readable in **every tab** of this browser. It locks again with the **Lock** button (same place), on Logout, or when the browser has been closed.
- First time ever: the app asks you to create your secret key (and encrypts any rows that were still plain).
- **New key on another day:** on the decrypt screen type the new key and open "Switching to a new key?" to also enter the previous key. Or, while unlocked, use **Settings > Change secret key**. Your data is never re-encrypted, only the key that protects it changes.
- The **Vault** tab holds the data key, itself locked with your secret key. Never edit or delete it. If you forget your key there is no recovery.
- Not encrypted: the "Recorded At" timestamp (column O of Records, used for the 24 hour undo rule), the header rows and the Login tab.
- While unlocked, the data key sits in this browser's localStorage so other tabs can read it. Use a long key phrase: anyone who can copy your sheet can try guesses against the Vault offline.

## Upgrading from an older version

The Records tab gets a new **Recorded At** column (column O). It is added automatically the first time the new backend runs.
Records saved before this version have no timestamp, so they are locked and cannot be undone.
