# Workstack

## Open

- Cygnus Live UI polish (`fix/live-ui-radar-punchcard-bus`): Vendored updated `js/cygnus-live-diagrams.js`, `js/cygnus-live-anim.js`, and `css/cygnus-live.css` fixing Colab shard headers (`C1`, `C2`), unmarked punch-card cells, live radar dots + active worker beacons, partial-scroll jitter (`overflow-anchor: none` + sticky batch headers), and `Ductus Sidereus` clarity.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored updated `js/cygnus-live-diagrams.js`, `js/cygnus-live-anim.js`, and `css/cygnus-live.css` fixing shard numbering (`C1`/`C2`), partial named batch punch-card fill, live radar target visibility + pulsing worker beacons, partial-scroll jitter, and `Ductus Sidereus` subtitles/tooltips/target details, and refreshed `data/live-history/VENDOR.sha256` (50/50 OK).
Next: Squash-merge GitLab MR !4 (`fix/live-ui-radar-punchcard-bus`) into `main` so GitLab Pages republishes `cygnus-live.html`.
Files: js/cygnus-live-diagrams.js, js/cygnus-live-anim.js, css/cygnus-live.css, data/live-history/VENDOR.sha256, WORKSTACK.md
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
