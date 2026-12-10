# Driver app

A phone page for drivers. It is the same site as the route sheets app, at `driver.html`. Nothing to install and no account.

A driver can:

- open a route from a link or from the QR code printed on the route sheet, and keep it on the phone
- follow it on a map (aerial photos by default) with the next stop highlighted, apartment buildings shown as one marker with the units that go there, and a line from their position to the next stop
- tap **Directions** to hand the next stop to Google Maps or Apple Maps for turn-by-turn
- take a photo of the bags at the door, tap **Send delivery**, and have the household told automatically (email, or text if TABLE sets that up)

Everything here is optional. The route sheets app works the same without it.

## For drivers

1. Open the link TABLE sent, or scan **Driver app** on the printed sheet. The route is saved on your phone.
2. Tap **Start route**. Allow location if the phone asks. Your location stays on your phone.
3. The card at the bottom is your next stop. Tap **Directions** to navigate, or **Deliver** when you are there.
4. **Take delivery photo**, check the preview, then **Send delivery**. Show only the bags at the door: no faces, no license plates.
5. No signal? Keep going. Taps wait on the phone and send themselves when signal returns, as long as you open the page again.
6. Cannot deliver? Tap **Problem**, pick a reason and add a note.

The **Map** and **List** tabs show the same stops. Tap a building marker to see its units; tap a unit to open that stop.

A route is removed from the phone 14 days after its week, along with its history. Taps that have not been sent are never removed.

## For the coordinator

### Sending a route to a driver

Two ways, both already in the route panel and in the week table:

- **Printed sheet.** Every sheet gets a **Driver app** QR code. This works with or without check-in set up.
- **Copied message.** *Copy message for driver* now ends with `Driver app (map, next stop, delivery photos): <link>`. The Google Maps link is still in the message.

The link carries the route in the part after `#`, which browsers never send to the web host. It holds stops (number, street, unit, building, bags), map points and short building notes. It never holds names, phones or delivery notes.

### What appears on the map

A stop is drawn only if the app has a map point for it:

- a building you set up under **Apartments**
- a house pin you dropped
- latitude and longitude in the uploaded file
- a household lookup the coordinator chose to run

Stops without a point are not on the map. They are still in the **List** tab with **Directions**, which uses the street address. When some stops have no point, the Map tab says so, for example "Map (6 of 7 stops)", and that stop's card says "No exact spot on the map for this stop. Use Directions."

File coordinates are treated as approximate. Directions for those stops use the street address, not the coordinates. Only a building or a hand-dropped pin sends the coordinates to the maps app.

### Long routes and the QR code

More stops and more map points mean a denser QR code. In testing with worst-case random coordinates, a route with 17 stops plus apartments came out at QR version 20 and 25 stops at version 22. Phone cameras read these, but a poor print will not scan. If a sheet will not scan, use *Copy message for driver* and text the link.

### Watching progress (Live)

With check-in set up, TABLE staff can open **Live** in the route sheets app to see every route of the day on a map, filling in as drivers tap **Delivered** or **Problem**. The driver's marker there is the last stop they marked, not their location: the phone still sends no GPS. So the more consistently drivers tap at each door, the more useful Live is. Taps sent later (no signal) land at the time they were tapped. Setup and details: [CHECKIN-SETUP.md](CHECKIN-SETUP.md#watching-deliveries-live).

### If no TABLE sheet is connected

The app still works. Taps and photos stay on the phone, the route header says so, and **Mark delivered** replaces **Send delivery**. No family is told, because there is nowhere to send it from. Connect the sheet to get records and notifications: [CHECKIN-SETUP.md](CHECKIN-SETUP.md).

## Telling families their food arrived

This is automatic, opt-in and runs inside TABLE's own Google account.

### How it works

1. The driver marks a stop **Delivered** with a photo.
2. The phone sends the tap and a small copy of the photo (about 200 KB, 1,024 px, location data removed) to TABLE's Apps Script.
3. The script saves the tap and the photo to the Sheet and Drive first, so a messaging problem never loses a delivery.
4. It then looks for the stop's street and unit on the **Contacts** tab. If that household asked to be told, it sends the message.
5. The result goes in the **Family notified** column and a short "Family was told" line shows on the driver's phone.

Only **Delivered with a photo** messages a family. A photo added afterwards, **Delivered without a photo** and **Problem** never do.

### The Contacts tab

`setup()` creates a **Contacts** tab with these columns. TABLE staff fill it in by hand; the app never reads or writes it, and it never leaves the Google account.

| Column | Notes |
|---|---|
| Street | As on the route sheet: `1200 Quail Hollow Rd`. Capitalization, punctuation and "Rd" versus "Road" do not matter. |
| Unit | Leave empty for a house. `4B`, `Apt 4B` and `#4B` match each other. |
| Town | Optional. If filled, it must match. |
| Email | Needed for email. |
| Mobile phone | Needed for text. 10 digits, or with `+1`. |
| Notify by (email, text or both) | **This is the consent.** Empty means the family is never messaged. |

Rules the script follows:

