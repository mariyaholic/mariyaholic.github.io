# Workstack

## Open

- Live deck UX polish, zoomable linear history, tier filters, 15-track soundtrack, and Ava Crescentia XO (`feat/live-deck-ux-xo`, stacked on `feat/cupola-immersive-deck`): Vendored updated `js/cygnus-live-{engine,audio,cupola,diagrams,xo}.js`, `css/cygnus-live.css`, `audio/manifest.json`, and 24 new audio/score assets from `ad_astra` (`17/17` Astra VERIFIED) and refreshed `data/live-history/VENDOR.sha256` (`75/75 OK`).
- Immersive 3D Cupola deck and right-hand target briefer (`feat/cupola-immersive-deck`, stacked on `fix/tabula-stellarum-order-jitter`): PR #53 open.
- Tabula Stellarum column ordering and sticky-seam jitter fix (`fix/tabula-stellarum-order-jitter`): PR #52 open.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored updated `js/cygnus-live-{engine,audio,cupola,diagrams,xo}.js`, `css/cygnus-live.css`, `audio/manifest.json`, and 24 new audio/score files for the 15-track soundtrack, zoomable linear history, synced tier filters, single-line Transitus Lucis measurements, and Ava Crescentia XO cards, and refreshed `data/live-history/VENDOR.sha256` (75/75 OK).
Next: Squash-merge PR #52, PR #53, and this stacked PR (`feat/live-deck-ux-xo`) in order into `main`.
Files: js/cygnus-live-{engine,audio,cupola,diagrams,xo}.js, css/cygnus-live.css, audio/*, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: `sha256sum --strict -c data/live-history/VENDOR.sha256` passed (75/75); `uika session check` and `uika encore lint` passed; no new SIM incident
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
