# Workstack

## Open

- Compact `Organon Sonorum`, expanded `Transitus Lucis` flush alignment, instrumental-only rubato + fixed-BPM catalog re-render, themed `KO-FI · SUPPORT` button, and Ava XO Ko-fi briefing + audio help (`fix/compact-audio-synth-deck`, base `main`): Vendored updated JS, CSS, strict `cygnus-live.html` CSP, all 21 reworked full + clean-cut tracks, 8 Ava XO voice clips, and refreshed `data/live-history/VENDOR.sha256` (`159/159 OK`).
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored compact `Organon Sonorum` + expanded `Transitus Lucis` flush alignment, themed amber `KO-FI · SUPPORT` button (restoring strict `img-src 'self' data:` CSP), Ava XO Ko-fi briefing + `Organon Sonorum` help card + 8 Kokoro voice clips, and all 21 re-rendered tracks (instrumental-only rubato, fixed-BPM futuristic/horror/synth cadence); refreshed `data/live-history/VENDOR.sha256` (159/159 OK).
Next: Squash-merge PR #62 into `main` so GitHub Pages republishes `cygnus-live.html`.
Files: cygnus-live.html, js/cygnus-live-{audio,diagrams,xo}.js, css/cygnus-live.css, audio/*, audio/xo/*, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: `sha256sum --strict -c data/live-history/VENDOR.sha256` passed (159/159); headless Firefox alignment verified at `1440×1050`; `uika session check` and `uika encore lint` passed; no new SIM incident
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
