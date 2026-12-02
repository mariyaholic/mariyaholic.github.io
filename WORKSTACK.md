# Workstack

## Open

- Owner review of `docs/natural-site-copy` (copy cleanup, removed deprecated pages, Aria WIP banner, placement prices, and new self-hosted font system: Shippori Mincho 600, Monaspace Radon upright, M PLUS 2, Monaspace Krypton v1.400).
- Mirror `cygnus-live-analytics.js` T2 triage v4 disposition labels (`t2_archival_ceiling` -> `Archival ceiling`, `t2_held_inconclusive` -> `Held inconclusive`) on `feat/t2-triage-v4-analytics` (base `main`).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Updated main-site copy, removed persona/emberkind/colophon, added Aria WIP construction overlay and Argonaut Oak placement prices, swapped the font system to Shippori Mincho 600 + Monaspace Radon (upright) + M PLUS 2 + Monaspace Krypton v1.400 (0.62em), updated preloads and fonts/SOURCES.md, and verified live pages in headless Chromium.
Next: Supply Twitter/X and Ko-fi URLs for about.html (or merge docs/natural-site-copy as-is).
Files: index.html, about.html, taste.html, hearth.html, arcade.html, marketplace.html, works.html, programs.html, sitemap.html, 404.html, method.html, efficiency.html, privacy.html, evidence.html, usage.html, css/site.css, css/cygnus-live-pc98.css, fonts/*, README.md, docs/, papers/, LEARNINGS.md, WORKSTACK.md (deleted persona.html, emberkind.html, colophon.html)
Verify: node --check js/site.js; node --check js/usage.js; uika unmask check; uika encore lint; HTML link check; headless Chromium render + font load + 0 overflow checks
Blockers: Pending optional Twitter/X and Ko-fi URLs for about.html
```

## Verification

- `node --check js/site.js` and `node --check js/usage.js` exited 0.
- `uika unmask check` exited 0.
- `uika encore lint` exited 0.
- Internal link check across all HTML files passed with zero broken internal links and zero remaining references to `colophon.html`, `persona.html`, or `emberkind.html`.
- Headless Chromium check over local HTTP on `index.html`, `works.html`, `programs.html`, `hearth.html`, and `marketplace.html`: 0 console errors, 0 page errors, 0 HTTP >= 400 responses, 0 external font requests, all 4 new font families loaded, and 0 horizontal overflow at 1440 px and 375 px.

## Scope

- `docs/natural-site-copy` updates the main-site pages, installs the self-hosted Shippori Mincho / Monaspace Radon / M PLUS 2 / Monaspace Krypton v1.400 font stack in `fonts/`, `css/site.css`, `css/cygnus-live-pc98.css`, and page preloads, adds `.wip-archive` construction overlay styling, removes `persona.html`, `emberkind.html`, and `colophon.html` plus dead links across `docs/` and `papers/`, and updates `LEARNINGS.md` and `WORKSTACK.md`.
