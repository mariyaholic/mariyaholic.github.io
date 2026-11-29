# Workstack

## Open

- Cygnus Live viewer, `/targets` hydration, UX polish & brute-force state-machine hardening (`feat/live-viewer-ux-audit`): Vendored updated `js/cygnus-live-{engine,diagrams,anim,cupola}.js` and `css/cygnus-live.css` from `/squad code codex` (fixing `Transitus Lucis` for new and past-batch targets, **Unpin / Follow Latest**, summary cell readouts, bounded `/targets` hydration, all 18 state-machine checks, and 4 fuzzer-caught bugs).
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Vendored updated `js/cygnus-live-{engine,diagrams,anim,cupola}.js` and `css/cygnus-live.css` from the `/squad code codex` live viewer, UX polish, and brute-force state-machine hardening pass, and refreshed `data/live-history/VENDOR.sha256` (50/50 OK).
Next: Squash-merge the GitHub PR (`feat/live-viewer-ux-audit`) into `main` so GitHub Pages republishes `cygnus-live.html`.
Files: js/cygnus-live-{engine,diagrams,anim,cupola}.js, css/cygnus-live.css, data/live-history/VENDOR.sha256, WORKSTACK.md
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
