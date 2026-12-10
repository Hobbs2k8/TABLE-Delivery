# What the app expects from TABLE's file, and how it was checked

This page writes down exactly what the app reads from TABLE's weekly "Current Numbers" workbook. It sets that against what TABLE's real file contains. The comparison was made on `2026_Current Numbers 11.9.xlsx`, which is git-ignored and never committed.

Three things back it up:

| | What it is | Run it |
|---|---|---|
| **Sample workbook** | A made-up week in TABLE's exact layout: same tabs, same columns, totals lines, merged cells, footers and data quirks. No real families. | `node scripts/make-sample-workbook.mjs` writes `public/table-sample-workbook.xlsx`. In the app, use **Settings → Sample data → TABLE workbook**. |
| **Layout-change tests** | The sample goes through the same code as an uploaded file and must read back exactly. Then it is bent the ways TABLE's file could change. | `npx vitest run test/tableSample.test.js` |
| **Reconcile script** | Run it on a real week's file. It checks the tabs and columns the app needs, and that every route tab's totals line, the HOUSEHOLDS and ALLCOUNTS tabs, and what the app read all agree. It prints counts only, never names or addresses. | `node scripts/reconcile.mjs "2026_Current Numbers 11.9.xlsx"` |

## The workbook, tab by tab

| Tab | In TABLE's file (11.9) | What the app does with it |
|---|---|---|
| **Route 01a … Route 24b** | 48 tabs, one per route | **The stop list.** Stop order, bag counts, diet notes, language and delivery notes are used exactly as typed. This is what drivers get on paper today. |
| **MASTER** | 1,317 rows, **one per child** (not per household), 17 columns | Gives each route its delivery day and family last names (for search). Also cross-checks the route tabs. Not used for bags or order while route tabs exist. |
| LANGUAGES, COUNTS, ALLCOUNTS, HOUSEHOLDS, SPECIAL DIET | Summary tabs TABLE builds from MASTER | **Ignored by the app.** The reconcile script uses HOUSEHOLDS and ALLCOUNTS to check the app's totals. |
| Any other tab | none | Ignored. |

### A route tab

```
Row 1   TOTAL: 29 | REGULAR DIET: 24 | HOUSEHOLDS: 13 | TABLE, Inc. phone
Row 2             | SPECIAL DIET: 5
Row 3   (blank)
Row 4   Delivery | Stop # | Mailing Address | Regular | Special | Special Diet Notes | Language | Delivery Notes
Row 5+  one row per household
Footer  "Stops 1-9" QR label rows, then "Scan here for a route map! …"
```

