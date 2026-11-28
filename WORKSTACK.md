# Workstack

## Open

- Cygnus Live v7 radar dots (`feat/live-v7-radar-dots`): Vendored updated `js/cygnus-live-engine.js`, `js/cygnus-live-diagrams.js`, and `css/cygnus-live.css` so verified live `v7` target coordinates accumulate across `recent_batches` onto `Sphaera Caelestis` and the 3D Cupola while preserving summary punch cells for older count-only batches.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored updated `js/cygnus-live-engine.js`, `js/cygnus-live-diagrams.js`, and `css/cygnus-live.css` for live `v7` target accumulation onto the 2D radar and 3D Cupola plus `.cl-punch-summary` styling, and refreshed `data/live-history/VENDOR.sha256` (50/50 OK).
Next: Squash-merge GitLab MR !3 (`feat/live-v7-radar-dots`) into `main` so GitLab Pages republishes `cygnus-live.html`.
Files: js/cygnus-live-engine.js, js/cygnus-live-diagrams.js, css/cygnus-live.css, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: `sha256sum --strict -c data/live-history/VENDOR.sha256` passed (50/50); `uika session check` and `uika encore lint` passed; no new SIM incident
Blockers: none
```

## Verification

- `node --check js/site.js` and `node --check js/usage.js` exited 0.
- `uika unmask check` exited 0.
- Internal link, asset, and `<!--ver:...-->` marker checks passed across all 17 modified HTML files.
- Audited `docs/` (13 pages), `papers/` (2 pages), `usage.html`, and `gallery/index.html`; they already follow `docs/WRITING.md` and plain-prose rules.
- No new SIM incident (`LEARNINGS.md` unchanged).

## Scope

- `docs/site-copy-rewrite` updates copy across the 17 main-site HTML pages (`index.html`, `works.html`, `programs.html`, `marketplace.html`, `hearth.html`, `emberkind.html`, `arcade.html`, `about.html`, `persona.html`, `taste.html`, `method.html`, `efficiency.html`, `privacy.html`, `evidence.html`, `colophon.html`, `sitemap.html`, `404.html`) and `WORKSTACK.md`.
