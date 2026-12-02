<!-- encore:sim -->
# Learnings (Encore SIM Memory, ADR-0071)

New entries follow the Structured Incident Memory schema (`arXiv:2611.18856v1`):
`Area` (`skills|video|deploy|design|state-machines|delegation|cli|security|data`), `Problem cluster`, `Root cause`, `Rationale`, `Predicted vs observed`, and `Provenance`.

### Website copy overreporting and template-card sprawl
- **Area:** design
- **Problem cluster:** Personal-site pages accumulated defensive disclaimers ("neither app is code-signed / SmartScreen", "free with ads / ad-free / Android", "self-contained / no backend", "nothing for sale yet") and uniform 4-card `.manifest` grids even on casual or non-technical pages.
- **Root cause:** Earlier copy passes ported internal governance/compliance disclaimers and documentation-style structure onto public personal pages, then rewrote them in place without removing unnecessary sections or cards.
- **Rationale:** Personal-site pages should state what a project is warmly and concisely, show real prices or links when available, and omit internal release-gating disclaimers and filler cards. Keep compliance notes in repo governance docs, not consumer pages.
- **Predicted vs observed:** Predicted that removing banned ADR-0062 prose patterns alone would make the site feel natural; observed that the copy still read rigid and overreported until defensive disclaimers, deprecated pages (`persona`, `emberkind`), and filler cards were deleted outright.
- **Provenance:** Manager review on `docs/natural-site-copy`, 2026-12-02.

