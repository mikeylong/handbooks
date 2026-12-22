# Evidence review for The Next Decision

Edition 2.0.0 · Checked December 19, 2026 Pacific · **Approved December 21, 2026 Pacific**

The [ledger](ledger.csv) traces 15 citations in the [manuscript](../source/manuscript.json) to 13 studio and publisher records. The [register](sources.json) also records each section, paragraph, source locator, access method and limitation. A disposition of accepted means that the source supports the observation within the stated limits. The review covered all 13 records and their limits.

## Four additions

| Record | What the account supports | Where to stop |
| --- | --- | --- |
| S15 · [Repair Node prototype](https://www.teamfortress.com/post.php?id=3539) · March 2, 2010 | Valve tried diminishing returns on overlapping repairs. When Engineers gave up Teleporters, attackers struggled to hold gains and matches ran longer. Valve cut the prototype. | Losing the Teleporter was one of several problems. The account supplies no measured cost per trip. |
| S16 · [Viaduct](https://www.teamfortress.com/post.php?id=2754) · August 21, 2009 | Players returned to the point before the capturing team had much room to organize. Valve added space at the respawn rooms and moved starts farther away. | The retrospective supplies no before-and-after times. Both Valve records describe specific builds. |
| S17 · [SpyParty timing report, archived](https://web.archive.org/web/20260606010802/http://www.spyparty.com/2011/02/12/action-test-seduce-target-and-new-maps-playtest-reports/) · February 12, 2011 | A good result in the **January** trial could hide a mission’s giveaway. The report describes the Sniper watching for unusually purposeful behavior. The linked [January 4 design note](https://web.archive.org/web/20260606021358/http://www.spyparty.com/2011/01/04/how-i-celebrated-the-igf-nomination/) confirms the timed button press. | The report separates this trial from February’s map and mission tests. Some missions still gave clues. The report supplies no detection rate. |
| S18 · [The Presence](https://purplelanterngames.com/2023/12/16/the-path-of-development/) · December 16, 2023 | A shared-room speech rule led some players to walk over just to talk. Some felt left out when alone. The designer later allowed speech across one doorway. | The account gives no measured effect of the final rule on isolation. |

The [original SpyParty address](https://www.spyparty.com/2011/02/12/action-test-seduce-target-and-new-maps-playtest-reports/) returned HTTP 200 with a 47-byte maintenance notice. The reader links to the complete June 6, 2026 capture from the Internet Archive. Direct retrieval returned the 65,834-byte report. The section on the Action Test and the opening of the following section establish which session the designer described. The January design note documents the input. The February report supplies the observation.

## Nine records carried forward

The published v1.0.0 register at collection commit `bc93452bc833b8946c9957b215cac19ac4d6a0ed` matches all nine retained IDs and URLs. Each passage was read again. The [register](sources.json) preserves the original source IDs, including gaps, and keeps the first edition’s recording evidence with that edition.

| Tests or section | What the records establish |
| --- | --- |
| 01, 02 and 05 | [Fortnite Creative v20.00](https://www.fortnite.com/news/fortnite-creative-v20-00-update) gives the different island defaults and sprint behavior. [Forge requirements](https://support.halowaypoint.com/hc/en-us/articles/14796740242708-Community-Forge-Map-Requirements) set a safe respawn goal. |
| 08 and 15 | [Ascent](https://playvalorant.com/en-us/news/dev/the-birth-of-ascent/) identifies the two landmarks and the frequency of rough-map tests. |
| 11 | The November 21 entry for the [Striker 9](https://www.callofduty.com/patchnotes/2023/11/call-of-duty--modern-warfare-iii-launch-patch-notes) gives both aim-down-sights times and maximum damage values. The page header is dated November 30. [VALORANT 1.02](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-1-02/) describes a smaller slowdown and a longer transition to that speed. |
| 12 | [Fortnite v9.10](https://www.fortnite.com/news/patch-notes-v9-10) identifies gold labels, airborne carriers and their drops. The handbook proposes checking when a squad could steer away. |
| 17 | The [replay launch notes](https://playvalorant.com/en-us/news/dev/replays-everything-you-need-to-know/) explain why the minimap could show a hidden opponent. The [Shapeshifter preview](https://www.innersloth.com/role-peek-the-shapeshifter/) describes a visible change and optional evidence. Both accounts are version-specific. |
| Shared kitchen | The [Assist Mode menu](https://www.team17.com/news/overcooked-all-you-can-eat-updated-faqs) has separate controls for order time, level time and respawn. The washer’s lost decision belongs to the worked example. |

Full relevant passages were available in the publisher pages through the web reader. Separate command-line requests met HTTP 403 at Halo and the two Fortnite pages and timed out at the November weapon update. Those responses supplied no evidence. The register includes SHA-256 digests for independently fetched successful bodies. Dynamic markup can change those bytes.

## What the numbers mean

The live [first-edition Markdown](https://handbooks.surfaces.systems/the-next-decision/editions/v1.0.0/the-next-decision-v1.0.0.md) matched the repository release byte for byte. Its table gives the 12 openings per build, the seven and two unanswered deaths, the route totals and median contact times. The handoff assigns the individual routes, shots and guards. The 24 openings and the 48 guard assignments are separate illustrative logs.

The [arithmetic record](exercise-checks.json) recomputes both sets of counts and contact medians from the [opening log](../field-kit/companion/earlier-rounds/01-openings.csv) and [guard log](../field-kit/companion/earlier-rounds/02-guard-test.csv). O07 fired before dying to the landing guard. O18 fired at empty space 0.3 seconds before dying. A count of unanswered deaths misses both.

Running the [supplied checker](../field-kit/companion/check.py) in an empty directory reproduced both result files byte for byte. A separate calculation advanced directly to each eligible shot or arrival at shelter. It agreed on all 720 rule sets, 36,360 opening and defense combinations, first scoring examples and 48 sample turns. Moving the High window guards to the Full landing left the winner unchanged across 6,060 comparisons. Both posts get four tenths of sight and neither guard can leave. A moving guard might spend the extra time elsewhere.

The [24-round schedule](../field-kit/companion/free-play.csv) and [96 runner slots](../field-kit/companion/runners.csv) have no results entered. The proposed four-on-four session remains unplayed. Keeping Full for the next trial is a design judgment.
