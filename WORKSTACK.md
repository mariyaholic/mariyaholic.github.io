# Workstack

## Open

- Cygnus Live Observatory v4 (`feat/cygnus-live-v4`): full-page animated cosmic backdrop (`createBackdropFSM`), self-hosted Oxanium + Share Tech Mono sci-fi font pair, flush mechanical `LIVE | REPLAY` hardware rocker switch, translucent obsidian deck, trimmed instrument copy, and removed bottom ledger drawer.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Upgraded cygnus-live.html to v4 with self-hosted Oxanium + Share Tech Mono fonts, full-page animated cosmic backdrop, mechanical LIVE/REPLAY rocker switch, translucent obsidian deck, minimal instrument copy, and SHA-256 pinned vendored assets from ad_astra.
Next: Complete gpt-6.2-astra re-verification and merge feat/cygnus-live-v4 to main.
Files: cygnus-live.html, css/{cygnus-live.css,cygnus-live-font.css}, fonts/{Oxanium-Medium.woff2,Oxanium-SemiBold.woff2,ShareTechMono-Regular.woff2}, js/{cygnus-live-engine.js,cygnus-live-anim.js,cygnus-live-diagrams.js}, data/live-history/VENDOR.sha256, WORKSTACK.md
Verify: sha256sum --strict -c data/live-history/VENDOR.sha256 passed (7/7); Playwright visual check on cygnus-live.html passed (backdrop=1, ledger=0, 0 HTTP 4xx/5xx, 0 console errors); no new SIM incident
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
