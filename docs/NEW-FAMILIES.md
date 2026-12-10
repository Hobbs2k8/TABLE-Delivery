# New families: preview a route, then flag the welcome packet

For TABLE staff, and the script for walking Abi through it.

This covers the workflow Jennifer asked for (Oct. 30):

1. **Preview a route without adding the family to live deliveries.** Staff type the family's address and see which route and day they'd get, so they can tell the family when to expect food. The family is not added to any route.
2. **Flag newly active families on the route sheets**, so drivers bring a welcome packet. This replaces pulling a separate list and highlighting stops by hand.
3. **Show the family's language** on the printed and online route sheets, so the driver leaves the right packet.

## How it works

**Preview** (sidebar → **New families** → *Preview a route*)
- Type the address as you'd write it: `300 Meadowlark Ln, Apt C104, Chapel Hill`. Optionally pick a day.
- The app lists the best route for each delivery day, with the reason:
  - **Same address as stop 4**: a new unit at a complex the route already visits. This is the surest fit.
  - **0.4 mi from stop 6**: the nearest stop on that day's routes on the map.
  - **Same street as stop 2**: used when the address can't be found on the map.
- **Nothing changes.** This week's routes, sheets and driver links stay exactly as they were. The screen says so under the results.
- Only the **street address** is sent to the map search, never the apartment number or anything about the family.
- **Map this week's routes:** the "nearest stop" answer needs this week's households on the map. If they aren't yet, a note offers to look them up. That's once, about 10 minutes for TABLE's ~500 addresses, at one per second. Later weeks reuse the results and only look up new addresses. Until then, same-address and same-street matches still work.

**Activate** (after the call with the family)
- Click **Activate on 03b** next to the route you told them, or **Activate without a route**.
- Then add the family in TABLE's own system as usual. The app doesn't change who is on TABLE's weekly file.
- The family shows under *Activated families* as **Not in a weekly file yet**.

**Flag** (automatic)
- When an activated family's address first appears in a weekly file, their stop is flagged **New family · Welcome packet: Spanish**:
  - **Printed sheet:** the row is shaded and the line is printed under the address. The Language column is on every row.
  - **This week table:** "1 new family" next to the route's status.
  - **Route panel:** the line is in red on that stop.
  - **Driver's phone page:** the line is on the stop, and every stop shows its language.
- The flag stays on for **1 delivery** by default. Change it at the bottom of *New families* (1–4 deliveries).
- TABLE's own **"New Family - Needs Welcome Packet"** note in the file still flags a stop too.
- *Activated families* shows each family's status this week, with a link to their stop. If they landed on a different route than the one you told them, it says so.

**What's kept, and where:** the activated list stays in this browser, like drivers and pins. It holds the street, unit and town, and the route and day you told the family. It never holds names or phone numbers. It's included in **Settings → Export backup**.

**Matching:** the family's address and apartment are matched against the weekly file. Spelling differences are fine: "Apt C104" or "#C104", "Lane" or "Ln", "Carborro" or "Carrboro". Another unit in the same building is a different family.
- One limit: when two families share the exact same address and unit, both stops are flagged. TABLE marks those with "500." for the second family. In the 11.9 file that's 38 of 537 households. Check the sheet for those.

## Demo script (with Abi's Nov. 9 workbook)

Use the week of Nov. 9 workbook from Abi's Nov. 25 email. Pick one new family that is **in** that workbook; call it Family A. You need a week **before** it, where Family A is not yet in the file.

| Step | Do | Abi should see |
|---|---|---|
| 1. Preview | Load the earlier week's file. **New families** → type Family A's address → **Preview route**. | The route and day they got on Nov. 9, with the reason (e.g. "Same address as stop 4"). |
| 2. Not on live routes | Go to **This week**. Open that route. | Family A isn't there. Route counts are unchanged. |
| 3. Activate | Back in **New families**, click **Activate on [route]**. | Family A under *Activated families*: "Not in a weekly file yet". |
| 4. Their first delivery | **Replace file** with the Nov. 9 workbook. | **This week**: "1 new family" on that route. *Activated families*: "Flagged this week", with a link to the stop. |
| 5. Printed sheet | Open the route → **Print**. | The shaded row with "New family · Welcome packet: [language]". The Language column on every row. |
| 6. Online sheet | Open the route → **Copy message to driver** → open the driver link on a phone (or scan the QR on the printed sheet). | The same line on Family A's stop, and each stop's language. |

If no earlier week's file is to hand, skip steps 1–3 that way: activate Family A's address while the Nov. 9 file is loaded. The app says the address is already in this week's file and flags it straight away.

To try it now with made-up data: **Settings → Sample data → TABLE workbook**, then preview `300 Meadowlark Ln, Apt C305, Chapel Hill`, a new unit at a complex on route 17a.

### Questions to settle with Abi

1. **How long should the flag stay on?** The default is the first delivery only; it can be set to 1–4.
2. **What should the sheet say when the language is blank?** It prints "Welcome packet: language not listed, ask TABLE". In the 11.9 file every household had a language.
3. **Are driver scheduling and wider enrollment tracking in scope for this handoff?** DeltaX proposed them; TABLE hasn't confirmed them in writing. The Drivers page, *Make routes* and the family delivery notifications can be shown as optional, or left out.
4. Does the preview need to say anything else, such as how full the route is? Each result already shows the route's households and bags.
