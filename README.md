# Salary & PF Manager

```
pf_projects/
├── index.html            Home: record salary, PF total, salary structure
├── manifest.webmanifest  Installable web app
├── assets/               favicon.svg + PNG icons
├── pages/
│   ├── login.html        Password login (nothing is visible without it)
│   ├── setup.html        First-time profile setup
│   ├── increment.html    Add increments, paginated history (25 per page)
│   ├── records.html      Monthly salary records (25 per page) + undo
│   ├── pf.html           PF summary and resignation scenarios
│   └── settings.html     Edit profile, change password, logout
├── css/style.css
├── js/config.js          URL, employee details, salary split
├── js/core.js            Shared logic (API, offline-first queue, PF calculation, navigation)
├── js/gate.js            Login session gate and loader/toast UI (every page)
└── backend/apps-script.gs  Paste into your Google Sheet
```

## Setup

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
- The password is stored in the Login tab of your sheet and can be changed there or in Settings.
