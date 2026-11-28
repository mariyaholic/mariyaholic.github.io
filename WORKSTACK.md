# Workstack

## Open

- Cygnus Live Observatory v5 (`feat/cygnus-live-v5`): Latin astronomical panel headings (`SPHAERA CAELESTIS`, `TRANSITUS LUCIS`, `TABULA STELLARUM`, `DUCTUS SIDEREUS`) and calculation-driven motion across the instrument bus, health freshness trace, IAU GMST backdrop, and astrolabe rim arc.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored Cygnus Live Observatory v5 JS modules (Latin panel headings and calculation-driven bus, freshness waveform, GMST backdrop, and astrolabe telemetry) with matching SHA-256 checksums.
Next: Complete gpt-6.2-astra verification and merge feat/cygnus-live-v5 to main.
Files: js/{cygnus-live-engine.js,cygnus-live-anim.js,cygnus-live-diagrams.js}, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed (7/7); Playwright visual check passed (0 HTTP 4xx/5xx, 0 console errors); no new SIM incident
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
