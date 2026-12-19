# Workstack

## Weekly Rank T3 Label (mirror)

From→To: claude.impl → claude.review
Done: Mirrored ad_astra's `promoted_t3_weekly` outcome label and colour in the live viewer and added `docs/T3_WEEKLY_PROMOTION.md` to the ad_astra guide's reading list. No new SIM incident.
Next: Merge after the ad_astra PR, so the guide link resolves.
Files: `js/cygnus-live-diagrams.js`, `js/cygnus-live-analytics.js`, `css/cygnus-live.css`, `docs/ad_astra/index.html`.
Verify: `node --check` on both JS files; ad_astra `node --test tests/js/*.test.mjs` covers the same label code.
Blockers: none.

## Live Viewer Opens on T1 to T3 (mirror)

From→To: claude.impl → claude.review
Done: Mirrored ad_astra's live viewer: the page opens with T0 and closed targets hidden (ALL restores them), and the `closed_below_detection_floor` label and colour. The cygnus-sky.pages.dev methods and candidates links are kept. No new SIM incident.
Next: none.
Files: `js/cygnus-live-diagrams.js`, `js/cygnus-live-analytics.js`, `css/cygnus-live.css`.
Verify: `node --check js/site.js`; headless load of `cygnus-live.html` shows T0, closed and ALL unpressed.
Blockers: none.

## Open

- Owner review of the local `mariyaholic-98` UI/UX + Master Portfolio Sitemap prototype on `feat/modern-ui-prototype` (`http://127.0.0.1:8080/`).
- Mirror `cygnus-live-analytics.js` T2 triage v5 disposition label (`closed_nonpositive_depth` -> `Nonpositive depth`) on `feat/t2-triage-v5-analytics` (base `main`).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Built the PC-9821 Workstation UI/UX, Master Portfolio Sitemap, Edge compatibility fixes, GitHub refresh, and dedicated suite showcase pages (`triad.html` for Yozora v0.2.9 / Kirameki / Omoi and `shimatsu.html` for Tachyon v1.2.1 / Arkos v0.2.0 / CSV & Parquet viewers) with 15 optimized real app graphics (`img/apps/`, 408.7 KB total), four `.suite-bar` suite demarcations on `programs.html`, Lean 4 proofs (`lean-fc-proofs`) on `works.html`, and synced nav/index/launcher routes.
Next: Owner review of `http://127.0.0.1:8080/` (`index.html`, `programs.html`, `triad.html`, `shimatsu.html`, `works.html`, `sitemap.html`) and decision to commit on `feat/modern-ui-prototype`.
Files: css/site.css, js/site.js, index.html, sitemap.html, programs.html, triad.html, shimatsu.html, works.html, hearth.html, arcade.html, marketplace.html, about.html, taste.html, usage.html, method.html, efficiency.html, privacy.html, evidence.html, 404.html, gallery/assets/index-B-7p5Tma.js, img/apps/*, WORKSTACK.md
Verify: `node --check js/site.js`; `git diff --check`; internal link/image/fragment check across all 18 root HTML pages (0 broken); `uika.cmd session check`; headless Edge & Chromium checks across `375px` to `1536px` with 0 console errors, 0 HTTP >= 400, 0 horizontal overflow, and all 30 rendered images loaded; no new SIM incident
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
