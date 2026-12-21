/* ===== CONFIG: only the server address and generic, non-personal defaults live here =====
   Nothing about you — name, ID, designation, company, salary, start month — is ever written
   to this file. You type all of that inside the app, and from the moment you save it (Setup,
   or Settings), it lives only in the encrypted Profile tab in your Sheet. This file is plain
   text shipped with the app's code, so it must never hold anything personal. */
window.CONFIG = {
  // Apps Script: Deploy > New deployment > Web app > URL (https://script.google.com/macros/s/.../exec)
  URL: "https://script.google.com/macros/s/AKfycbwX1qRDssuXJV0HPEgU9Wco62dX6SL3OLi_gg3m3Og3G7gJvokK-5PAlTj6IXONTU8t/exec",

  // Generic starting suggestion only, shown once on first setup before you've typed anything.
  PAYDAY: 15,               // day of the following month when salary is usually paid (estimate only)
  SPLIT: [0.6, 0.3, 0.06, 0.03]  // Basic 60%, House rent 30%, Medical 6%, Conveyance 3%, remainder Others
};
