# NSEC Battleground

The frontend for NSEC Battleground, a competitive programming arena created by Rimuru. [Visit the live arena](https://nsec-battleground.vercel.app/).

The arena uses Vite, React, TypeScript, and shared CSS tokens. The sign-in and admin pages, contest services, and runner also ship in the build. All protected routes use the same-origin NSEC backend for Google sign-in, catalog access, timed attempts, and permissions.

The challenge workspace loads Monaco when a problem opens and includes starter files and a test console for 19 languages. The Problem Archive includes in-arena Exercism sets and a searchable Codeforces catalog. Press Ctrl or Command + K to jump to a problem or action. In the editor, Ctrl or Command + Enter runs samples, and adding Shift submits the solution.

## Local development

Use Node.js 24 or newer and run `npm ci` in both this checkout and the full NSEC Battleground project. Run `npm run dev` in the full project to build and serve the arena at `http://127.0.0.1:4173`. The backend discovers this checkout by its sibling folder name, `NSEC-Battleground-Frontend`, or from `NSEC_FRONTEND_DIR`.

For frontend hot reload, run `npm run dev -- --host 127.0.0.1` in this checkout while the backend is running. The Vite server proxies sign-in, admin, API, and WebSocket traffic to the backend. Set `NSEC_BACKEND_URL` if its address differs.

Run `npm run build` to generate a static bundle in `dist/`. The backend build combines the bundle with its protected routes and WebSocket endpoint. Rankings refresh over the WebSocket and use periodic GET requests if the connection drops.

## Checks

`npm test` runs the Vitest suite. Run `npx playwright install chromium` once, then `npm run test:e2e` for the contest submission, live ranking, command palette, and accessibility checks. The browser tests use a sample contest and account.

## Copyright

© 2026 NSEC Battleground. All rights reserved. Font licenses and the Exercism MIT notice are included in `assets/`.
