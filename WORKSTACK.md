# Workstack

## Open

- Cygnus Live Observatory v8 (`feat/cygnus-live-v8-music`): Multi-genre overhaul of all 9 MuseScore General SF3 tracks (Solo Piano, Symphonic Orchestra, 7/8 Silent Suspense, Cosmic Horror, 5/4 Futuristic Sci-Fi, 118 BPM Cyberpunk, Cathedral Organ, 128 BPM Cyber Matrix, Cyber Horror) with `[Genre]` labels in the toolbar selector.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored Cygnus Live Observatory v8 multi-genre MuseScore SF3 audio tracks, manifest, and genre-labeled soundtrack selector (`cygnus-live-audio.js`, `cygnus-live-diagrams.js`) with 50/50 matching SHA-256 checksums.
Next: Merge feat/cygnus-live-v8-music to main and verify live HTTP 200 on mariyaholic.github.io.
Files: audio/*, js/{cygnus-live-audio.js,cygnus-live-diagrams.js}, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed (50/50); uika session check and encore lint passed; no new SIM incident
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
