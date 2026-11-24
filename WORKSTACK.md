# Workstack

## Open

- Review and merge PR for `feat/gallery-neon` adding Gemini 4 Neon (`PL-38`) and synced navigation to `gallery/`.
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.impl → gemini.review   model: gemini
Done: Added Gemini 4 Neon (PL-38), synced Papers in gallery nav, fixed TopBar width and modal view-transition bleed, updated counts to 38/74, and rebuilt gallery/.
Next: Review the feat/gallery-neon diff and merge the pull request into main.
Files: gallery/, index.html, works.html, sitemap.html, img/gallery.png, img/98/gallery.png, WORKSTACK.md
Verify: node --check js/site.js
Blockers: none
```

## Verification

- `imagegen/gallery`: `npm run typecheck`, `npm run lint`, `npx vitest run` (3 files, 19/19), and `npm run build` (`38 active series (74 active plates, 2 queued) + 4 archive studies = 78 disk files`) exited 0.
- `node --check js/site.js` exited 0.
- Headless Chromium checks over a local HTTP server exited 0: `0` console errors, `0` page errors, `0` local HTTP >= 400 responses, `0` external requests on `works.html`, `sitemap.html`, `colophon.html`, and `gallery/`, `0` broken images (`39` initial gallery images decoded), `0` horizontal overflow at `1440x900`, `1280x800`, and `375x812`, unclipped TopBar nav with `Papers` (`sw=537, cw=537`), `Gemini 4 · Neon (Elemental Series)` in the hero easel, working `Compare V1 & V2` (`2` images), `Darkroom` toggle, `/` search, and `Escape` close.
- No new SIM incident (`LEARNINGS.md` unchanged).

## Scope

- `feat/gallery-neon` updates `gallery/` (`index.html`, bundled CSS/JS, `gemini_4_neon_v1` and `gemini_4_neon_v2` WebP plates), `img/gallery.png`, `img/98/gallery.png`, gallery counts on `index.html`, `works.html`, and `sitemap.html`, and this `WORKSTACK.md`.
