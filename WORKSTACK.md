# Workstack

## Open

- Cygnus Live Observatory v7 (`feat/cygnus-live-v7-cupola`): 9-track MuseScore General SF3 catalogue (`Celestial Lore` + `Frontier Deities`), verified 8,404 Yale Bright Stars + 12,288 Gaia DR3 Milky Way backdrop, Braille/depth ASCII shaders, lazy-loaded full-screen 3D floating Space Observatory Cupola (pinned self-hosted Three.js 0.170.0), and `cygnus.live_frame/3` direct SSE client support.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored Cygnus Live Observatory v7 assets (9 MuseScore SF3 themes + manifest, Yale/Gaia binary sky catalogue, self-hosted Three.js 0.170.0, cygnus-live-cupola.js, updated engine/anim/audio/diagrams/CSS, and cygnus-live.html) with 50/50 matching SHA-256 checksums.
Next: Merge feat/cygnus-live-v7-cupola to main and verify live HTTP 200 on mariyaholic.github.io.
Files: cygnus-live.html, js/{cygnus-live-engine.js,cygnus-live-anim.js,cygnus-live-audio.js,cygnus-live-cupola.js,cygnus-live-diagrams.js}, js/sky/*, js/vendor/*, css/cygnus-live.css, audio/*, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed (50/50); Playwright desktop 2D Console, WebGL 3D Cupola, and mobile checks passed; uika session check and encore lint passed; no new SIM incident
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
