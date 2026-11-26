# PRISM SHIFT by OJDub

Mobile-first Progressive Web App (PWA) optical-routing & color-mixing puzzle game featuring a modern cartoon Toybox aesthetic and a 9-critter cast.

## Quick Start
```bash
cd freebuff/PrismShift_claude
node server/server.js
```
- Local browser: `http://localhost:8080`
- Mobile on same LAN: `http://<your-lan-ip>:8080`

The server prints every LAN address it is reachable on at startup.

## Testing on a Phone (HTTPS)
Service workers and PWA install need a secure origin, so a `http://<lan-ip>` address will not offer
"Add to Home Screen" properly. Generate a local certificate once (requires `openssl`, included with
Git for Windows):
```bash
node server/make-cert.mjs        # covers localhost + every local IPv4, valid 825 days
node server/server.js            # detects certs/ and serves https://...:8443
```
Then open the printed `https://<your-lan-ip>:8443/` on the phone. The certificate is self-signed, so:
- **Android:** the page warns once — use "Advanced → Proceed". Chrome still treats it as untrusted, so
  the service worker stays disabled until the cert is trusted (Settings → Security → Encryption →
  Install a certificate → CA certificate).
- **iOS:** Safari warns once; for full PWA behaviour install the cert under
  Settings → General → VPN & Device Management and enable it in About → Certificate Trust Settings.

Flags: `HTTPS=0` forces plain HTTP, `PORT` overrides the port, `TLS_CERT`/`TLS_KEY`/`TLS_DIR` point at
your own certificate files. Regenerate the cert if your LAN IP changes.

## Sharing & Deep Links
The Share buttons copy (or hand to the system share sheet) the result text **plus a link that reopens the
same board**, and any URL parameter starts the game straight into a puzzle:

| Link | Opens |
| --- | --- |
| `?level=13` | Campaign level 13 (works even if it is still locked, for shared challenges) |
| `?daily=2026-11-26` | That day's Daily Seed — replaying an older one is practice and does not touch the streak |
| `?seed=abc123` | A Zen Endless run from that seed |

Share also renders a **1080×1080 result card** (`js/sharecard.js`, canvas only, no dependencies, JPEG at q0.92 ≈ 90 KB):
attached through the Web Share sheet where the browser supports files, otherwise downloaded for a
Reddit/Discord post. The link is always copied to the clipboard as a fallback.

## First Run & Install
The first Campaign play shows a three-panel tutorial (rotate → mix → hold for X-Ray) once per device.
A separate first-encounter card introduces each new mechanic as it debuts. On Chromium browsers the
splash offers an **Install** chip driven by `beforeinstallprompt`; iOS Safari gets an
"Add to Home Screen" hint instead, since it never fires that event.

Leaderboard periods: all-time, last 7 days (`period=weekly`), today, and the daily streak board. Your
own row is marked **PB** and the status line shows your best rank of the total players.

## Deploying Publicly
The game is a static PWA plus one small Node API, so either half can be hosted on its own. There is no
build step and no dependencies (`package.json` only defines the start command).

**Netlify (static PWA + Netlify Functions leaderboard, recommended)**
1. Push this folder to GitHub and connect the repo to a Netlify site.
2. `netlify.toml` publishes the static PWA and mounts `/api/leaderboard`, `/api/scores`, and `/api/handle` under `netlify/functions/` backed by `@netlify/blobs` (no extra database setup required).
3. Local development still runs zero-dependency with `node server/server.js`.

**Whole app on a Node host (alternative)**
1. Push this folder to GitHub.
2. Create a web service from the repo with `npm start` as the start command (Node ≥ 20).
3. Nothing else is needed: `certs/` is gitignored, so the server boots as plain HTTP on `$PORT`, which
   is what a PaaS expects because it terminates TLS in front of the app.
4. `server/data/scores.json` is gitignored and recreated on the first score. Without an attached disk
   the leaderboard resets on every redeploy/restart; attach a volume at `server/data` to keep it.

**Static-only host (Netlify / Cloudflare Pages / GitHub Pages)**
Works for everything except global rankings: `/api/*` returns 404, the leaderboard shows
"server unreachable" and scores queue in the browser. Fine for a first feedback round.

## Verification Suite
```bash
cd freebuff/PrismShift_claude
npm test          # same as: node tests/verify_all.mjs
```

## Project Layout
- `index.html`, `manifest.json`, `sw.js`, `css/styles.css`, `icons/` — Mobile-first `100dvh` PWA shell, install icons, and the layered-glass design system.
- `js/engine.js` — 6x6 optical routing, 3-bit CMY bitmask color mixing, loop-free monotonic solver, BFS hint solver, and reactive critter step logic.
- `js/levels.js` — 36 Campaign levels (Lv 1–30 core tiers + Lv 31–36 Critter Expansion) and deterministic Blitz/Daily/Zen generator.
- `js/renderer.js` — High-DPI Canvas renderer with reactive critter expressions, squash-and-stretch tiles, star-mote beams, Golden Berries, and X-Ray overlay.
- `js/audio.js` — Procedural Web Audio API sound effects, Zen drone, critter voices, and iOS-safe haptics.
- `js/leaderboard.js` — Offline-queueing Leaderboard API client with Sanctuary avatar support.
- `js/mechanics.js` — Field-guide copy for every mechanic plus board inspection that decides when a first-encounter intro card is due.
- `js/sharecard.js` — Canvas renderer for the 1080×1080 PNG share card (no image assets, no libraries).
- `js/app.js` — Game loop, one-thumb gestures, Countdown Blitz timer, Ghost Rival, and Critter Sanctuary.
- `server/server.js` — Zero-dependency Node.js static + Leaderboard REST API server with atomic JSON persistence (`server/data/scores.json`).
- `tests/verify_all.mjs` — Automated verification for physics, all 36 campaign levels, 50 procedural boards, and server API/anti-cheat checks.

## Interface notes
- Layout is a flex shell (`header` → flexible playfield → dock) rather than fixed percentage bands, so the board keeps its square aspect on short screens.
- Modals become bottom sheets on phones, with `role="dialog"`, `inert` background and Escape/backdrop dismissal.
- Each mechanic (splitters, rails, portals, diodes, Brendan, Kenneth…) shows a one-time intro card the first time it appears in the Campaign; the same list is always available in Modes → Field guide. Seen mechanics live in `prism_mechanics_seen_v1`.
- The board and shell honour `prefers-reduced-motion` (shake and confetti are skipped; CSS animations collapse).
- Icons in `icons/` are generated from `icon.svg` / `maskable.svg`; regenerate the PNGs if the mark changes.