- **No row, or Notify by empty: nothing is sent.** Add a household only after they agreed.
- **Two rows match the same address: nothing is sent**, and the Sheet says why. Fix the duplicate.
- **One message per address per 24 hours**, whatever phones send.
- Families who share a street number are told apart by the second-family mark TABLE already uses (`500.`).
- The message never contains the street, unit or route. It says the delivery arrived, when, and (if `CONTACT_LINE` is set) what to do if it is missing.

### Optional settings

In the Apps Script editor: **Project Settings → Script properties**.

| Property | Effect |
|---|---|
| `ORG_NAME` | How messages sign off. Default `TABLE`. |
| `CONTACT_LINE` | e.g. `Call us at 919-555-0100.` Added to the message. |
| `REPLY_TO` | Where replies to the email go. |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Turn on text messages. `TWILIO_FROM` looks like `+19195550100`. |

### Email versus text: be realistic

**Email works today, free, with the photo.** It is sent from the TABLE Google account. Limits are Google's: roughly 100 recipients a day on a consumer Gmail account and 1,500 on Google Workspace. When the day's limit is reached the Sheet says so and the delivery is still recorded.

**Text is not free and not quick to set up.**

- It needs a Twilio account and a phone number, billed per message.
- US carriers require sender registration (A2P 10DLC, or a toll-free verification) before they deliver business texts to the public. That takes days to weeks and has its own fees. Unregistered numbers are commonly blocked.
- The text has **no photo**. It would need a public link to the picture, and these photos are private by design.
- The text tells people to reply STOP. Twilio handles STOP replies for its numbers by default, but the Contacts tab is not updated by it, so TABLE should clear **Notify by** for anyone who opts out.

If TABLE wants to start with one, start with email.

### Consent

Sending messages to families is TABLE's decision, not the app's. Before using it:

- Ask each family. Record that they said yes, in which channel, and when. The **Notify by** column is the only switch.
- A doorstep photo can show a home. The driver prompt says to frame only the bags, but TABLE should still tell families what the photo will show.
- Tell families how to stop: "tell TABLE", and then clear the cell.
- Delete old photos from the Drive folder on a schedule TABLE chooses.

## Privacy: what goes where

| Data | Where it goes |
|---|---|
| The route (stops, map points) | In the link's `#fragment`. Never to the web host. Saved in IndexedDB on the phone. |
| The driver's GPS position | Stays on the phone. Not sent anywhere, and not shown in the Live view (that shows the last stop marked). |
| Map pictures | Requests to NC OneMap, USGS and OpenStreetMap, the same as the coordinator's map. |
| A tap (route, stop, street, unit, time, optional note) | TABLE's Apps Script, which writes the Sheet. |
| The delivery photo | TABLE's Apps Script, then TABLE's Drive folder and the family's email. |
| Names, phones, emails of families | Only on TABLE's **Contacts** tab. Never in the app, the link, a phone or this repository. |

## A trade-off to know about

The QR code on a printed sheet has to carry the web app address and key so that a driver's phone can send taps without signing in. So anyone who gets a printed sheet (or a copied link) could post to TABLE's Sheet.

What limits the damage:

- messages are fixed text, so nobody can write to a family
- only a JPEG under about 3 MB is accepted
- one message per address per 24 hours
- only families who opted in can be messaged at all
- run `newKey` in the Apps Script editor to cancel every printed sheet at once

It does not stop someone with a sheet from filling the Deliveries tab with junk or triggering one extra photo email to an opted-in family. Treat printed sheets like the paper they replace, and rotate the key if one goes missing.

## Updating a TABLE that already set up check-in

1. Open the Apps Script editor, replace the contents with the new [`apps-script/Code.gs`](../apps-script/Code.gs), and **Save**.
2. Run **setup** once. It adds the **Contacts** tab and a **Family notified** column to **Deliveries**. It keeps the existing key, folder and data.
3. **Deploy → Manage deployments → Edit → Version: New version → Deploy.** The URL does not change.
4. In the app, **Settings → Driver app check-in**, click **Test and save** again.
5. **Print the sheets again.** Old printed sheets still open and still check in, but they carry only building and house-pin points, not file coordinates or notes, so fewer stops show on the map.

## Known limits

- **No turn-by-turn.** The app shows the stop and hands navigation to Google or Apple Maps.
- **Only stops with a map point are on the map.** See above.
- **Not tested on real phones.** It was exercised in a desktop browser with a phone-sized screen, fake GPS and real map imagery. Real cameras, real GPS and weak signal have not been tried. Try it with one driver on one route first.
- **iPhone:** adding the page to the Home Screen creates a separate storage area from Safari, so a route opened in Safari would not appear there. The app does not suggest it. Android shows an install button, which works fine.
- **Offline:** the page, the route and map tiles already viewed work with no signal. Map areas never viewed do not.
- **A changed route:** if TABLE reprints a route with different stops and the driver keeps an old copy, delivered stops are matched on street and unit as well as stop number, so a different household is never marked by mistake. Starting from the new link is still the cleanest.
- **The UI flow has no committed automated test.** The logic (route payloads, outbox, distances, Apps Script, notification safeguards) is unit-tested; the screens were checked with throwaway browser scripts.
