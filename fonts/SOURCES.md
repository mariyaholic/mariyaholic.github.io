# fonts/: files, sources and licences (rev 8)

`css/site.css` loads every main-site face from this folder by relative URL (`fonts/...`), always with `font-display: swap`. Nothing is fetched from a CDN.
Earlier versions of this file: `SOURCES.v5.md` (rev 5), `SOURCES.v4.md`, `SOURCES.v3.md`.

## Main site font system (`mariyaholic-98`, rev 8)

| File | Family | Source | Licence | Bytes | Used by |
|---|---|---|---|---|---|
| `ShipporiMincho-SemiBold.subset.woff2` | Shippori Mincho 600, **subset**: `U+0020-007E, U+00A0-00FF, U+2013-2014, U+2018-2019, U+201C-201D, U+2026, U+2190-2199, U+2212, U+25C6, U+26A0, U+2661` | Subsetted with `pyftsubset` from `google/fonts` `ofl/shipporimincho/ShipporiMincho-SemiBold.ttf` | SIL OFL 1.1 (`ShipporiMincho-OFL.txt`); no RFN. Change notice: "subset of Shippori Mincho" | 32,696 | `--f-display`: headings (`h1`–`h3`), `.project-name`, `.number-plate`, `.fact strong` |
| `ShipporiMincho-OFL.txt` | licence text | `google/fonts` `ofl/shipporimincho/OFL.txt` | SIL OFL 1.1 | 4,399 | keep beside the fonts |
| `MonaspaceRadon-Var.woff2` | Monaspace Radon, variable wght 200–800 (used upright, `font-style: normal`) | Unmodified upstream variable webfont from `githubnext/monaspace` release `v1.400` (`monaspace-webfont-variable-v1.400.zip`) | SIL OFL 1.1 (`Monaspace-OFL.txt`); RFN: "Monaspace", "Radon" (kept unmodified) | 796,308 | `--f-voice`: `em` accents inside headings |
| `MPLUS2.subset.woff2` | M PLUS 2, variable wght 100–900, **subset**: `U+0020-007E, U+00A0-00FF, U+2013-2014, U+2018-2019, U+201C-201D, U+2026, U+2190-2199, U+2212, U+2264-2265, U+25C6, U+26A0, U+2661, U+300C-300D, U+98A8` | Subsetted with `pyftsubset` from `google/fonts` `ofl/mplus2/MPLUS2[wght].ttf` | SIL OFL 1.1 (`MPLUS2-OFL.txt`); no RFN. Change notice: "subset of M PLUS 2" | 33,560 | `--f-body`: body copy |
| `MPLUS2-OFL.txt` | licence text | `google/fonts` `ofl/mplus2/OFL.txt` | SIL OFL 1.1 | 4,387 | keep beside the fonts |
| `MonaspaceKrypton-Var.woff2` | Monaspace Krypton, variable wght 200–800 (`0.62em` advance width; complete Basic Latin, Greek `α–κ`, Box Drawing `U+2500-257F`, Block Elements `U+2580-259F`) | Unmodified upstream variable webfont from `githubnext/monaspace` release `v1.400` (`monaspace-webfont-variable-v1.400.zip`) | SIL OFL 1.1 (`Monaspace-OFL.txt`); RFN: "Monaspace", "Krypton" (kept unmodified) | 445,408 | `--f-ui` & `--f-mono`: header, window title bars, tables, buttons, ASCII star charts & ticker |
| `Monaspace-OFL.txt` | licence text | `githubnext/monaspace` `LICENSE` | SIL OFL 1.1 | 4,479 | keep beside the fonts |

### Rev 8 subset commands (`fonttools`)
```
pyftsubset ShipporiMincho-SemiBold.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-2019,U+201C-201D,U+2026,U+2190-2199,U+2212,U+25C6,U+26A0,U+2661" \
  --flavor=woff2 --layout-features="*" \
  --output-file=ShipporiMincho-SemiBold.subset.woff2

pyftsubset MPLUS2-wght.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-2019,U+201C-201D,U+2026,U+2190-2199,U+2212,U+2264-2265,U+25C6,U+26A0,U+2661,U+300C-300D,U+98A8" \
  --flavor=woff2 --layout-features="*" \
  --output-file=MPLUS2.subset.woff2
```

