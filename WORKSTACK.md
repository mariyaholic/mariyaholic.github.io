# Workstack

## Open

- Cygnus Live Observatory v6 (`feat/cygnus-live-v6-audio`): MuseScore MIDI/MusicXML `Nocturnus Cygni` score rendered with `MuseScore_General_Full.sf3` into self-hosted `.ogg`/`.m4a` loops, plus ON-by-default `cygnus-live-audio.js` with `AUDIO ON / OFF` toggle (`M` key), first-interaction autoplay unlock, and calculation-driven telemetry SFX.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored Cygnus Live Observatory v6 MuseScore audio assets (`cygnus-nocturne.{ogg,m4a,mid,musicxml}`), ON-by-default `cygnus-live-audio.js`, updated `cygnus-live-diagrams.js`, `cygnus-live.css`, and `cygnus-live.html` with matching SHA-256 checksums.
Next: Merge feat/cygnus-live-v6-audio to main and verify live HTTP 200 on mariyaholic.github.io.
Files: cygnus-live.html, js/{cygnus-live-audio.js,cygnus-live-diagrams.js}, css/cygnus-live.css, audio/cygnus-nocturne.{ogg,m4a,mid,musicxml}, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed (12/12); Playwright desktop/mobile audio toggle and HTTP 200 check passed (0 console errors); no new SIM incident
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
