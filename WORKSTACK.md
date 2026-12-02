# Workstack

## Open

- Owner review of `docs/natural-site-copy` (copy cleanup, removed deprecated pages, Aria WIP banner, placement prices, and pending `/squad` font-system choice).
- Mirror `cygnus-live-analytics.js` T2 triage v4 disposition labels (`t2_archival_ceiling` -> `Archival ceiling`, `t2_held_inconclusive` -> `Held inconclusive`) on `feat/t2-triage-v4-analytics` (base `main`).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Updated index/about/taste/hearth/arcade/marketplace/works/programs copy, removed persona/emberkind/colophon, added Aria WIP construction overlay and Argonaut Oak placement prices, added Encore SIM entry in LEARNINGS.md, and gathered 3 /squad font-system proposals.
Next: User selects font-system option (A, B, or C) and supplies Twitter/X + Ko-fi URLs for about.html before merging docs/natural-site-copy.
Files: index.html, about.html, taste.html, hearth.html, arcade.html, marketplace.html, works.html, programs.html, sitemap.html, 404.html, method.html, efficiency.html, privacy.html, evidence.html, css/site.css, README.md, docs/, papers/, LEARNINGS.md, WORKSTACK.md (deleted persona.html, emberkind.html, colophon.html)
Verify: node --check js/site.js; node --check js/usage.js; uika unmask check; uika encore lint; HTML link check
Blockers: Pending user selection of replacement font system and Twitter/X + Ko-fi URLs
```

## Verification

- `node --check js/site.js` and `node --check js/usage.js` exited 0.
- `uika unmask check` exited 0.
- `uika encore lint` exited 0.
- Internal link check across all HTML files passed with zero broken internal links and zero remaining references to `colophon.html`, `persona.html`, or `emberkind.html`.

## Scope

- `docs/natural-site-copy` updates the main-site pages, adds `.wip-archive` construction overlay styling in `css/site.css`, removes `persona.html`, `emberkind.html`, and `colophon.html` plus dead links across `docs/` and `papers/`, and updates `LEARNINGS.md` and `WORKSTACK.md`.