## Legacy and specialized font files kept in `fonts/` (`studies/`, `cygnus-live.html`, rev 6)

`studies/*.html` still reference `DepartureMono-Regular.woff2` and `JetBrainsMono-ascii.subset.woff2`; `cygnus-live.html` uses `Strait-Regular*.woff2`, `Dosis-ExtraLight*.woff2`, and `MeasureSymbols-Regular.woff2` via `css/cygnus-live-font.css`.

**Byte sizes:** sizes marked *(rev 6, measured)* were measured by Ava on the box (fonttools) for the rev 6 brief. Sizes marked *(v4 listing)* are the upstream sizes recorded in `SOURCES.v4.md`. Licence statements rest on the licence files in this folder.

| File | Family | Source | Licence | Bytes | Used by |
|---|---|---|---|---|---|
| `Fraunces.woff2` | Fraunces, upright, variable wght 100–900 | Copied from `confluence/site/confluence-assets/fraunces.woff2`. Per `confluence/site/CONFLUENCE_REVIEW.md`, a Google Fonts variable Latin subset, self-hosted. Upstream: Undercase Type, github.com/undercasetype/Fraunces | SIL OFL 1.1, "Copyright 2018 The Fraunces Project Authors" (`Fraunces-OFL.txt`); no RFN | 67,304 *(rev 6, measured)* | **Light**: display, h1–h3, wordmark, strip |
| `Fraunces-Italic.woff2` | Fraunces, italic, variable wght 100–900 | Copied from `confluence/site/confluence-assets/fraunces-italic.woff2` | SIL OFL 1.1 (`Fraunces-OFL.txt`) | 81,520 *(rev 6, measured)* | **Light**: italic second line, italic `em` in headings |
| `Fraunces-OFL.txt` | licence text | Copy of `confluence/site/confluence-assets/fraunces-OFL.txt` | n/a | not measured | keep beside the fonts |
| `Newsreader.woff2` | Newsreader, variable wght 300–700 | Copied from `confluence/site/confluence-assets/newsreader.woff2` (Google Fonts variable Latin subset). Upstream: Production Type, github.com/productiontype/Newsreader | SIL OFL 1.1, "Copyright 2020 The Newsreader Project Authors" (`Newsreader-OFL.txt`); no RFN | 132,000 *(rev 6, measured)* | **Both views**: body text |
| `Newsreader-OFL.txt` | licence text | Copy of `confluence/site/confluence-assets/newsreader-OFL.txt` | n/a | not measured | keep beside the fonts |
| `MajorMonoDisplay-Regular.subset.woff2` | Major Mono Display 400, **subset**: U+0020–007E, U+00B7, U+2013–2014, **U+2190–2199 (arrows, new in rev 6)** | **Regenerated by Ava on the box for rev 6** from the TTF below (command below) | SIL OFL 1.1, no RFN, "Copyright 2018 The Major Mono Project Authors" (`MajorMonoDisplay-OFL.txt`). Change notice: "subset of Major Mono Display" | 10,408 *(rev 6, measured)* | **Night**: display, headlines, wordmark, strip (≥ 20 px, set lowercase) |
| `MajorMonoDisplay-Regular.subset.v5.woff2` | earlier version of the subset above (no arrows) | rev 3–5 build | as above | 10,108 *(rev 5 brief)* | not referenced; kept as the previous version |
| `MajorMonoDisplay-Regular.ttf` | Major Mono Display 400, full | google/fonts `ofl/majormonodisplay/MajorMonoDisplay-Regular.ttf` (upstream github.com/googlefonts/majormono) | SIL OFL 1.1, no RFN | 126,788 *(v4 listing)* | **Night**: fallback `src` only |
| `MajorMonoDisplay-OFL.txt` | licence text | google/fonts `ofl/majormonodisplay/OFL.txt` | n/a | not measured | keep beside the fonts |
| `SpecialElite-Regular.subset.woff2` | Special Elite 400, **subset**: Basic Latin + `· – — ‘ ’ “ ” …` | Generated locally from the TTF below (command below) | **Apache License 2.0** (`SpecialElite-LICENSE.txt`). §4 change notice: "subset of Special Elite" (now on the sheet's Credits section and footer) | 37,908 *(rev 6, measured)* | **Night**: h1 second line, heading `em`, labels, UI, stamps, captions, quote |
| `SpecialElite-Regular.ttf` | Special Elite 400, full | Google Fonts `apache/specialelite` (designer: Astigmatic) | Apache License 2.0 | not measured | **Night**: fallback `src` only |
| `SpecialElite-LICENSE.txt` | licence text | Apache License 2.0 full text | n/a | not measured | keep beside the fonts |
| `JetBrainsMono-ascii.subset.woff2` | JetBrains Mono, variable wght 100–800 kept, **subset**: 279 glyphs. Unicodes U+0020–007E, U+00A0, U+00B0, U+00B7, U+00D7, U+2013, U+2014, U+2018, U+2019, U+201C, U+201D, U+2026, U+2190–2199, U+2212, U+2264, U+2265, U+2500–257F, U+2580–259F. Hinting stripped, no layout features | **Made by Ava on the box for rev 6** from `JetBrainsMono-VariableFont_wght.ttf` (command below) | SIL OFL 1.1, "Copyright 2020 The JetBrains Mono Project Authors" (`JetBrainsMono-OFL.txt`); no RFN. Change notice: "subset of JetBrains Mono" | 15,176 *(rev 6, measured)* | **Both views**: ASCII art and code (`"JetBrains Mono"` face), and ↗ → arrows in all text (`Arrows` face, `unicode-range: U+00B0,U+00D7,U+2190-2199,U+2212,U+2264-2265`, same file) |
| `JetBrainsMono-VariableFont_wght.ttf` | JetBrains Mono, variable wght 100–800, full | Copied from the render box's system fonts (not downloaded). Upstream: JetBrains, github.com/JetBrains/JetBrainsMono | SIL OFL 1.1 (`JetBrainsMono-OFL.txt`) | 189,028 *(rev 5 brief)* | **Both views**: fallback `src` only (browsers without woff2) |
| `JetBrainsMono-OFL.txt` | licence text | Upstream `OFL.txt` from github.com/JetBrains/JetBrainsMono (master), fetched by Ava for rev 6. "Copyright 2020 The JetBrains Mono Project Authors"; no Reserved Font Name | n/a | 4,399 *(rev 6, measured)* | keep beside the fonts |
| `DepartureMono-Regular.woff2` | Departure Mono 400 | github.com/rektdeckard/departure-mono `public/assets/` (v1.500) | SIL OFL 1.1, no RFN, "Copyright 2022–2024 Helena Zhang" (`DepartureMono-OFL.txt`) | 22,496 *(rev 6 brief)* | **Both views**: ASCII fallback only (fetched only for a glyph outside the JetBrains subset) |
| `DepartureMono-Regular.otf` | Departure Mono 400 | same repo | SIL OFL 1.1 | 84,480 *(v4 listing)* | fallback `src` for the above |
| `DepartureMono-OFL.txt` | licence text | same repo, `public/assets/LICENSE` | n/a | not measured | keep beside the fonts |
| `SOURCES.md`, `SOURCES.v5.md`, `SOURCES.v4.md`, `SOURCES.v3.md` | docs | n/a | n/a | n/a | n/a |

Every face has an `@font-face` with `font-display: swap`. Fraunces and Newsreader use one `src`. Major Mono Display, Special Elite, JetBrains Mono, Arrows and Departure Mono use woff2 first, then TTF/OTF. Major Mono, Special Elite, JetBrains Mono and Arrows carry a `unicode-range` that matches their subset.

### Earlier versions kept in the project
- `fonts/MajorMonoDisplay-Regular.subset.v5.woff2`: the rev 3–5 Major Mono subset (no arrows).
- `fonts/SOURCES.v5.md`: this file at rev 5.
- `../design-sheet.v5.html`, `../DESIGN_SHEET.v5.md`, and the rev 5 renders `../design-sheet-*.v5.png`, `../design-sheet-motion.v5.mp4`, `../design-sheet-motion.v5.gif`.

### To-do
1. ~~**JetBrains Mono OFL text is missing from `fonts/`.**~~ **Done (rev 6):** `JetBrainsMono-OFL.txt`, 4,399 B, upstream `OFL.txt`.
2. ~~**Subset JetBrains Mono** to woff2, target ≤ 30 KB.~~ **Done (rev 6):** `JetBrainsMono-ascii.subset.woff2`, 15,176 B.
3. **Re-measure the files still marked *(v4 listing)* or "not measured"**, and byte-compare `Fraunces*.woff2` / `Newsreader.woff2` with the `confluence-assets` originals once a shell is available.
4. **Carry the Credits table to the live colophon** (change notices for all three subsets: Special Elite under Apache 2.0 §4; Major Mono Display and JetBrains Mono as OFL modified versions). On the sheet this is done (§07, footer).

### Subset commands (fonttools; run outside any download directory)
```
pyftsubset MajorMonoDisplay-Regular.ttf \
  --unicodes="U+0020-007E,U+00B7,U+2013,U+2014,U+2190-2199" \
  --flavor=woff2 --layout-features='*' \
  --output-file=MajorMonoDisplay-Regular.subset.woff2
  # rev 6 adds U+2190-2199. Flags other than --unicodes are as in rev 3; Ava ran the rev 6 build on the box.

pyftsubset SpecialElite-Regular.ttf \
  --unicodes="U+0020-007E,U+00B7,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026" \
  --flavor=woff2 --layout-features='*' \
  --output-file=SpecialElite-Regular.subset.woff2

pyftsubset JetBrainsMono-VariableFont_wght.ttf \
  --unicodes="U+0020-007E,U+00A0,U+00B0,U+00B7,U+00D7,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+2190-2199,U+2212,U+2264,U+2265,U+2500-257F,U+2580-259F" \
  --flavor=woff2 --layout-features='' --no-hinting \
  --output-file=JetBrainsMono-ascii.subset.woff2
  # done by Ava on the box for rev 6: 15,176 B, 279 glyphs, wght 100-800 kept
```

### Fonts per view
- **Light:** Fraunces, Fraunces italic, Newsreader. Labels and UI use system Arial (not loaded). Pages with ↗ / → or ASCII add the JetBrains Mono subset (once; it serves both the Arrows and JetBrains Mono faces).
- **Night:** Major Mono Display, Special Elite, Newsreader. Pages with arrows or ASCII add the JetBrains Mono subset.
- **Never for ASCII:** Major Mono Display and Special Elite (no block or box glyphs).

## Checked earlier and not used (from rev 3/4)
- VT323 (OFL 1.1): allowed, not chosen.
- Share Tech Mono (OFL 1.1 **with RFN "Share"**): a subset would have to be renamed; not chosen.
- Space Mono (OFL 1.1, no RFN): allowed, not chosen.
- Cinzel and Outfit (rev 3/4 canon faces): replaced in rev 5 by the Confluence faces. Not in this folder.

## Forbidden: never download, place in this folder, or use

Fonts attributed (by fans, unverified) to the show that rev 3/4 referenced. Licences were checked at the rights holders' pages in rev 3 (see `SOURCES.v4.md` for quotes and URLs).

| Font | Rights holder | Why it is forbidden |
|---|---|---|
| **Narrowband Prime** | Image Club (sold via MyFonts) | Commercial; a web licence would have to be bought. Even then it would imitate the show's logo. Free "Narrowband Prime ICG" copies are not usable. |
| **Trixie / TrixieCyr** (now LTR NCND) | Erik van Blokland / LettError | Commercial web licence per domain. The free "TrixieCyr Plain" copies have no authorisation from the rights holder, and it would also imitate the logo. |
| **LoveLetter TW** | Dixie's Delights (1996) | Shareware with no stated web-embedding terms. Off-limits unless the author grants web use in writing. |
| "Lain Font" (ErgoHiki, fan font) | fan | Freeware, non-commercial; web embedding not addressed; franchise-named. |
| The show's logo or wordmark composition, or any imitation | franchise | Off-limits whatever the font licence. |
