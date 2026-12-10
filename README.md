# NSEC Battleground

The frontend for NSEC Battleground, a competitive programming arena created by Rimuru. [Visit the live arena](https://nsec-battleground.vercel.app/).

The browser source is plain HTML, CSS, and JavaScript. The arena, sign-in, and admin pages expect the NSEC backend on the same origin. That backend handles Google sign-in, catalog access, timed attempts, and admin permissions.

The challenge workspace includes starter files and a test console for 19 languages, including PHP, C++, Java, and Python. The Problem Archive includes in-arena Exercism sets and a searchable Codeforces catalog that links to the original problems.

## Local development

Use the full project's development server to open the arena at `http://127.0.0.1:4173`. If you serve only the static files, routes such as `/login` and `/admin` and requests under `/api/` require the backend.

## Copyright

© 2026 NSEC Battleground. All rights reserved. Font licenses and the Exercism MIT notice are included in `assets/`.
