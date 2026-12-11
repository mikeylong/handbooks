# Introduction heading review

**Both 104-page PDFs pass.** I inspected physical pages 2 and 3 at 840 × 1190 pixels in Daytime and Late-night using Apple PDFKit and Poppler. “How do we know?” fits on one line on folio ii. The introduction’s four paragraphs fit comfortably below it. The first Contents row prints the same title and folio. Both links in that row and the matching PDF bookmark lead to physical page 2.

Compared with `2026-12-10-citation-links`, the only text edit is the heading and its Contents entry. The other 76 bookmarks have identical titles and destinations. Pages 2 and 3 account for all eight changed proofs across the four render sets. The other 408 PNGs match byte for byte.

Each PDF preserves the exact destinations of all 149 body citations and all 55 source entries. The shorter heading moves the three introductory citations up with the text. PDFKit verified 711 character hits and 112 bibliography hits per appearance. The 26 neighboring pairs resolve individually, and `[S14]` on folio ii still reaches the NIST entry on folio 97.

| Final PDF | SHA-256 |
| --- | --- |
| Daytime | `2fd7875edf5104741d1c0037280fce4bb824081d415220089469a513dbbed2cb` |
| Late-night | `a26771ca78774f9eca369ddfac8fd1634e609c08758f2777047c5c8a7fea6ca5` |