| Column | Used for | What the app relies on |
|---|---|---|
| Delivery | Route name and area ("Route 01a-S.Greensboro") | Merged down the whole route; the first value is used. |
| Stop # | Warns when it's blank | Order comes from the **row order**, so 2.2000000000000002, 3.1 or a blank don't matter. |
| Mailing Address | Address, unit, town | "street, unit, town". A trailing period ("500.") marks a second family at that door. |
| Regular, Special | Bags | Numbers, or numbers typed as text. |
| Special Diet Notes | Printed in bold on the sheet | Numbered lines ("1. Pork;\n2. Shellfish;"). |
| Language | Printed on the sheet | |
| Delivery Notes | Printed on the sheet | Often **one merged cell across several households** (a complex's gate code). See below. |
| Totals lines (rows 1–2) | **Checked against the rows** | A mismatch is a warning. |

### MASTER columns

| Heading | Used as |
|---|---|
| Food Location: Drop-off Day | Delivery day ("01-Tues", "02-Wed", "03-Thurs"; "-" for pickups) |
| Food Location: Delivery Locations Name | Route ("Route 08b-Rural Orange County, Durham"; "TABLE Pickup" is left out) |
| Mailing Address | Matching MASTER households to route-tab rows |
| Last Name | Search |
| Stop #, First Name, Delivery Notes, NeedsLabel, PrefLabel, Program, Household: Primary Language Spoken at Home | Read, and used only if there are no route tabs |
| Dup Address, Allergies, Allergy Count, AllergyRollUp, Food Preferences NP / FF | Not used |

## Results on the real 11.9 file

All checks agree:

- **48 of 48 route tabs** match on households, bags, special bags and day. The four sources are each tab's own totals line, the HOUSEHOLDS tab, the ALLCOUNTS tab, and what the app read.
- **537 households and 1,159 bags**, matching HOUSEHOLDS' grand total. By day: Tuesday 406 bags, Wednesday 372, Thursday 381, each matching ALLCOUNTS.
- Spot-checked line by line against Route 01a, 13b and 23b: count, order, regular, special and diet notes all match.
- The app shows **11 warnings**. They are real disagreements inside TABLE's file, not reading errors:
  - 7 households are in MASTER but on no route tab. Most have no stop number, so they aren't on paper either.
  - 4 households are on a route tab but filed under a different route in MASTER.
- Quirks found and handled:
  - 739 decimal stop numbers and 83 blank stop numbers in MASTER
  - 18 second families marked "500."
  - 1 "Carborro" (fixed for maps only)
  - 1 new family
  - 2 households with garbled characters
  - Excel `_x000D_` line breaks, in the CSV path
  - footer and QR-label rows

## Gaps this work found and fixed

| Gap | Before | Now |
|---|---|---|
| **Merged Delivery Notes cells.** TABLE merges one note (e.g. a gate code) across all households at a complex. Excel stores it only in the first cell. | **118 households** silently had no delivery note. The paper sheet shows the merged note, but the app's per-household note was blank. Moving a stop to another route lost it. | The note is copied to every household it covers: 260 households carry a note, up from 142. The printed sheet shows it once, then "″ same as above". |
| A household's bag counts left blank | Dropped without a word | Kept with 0 bags and flagged ("No bag counts") |
| A household added or deleted without updating the totals line | Not noticed | Flagged ("Totals don't match the sheet") |
| Route tab renamed "Route 01a-Northside" or just "01a" | Ignored, losing the whole route | Found by name, or by its headings |
| Headings renamed: "Stop", "Address", "Reg", "Special Bags", "Notes" | Route tab skipped, or bags read as 0 | Read the same |
| A bag column missing | Route quietly read with 0 bags | Flagged ("Tabs that couldn't be read") |
| Route 25 (outside TABLE's 1–24 day groups) and not in MASTER | No day, no warning | Read, and flagged ("No delivery day"). With MASTER it takes MASTER's day. |
| Only MASTER uploaded (route tabs missing) | Bags quietly estimated as one per child row: 1,168 vs the sheets' 1,159 on 11.9 | Same estimate, but flagged ("Read from MASTER only") |
| One route tab saved as CSV | Read as a generic list: no route name, 0 bags | Read like a route tab |

## Changes TABLE could make, and what happens

All of these are covered in `test/tableSample.test.js`.

| If TABLE… | The app… |
|---|---|
| reorders the route-tab columns | reads the same |
| adds title rows above the headings | reads the same |
| renames headings slightly | reads the same |
| adds columns or tabs | ignores them |
| types numbers as text | reads the same |
| renames route tabs | reads the same |
| sends a route with no households | reads the same, no warning |
| drops the MASTER tab | reads the route tabs; days come from route numbers (1–8 Tue, 9–16 Wed, 17–24 Thu); no last-name search |
| sends MASTER only | reads it with estimated bags, and warns |
| adds Route 25+ | reads it; day from MASTER, or warns |
| leaves bag counts blank, or doesn't update a totals line | keeps the household and warns |
| removes or renames a bag column beyond recognition | warns |

**What would still need a code change:** a completely different layout, for example no "Stop #" or no address heading at all. The app then treats the file as an unknown list and asks the coordinator to match its columns. Running `scripts/reconcile.mjs` on a new week's file shows that before anyone relies on it.
