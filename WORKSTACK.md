# Workstack

## Live Viewer Opens on T1 to T3 (mirror)

From→To: claude.impl → claude.review
Done: Mirrored ad_astra's live viewer: the page opens with T0 and closed targets hidden (ALL restores them), and the `closed_below_detection_floor` label and colour. The cygnus-sky.pages.dev methods and candidates links are kept. No new SIM incident.
Next: none.
Files: `js/cygnus-live-diagrams.js`, `js/cygnus-live-analytics.js`, `css/cygnus-live.css`.
Verify: `node --check js/site.js`; headless load of `cygnus-live.html` shows T0, closed and ALL unpressed.
Blockers: none.

## Open

- Owner review of `feat/project-site-links` (Astra-coordinated linking of all six live repo GitHub Pages sites: `arkos`, `tachyon`, `mh-ticker`, `yozora`, `kirameki`, `starfire_hearth_v2`).
- Mirror `cygnus-live-analytics.js` T2 triage v5 disposition label (`closed_nonpositive_depth` -> `Nonpositive depth`) on `feat/t2-triage-v5-analytics` (base `main`).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Coordinated with Astra (`gpt-6.2-astra`) and implemented unified GitHub Pages links for all six live repo sites (`arkos`, `tachyon`, `mh-ticker`, `yozora`, `kirameki`, `starfire_hearth_v2`) across root showcase pages, banner captions, `sitemap.html`, `marketplace.html`, `docs/index.html`, five `docs/<project>/index.html` guides, and the `/` command launcher in `js/site.js`, using consistent `Product page ↗` / `Play ↗` / `Releases ↗` / `Guide` / `GitHub ↗` labels and accessible names.
Next: Push `feat/project-site-links` and open a PR to `main` on owner approval.
Files: index.html, programs.html, triad.html, shimatsu.html, hearth.html, marketplace.html, sitemap.html, js/site.js, docs/index.html, docs/yozora/index.html, docs/kirameki/index.html, docs/mh-ticker/index.html, docs/tachyon/index.html, docs/starfire_hearth_v2/index.html, WORKSTACK.md
Verify: `node --check js/site.js`; `git diff --check`; internal link/image/fragment check across all 18 root HTML pages and 6 updated docs pages (0 broken); verified all 6 GitHub Pages URLs present and HTTP 200; `uika.cmd session check`; no new SIM incident
Blockers: none
```

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Mirrored `src/cygnus/publish/static/cygnus-live-analytics.js` from `ad_astra` (`feat/t2-triage-v5-hillclimb`) to `js/cygnus-live-analytics.js` so `closed_nonpositive_depth` maps to `Nonpositive depth`.
Next: Merge into `main` so GitHub Pages updates `cygnus-live.html` analytics.
Files: js/cygnus-live-analytics.js, WORKSTACK.md
Verify: `node --check js/cygnus-live-analytics.js`, `git diff --check`, `uika session check`, `uika encore lint LEARNINGS.md`; no new SIM incident
Blockers: none
```

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Mirrored the updated Cygnus Live static console (`js/cygnus-live-{engine,diagrams,xo}.js`, `css/cygnus-live.css`) from `ad_astra` branch `feat/live-tabula-depth-footer` while preserving `cygnus-sky.pages.dev` absolute wiki links in `js/cygnus-live-diagrams.js`; no new SIM incident.
Next: Merge after the matching `ad_astra` PR is reviewed and approved.
Files: js/cygnus-live-engine.js, js/cygnus-live-diagrams.js, js/cygnus-live-xo.js, css/cygnus-live.css, WORKSTACK.md
Verify: node --check on all 3 JS files; git diff --check; uika session check; uika encore lint LEARNINGS.md; full 277-test JS suite + headless Chrome layout verification passed in ad_astra
Blockers: none
```

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Updated main-site copy, removed persona/emberkind/colophon, added Aria WIP construction overlay and Argonaut Oak placement prices, swapped the font system to Shippori Mincho 600 + Monaspace Radon (upright) + M PLUS 2 + Monaspace Krypton v1.400 (0.62em), added GitHub, X (@ehh_ssu), and Ko-fi (fuwaaya) links to about.html and index.html, and fixed the #w-cygnus compact strip overflow in css/cygnus-live-pc98.css.
Next: Merge docs/natural-site-copy on owner approval.
Files: index.html, about.html, taste.html, hearth.html, arcade.html, marketplace.html, works.html, programs.html, sitemap.html, 404.html, method.html, efficiency.html, privacy.html, evidence.html, usage.html, css/site.css, css/cygnus-live-pc98.css, fonts/*, README.md, docs/, papers/, LEARNINGS.md, WORKSTACK.md (deleted persona.html, emberkind.html, colophon.html)
Verify: uika unmask check; uika encore lint; headless Chromium checks on index.html and about.html at 1440px and 375px
Blockers: none
```

## Verification

- `node --check js/site.js` and `node --check js/usage.js` exited 0.
- `uika unmask check` exited 0.
- `uika encore lint` exited 0.
- Internal link check across all HTML files passed with zero broken internal links and zero remaining references to `colophon.html`, `persona.html`, or `emberkind.html`.
- Headless Chromium check over local HTTP on `index.html`, `works.html`, `programs.html`, `hearth.html`, and `marketplace.html`: 0 console errors, 0 page errors, 0 HTTP >= 400 responses, 0 external font requests, all 4 new font families loaded, and 0 horizontal overflow at 1440 px and 375 px.

## Scope

- `docs/natural-site-copy` updates the main-site pages, installs the self-hosted Shippori Mincho / Monaspace Radon / M PLUS 2 / Monaspace Krypton v1.400 font stack in `fonts/`, `css/site.css`, `css/cygnus-live-pc98.css`, and page preloads, adds `.wip-archive` construction overlay styling, removes `persona.html`, `emberkind.html`, and `colophon.html` plus dead links across `docs/` and `papers/`, and updates `LEARNINGS.md` and `WORKSTACK.md`.
