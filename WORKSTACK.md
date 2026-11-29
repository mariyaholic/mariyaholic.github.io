# Workstack

## Open

- Epoch-ms frame counter fix & `Sphaera Caelestis` 2D/3D segmented switch, container zoom, and reset (`fix/epoch-seq-frame-count`, base `main`): Vendored updated `js/cygnus-live-{engine,anim,diagrams}.js` and `css/cygnus-live.css`, and refreshed `data/live-history/VENDOR.sha256` (`91/91 OK`).
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored updated `js/cygnus-live-{engine,anim,diagrams}.js` and `css/cygnus-live.css` fixing epoch-ms `seq` frame counts and upgrading `Sphaera Caelestis` with a segmented `2D RADAR | 3D GLOBE` switch, cursor-in-container wheel zoom in both 2D and 3D modes, `−`/`+` zoom buttons, and a `RESET` button; refreshed `data/live-history/VENDOR.sha256` (91/91 OK).
Next: Squash-merge into `main` so GitHub Pages republishes `cygnus-live.html`.
Files: js/cygnus-live-{engine,anim,diagrams}.js, css/cygnus-live.css, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: `sha256sum --strict -c data/live-history/VENDOR.sha256` passed (91/91); `uika session check` and `uika encore lint` passed; no new SIM incident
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
