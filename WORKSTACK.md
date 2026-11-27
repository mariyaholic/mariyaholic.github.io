# Workstack

## Open

- Cygnus Live Observatory v2 (`feat/cygnus-live-v2`): hardened Ed25519 live observatory page (`cygnus-live.html`) and compact homepage punch-card strip (`#w-cygnus` in `index.html`).
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Upgraded cygnus-live.html to the hardened Cygnus Live Observatory v2 console (Ed25519 verify-before-parse, 4 interactive ASCII/art diagrams, v6/pre-v6 historical replay, PC-98 token adapter) and added the live/replay punch-card strip and Live nav link to index.html, with SHA-256 pinned vendored assets from ad_astra.
Next: Complete post-fix re-verification and merge feat/cygnus-live-v2 to main.
Files: index.html, cygnus-live.html, css/cygnus-live.css, css/cygnus-live-pc98.css, js/cygnus-live-boot.js, js/cygnus-live-engine.js, js/cygnus-live-diagrams.js, data/live-history/*, WORKSTACK.md (deleted js/cygnus-live.js)
Verify: node --check on all 3 live JS modules; sha256sum match against ad_astra static/history artifacts; no new SIM incident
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
