# Software Security

Version 1.0.1 · December 11, 2026 · 105 pages

The handbook follows security decisions from design review through release and incident recovery. It includes 13 chapters, 55 source notes, and a worked review of a museum archive launch. [Read the handbook](https://handbooks.surfaces.systems/software-security/) · [Daytime, Late night and Markdown downloads](https://handbooks.surfaces.systems/software-security/editions/v1.0.1/)

The introduction follows a signed S3 download through expiry and points to the original accounts of the GitHub and Cloudflare incidents. [Edition changes](edition-changelog.json) · [Retained first edition](https://handbooks.surfaces.systems/software-security/editions/v1.0.0/)

The editable manuscript lives in [source/manuscript.json](source/manuscript.json), with the closing exercise in [source/release-exercise.json](source/release-exercise.json). The [source ledger](evidence/sources.json) records the evidence and its limits. The release retains the reviewed PDF bytes, chapter artwork, reader input, and measured page maps.

From the collection root, run `npm --prefix software-security run validate` to check the frozen package. The collection's `npm run build` assembles the public gallery and the machine-readable Markdown edition.
