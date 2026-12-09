# NSEC Battleground

The frontend for NSEC Battleground, a competitive programming arena created by Rimuru. [Visit the live arena](https://nsec-battleground.vercel.app/).

The browser source is plain HTML, CSS, and JavaScript. The arena, sign-in, and admin pages expect the NSEC backend on the same origin. That backend handles Google sign-in, catalog access, timed attempts, and admin permissions.

## Local development

Use the full project's development server to open the arena at `http://127.0.0.1:4173`. If you serve only the static files, routes such as `/login` and `/admin` and requests under `/api/` require the backend.

## Copyright

© 2026 NSEC Battleground. All rights reserved. Font license notices are included in `assets/`.
