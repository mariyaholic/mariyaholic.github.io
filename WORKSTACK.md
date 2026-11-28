# Workstack

## Open

- GitLab Pages hosting (`feat/gitlab-pages-hosting`): Added `.gitlab-ci.yml` `pages:` job to publish static site assets (excluding agent/internal files) from `mariyaholic-group/mariyaholic.github.io` on `main`.
- Owner review of `docs/site-copy-rewrite` (plain-prose copy pass across all 17 main-site HTML pages).
- Owner review of `proposals/starfire-hearth-refresh/` remains open from PR #9.

```text
From→To: gemini.tower → gemini.review   model: gemini-pro
Done: Added `.gitlab-ci.yml` for GitLab Pages deployment on `main` (copying only public HTML, media, audio, CSS, JS, data, docs, gallery, papers, and studies into `public/`) and configured `gitlab` remote (`git@gitlab.com:mariyaholic-group/mariyaholic.github.io.git`).
Next: Merge the GitLab MR for `feat/gitlab-pages-hosting` into `main` so GitLab Pages builds and serves the site.
Files: .gitlab-ci.yml, WORKSTACK.md
Verify: Local dry-run of the `cp -r` script verified all paths exist; `sha256sum --strict -c data/live-history/VENDOR.sha256` passed (50/50); `uika session check` and `uika encore lint` passed; no new SIM incident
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
