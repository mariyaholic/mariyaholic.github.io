# Workstack

## Open

- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Rewrote copy across all 17 main-site pages on docs/site-copy-rewrite to follow ADR-0062 plain prose and the first-person README voice; audited docs/, papers/, and gallery/.
Next: Review the diff on docs/site-copy-rewrite and open a pull request into main when ready.
Files: index.html, works.html, programs.html, marketplace.html, hearth.html, emberkind.html, arcade.html, about.html, persona.html, taste.html, method.html, efficiency.html, privacy.html, evidence.html, colophon.html, sitemap.html, 404.html, WORKSTACK.md
Verify: node --check js/site.js; node --check js/usage.js; uika unmask check; internal link check (all passed)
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
