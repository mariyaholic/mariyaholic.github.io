# Workstack

## Open

- Cygnus Live Observatory v3 (`feat/cygnus-live-v3`): standalone full-bleed holistic observatory (`cygnus-live.html`) with 3D ASCII + Bayer stipple shaders and 6 explicit animation FSMs, plus PC-98 token-scoped fixed-height compact strip inside `#w-cygnus` on `index.html`.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Upgraded cygnus-live.html to the standalone full-bleed Cygnus Live Observatory v3 shell with decoupled cygnus-live-font.css, vendored all 7 SHA-256 pinned v3 assets (including cygnus-live-anim.js), scoped cygnus-live-pc98.css to [data-mode="compact"] with reserved strip height to prevent #w-progs overlap, and removed unused js/cygnus-live-boot.js.
Next: Complete gpt-6.2-astra post-fix re-verification and merge feat/cygnus-live-v3 to main.
Files: cygnus-live.html, index.html, css/{cygnus-live.css,cygnus-live-font.css,cygnus-live-pc98.css}, js/{cygnus-live-engine.js,cygnus-live-anim.js,cygnus-live-diagrams.js}, data/live-history/VENDOR.sha256, WORKSTACK.md (deleted js/cygnus-live-boot.js)
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed; Playwright cygnus-live.html check passed (282 cells, 0 HTTP 4xx/5xx, 0 console errors); no new SIM incident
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
