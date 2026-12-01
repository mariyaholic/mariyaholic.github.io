# Workstack

## Open

- Mirror `cygnus-live-analytics.js` T2 triage v5 disposition label (`closed_nonpositive_depth` -> `Nonpositive depth`) on `feat/t2-triage-v5-analytics` (base `main`).
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Mirrored `src/cygnus/publish/static/cygnus-live-analytics.js` from `ad_astra` (`feat/t2-triage-v5-hillclimb`) to `js/cygnus-live-analytics.js` so `closed_nonpositive_depth` maps to `Nonpositive depth`.
Next: Review and merge the PR into `main` so GitHub Pages updates `cygnus-live.html` analytics.
Files: js/cygnus-live-analytics.js, WORKSTACK.md
Verify: `node --check js/cygnus-live-analytics.js`, `git diff --check`, `uika session check`, `uika encore lint LEARNINGS.md`; no new SIM incident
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
