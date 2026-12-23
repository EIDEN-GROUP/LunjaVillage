# OTA connectivity: official routes for a custom hotel dashboard (checked 22 December 2026)

How to read this file:
- **[opened]** = the page itself was fetched on 2026-12-22 and its text read.
- **[search only]** = the page refused automated access or was not opened; wording comes from a search-engine summary. Re-check in a normal browser before relying on it.
- Wording is paraphrased, with section pointers so it can be checked. Only one short verbatim quote is used, because of a copyright limit on reproducing web text.
- The Booking.com partner help site (partner.booking.com) returned 403 to both fetch attempts. No workaround was tried. Claims 3, 5 (part), provider switching and commission depend on search summaries of it.

## Claim 1: Booking.com has paused new connectivity providers; single properties cannot connect directly

### Takeaway
CONFIRMED on the connectivity portal. The developer docs page does not mention the pause.

### Cited Findings
- Verbatim: "we are pausing integrations with new connectivity providers until further notice" — [Booking.com Connectivity Portal](https://connect.booking.com/) [opened]
- The portal FAQ says individual properties cannot connect directly at the moment, and may connect through a channel manager instead — [Connectivity Portal, FAQ](https://connect.booking.com/) [opened]
- The portal says it reviews partners' PCI and PII compliance — [Connectivity Portal, FAQ](https://connect.booking.com/) [opened]
- The developer docs say companies must meet onboarding requirements to become partners; nothing there about a pause — [About the Connectivity APIs](https://developers.booking.com/connectivity/docs) [opened]

### Inferences
- The agency cannot obtain its own Booking.com connection today. The legal route is an already-connected channel manager or PMS whose own API feeds the dashboard.

### Gaps
- No start or end date for the pause is published.

## Claim 2: Airbnb is not accepting new API partners

### Takeaway
PARTLY. No official page opened says intake is closed. Official pages do show access is programme-based and controlled by Airbnb, and none of them offers an open application. "Closed" rests on third-party and forum statements.

### Cited Findings
- The software partners page lists Preferred+ and Preferred partners and a full directory. It has no API application and no statement on new partners — [Airbnb software partners](https://www.airbnb.com/software-partners) [opened]
- Preferred+ names include Channex, Beds24, Octorate, Rentals United, Guesty, Hostaway; Preferred includes Cloudbeds, NextPax, RoomCloud, eviivo — [Airbnb software partners](https://www.airbnb.com/software-partners) [opened]
- developer.airbnb.com redirects to developer.withairbnb.com, a documentation home covering listings, reservations and availability checks. It has no statement on new partners — [Airbnb API docs](https://developer.withairbnb.com/) [opened]
- Help article 3418 is the API Terms of Service. Programme members must sign an NDA, accept the terms, sign partner-specific terms, pass a data security review, and ship mandatory features within 6 months (s.1.3) — [API Terms](https://www.airbnb.com/help/article/3418) [opened]
- Airbnb may limit or suspend access at its sole discretion (s.1.7); undocumented interfaces may not be used (s.2.2 G) — [API Terms](https://www.airbnb.com/help/article/3418) [opened]
- Forum users report that Airbnb is not taking API access requests, or that the programme is invitation-only. These are user posts, not Airbnb statements — [Airbnb Community thread](https://community.withairbnb.com/t5/Help-with-your-business/Request-for-Direct-API-Access-for-AI-Enhanced-Guest/m-p/2181710) [search only; the link now redirects to a forum index]

### Inferences
- Safe wording for the report: "Airbnb API access is by partner programme only; we found no open application route". Do not write "Airbnb officially says closed".

### Gaps
- airbnb.com/partner returned no readable content without JavaScript.

## Claim 3: Booking.com iCal sync only for room types with a single unit

### Takeaway
Consistent with Booking.com's help page as summarised by search, but the page could not be opened, so treat as PARTLY verified.

### Cited Findings
- Calendar import/export is limited to properties with 20 room types or fewer and at most one unit per room type, and excludes properties already on an XML provider (channel manager/PMS). It is not real time — [Syncing your calendar](https://partner.booking.com/en-gb/help/rates-availability/extranet-calendar/syncing-your-bookingcom-calendar-third-party-calendars) [search only; summary said the article was about 1,246 days old]
- Forum users report the sync option disappears once a room type has two or more units — [No calendar sync option](https://partner.booking.com/en-gb/community/other-discussions/no-calendar-sync-option) [search only, user posts]

### Inferences
- A 100-284 unit resort selling pooled room types would not qualify. iCal is not a workable backbone here.

### Gaps
- Exact current wording needs a manual check in a browser or the extranet.

## Claim 4: Airbnb refreshes imported calendars about every 3 hours; what iCal lacks

### Takeaway
CONFIRMED for the 3-hour refresh. The missing-data list is an inference, not an Airbnb statement.

### Cited Findings
- Imported calendars update automatically every 3 hours; a manual refresh exists but is rate-limited; up to 2 years of data is imported — [Help 99](https://www.airbnb.com/help/article/99) [opened]
- The article describes only nights being blocked. Nights blocked (not booked) on another calendar may not carry over — [Help 99](https://www.airbnb.com/help/article/99) [opened]
- The other site's refresh timing depends on that site's settings — [Help 99](https://www.airbnb.com/help/article/99) [opened]

### Inferences
- iCal should be planned as date blocking only: no rates, restrictions, payouts, commission, messages, card data, dependable guest details or unit counts. The article does not list these; it simply never says they are included.
- A window of up to 3 hours leaves a real overbooking risk.

### Gaps
- No official field list for the Airbnb feed was found.

## Claim 5: Booking.com accepts only one channel manager at a time

### Takeaway
PARTLY. The rule works per connection type, not strictly per property.

### Cited Findings
- Connections are split by type: reservations, rates and availability, reviews, reporting, content, photos, messages, performance, payments onboarding, promotions, facilities, property settings — [Connectivity docs](https://developers.booking.com/connectivity/docs) [opened]
- If a provider marks a type as mandatory and the property selects it, the property cannot request that same type from another provider. This applies to new requests only — [Connectivity docs, Mandatory connections](https://developers.booking.com/connectivity/docs) [opened]
- A property can be partly disconnected, keeping some types active — [Managing connections](https://developers.booking.com/connectivity/docs/connections-api/managing-connections-api) [opened]
- Partner help says most connection types can be granted to only one provider, so connecting a new one may disconnect the old one — [Working with a specialized provider](https://partner.booking.com/en-us/help/first-steps/registration/working-specialized-connectivity-provider) [search only]

### Inferences
- Plan for one provider holding rates/availability and reservations. A second provider for something like reviews or messages may be possible.

### Gaps
- Which types may be shared is not listed on the pages opened.

## Claim 6: Agoda questionnaire with no guaranteed timeline

### Takeaway
CONFIRMED.

### Cited Findings
- New partners submit a questionnaire; Agoda reviews it, cannot give a timeline, and replies when it can support onboarding — [How to become an Agoda Tech Partner](https://developer.agoda.com/supply/docs/how-to-become-a-partner) [opened; marked updated 7 months ago]
- A hotel selects its channel manager from a dropdown in its Agoda property settings and gives the provider its property, room type and rate plan IDs — [Agoda Partner Hub](https://www.partnerhub.agoda.com/?p=2986) [opened]

### Inferences
- Agoda is open to enquiries, but not something to put on a project schedule.

### Gaps
- Acceptance criteria are not published on the page opened.

## Claim 7: Expedia accepts PMS/CM enquiries, no direct single properties, PCI required

### Takeaway
CONFIRMED on all three points.

### Cited Findings
- Property management software companies, channel managers, central reservation systems and other lodging connectivity applications are invited to make contact — [EG Connectivity Hub](https://developers.expediagroup.com/supply/lodging) [opened]
- Individual properties are not accepted for direct connections at this time — [EG Connectivity Hub, FAQ](https://developers.expediagroup.com/supply/lodging) [opened]
- PCI compliance is required to work with Expedia Group — [EG Connectivity Hub, FAQ](https://developers.expediagroup.com/supply/lodging) [opened]
- Steps: contact, PCI and licence review, consultation, build/test/soft launch, go live — [EG Connectivity Hub](https://developers.expediagroup.com/supply/lodging) [opened]

### Inferences
- An agency building for one hotel is close to the excluded "individual property" case.

### Gaps
- Vrbo-specific rules were not checked separately.

## Claim 8: Accor developer portal is offer/search, not supply-side; free within limits

### Takeaway
PARTLY. Free within limits is confirmed, but production needs a signed Accor contract. The public pages opened show retrieval and booking-type APIs; the full catalogue needs a login, so "no supply-side API" is likely but not proven.

### Cited Findings
- APIs are provided free of charge; Accor sets limits at its discretion, and use beyond them needs consent and may be charged — [Accor API terms](https://developer.accor.com/terms_of_service) [opened]
- The hotel rates API retrieves descriptive rate information for a given hotel, to complete a booking — [Hotel rates API](https://developer.accor.com/api-portfolio/hotel-rates/hotel-rates) [opened]
- Portal APIs run in a test environment. Only partners with a valid Accor contract can go live, after validation, possible security tests (up to 60 days) and a committee — [Accor partner guide](https://developer.accor.com/blog/partner-guide) [opened]

### Inferences
- The portal is not a way to push the resort's rates and inventory into Accor.

### Gaps
- Full API list is behind a login.

## If the hotel is Accor-distributed, how is Accor inventory managed?

### Takeaway
Through Accor's central reservation system: historically TARS, with a move to Amadeus (ACRS) announced in June 2024. Which system this hotel uses today must be confirmed with Accor or the hotel. Any report naming D-EDGE as Accor's current future CRS is probably out of date.

### Cited Findings
- March 2022: Accor chose its subsidiary D-EDGE to operate TARS and roll out a next-generation CRS — [Hospitality Net, 2022](https://www.hospitalitynet.org/news/4109669/accor-chooses-d-edge-to-provide-the-next-generation-crs-to-their-hotels-worldwide) [search only]
- 5 June 2024: Amadeus announced that Accor will implement the Amadeus CRS across its global portfolio, replacing an in-house legacy system — [Amadeus press release](https://amadeus.com/en/newsroom/press-releases/accor-amadeus-announce-new-collaboration) [opened]
- March 2025: pilots were planned for late 2025 — [Hospitality Net, 20 March 2025](https://www.hospitalitynet.org/news/4126341.html) [opened]
- 2011: RateTiger announced a two-way XML link with TARS — [Hospitality Net, 2011](https://www.hospitalitynet.org/news/4050604/ratetigers-channel-management-technology-has-been-selected-by-accor) [search only; too old to prove current support]
- The hotel has a page on Accor's booking site — [ALL Accor listing](https://all.accor.com/hotel/C477/index.en.shtml) [search only]

### Inferences
- If Accor's CRS already distributes this hotel to Booking.com or Expedia, connecting a second channel manager could take over or break those connections. Settle this before choosing a vendor.

### Gaps
- No current list of channel managers certified for Accor was found.
- No 2026 status for the Amadeus rollout was found.
- Whether the hotel is franchised, managed or only distributed by Accor was not established.

## Airbnb: one listing for several identical units? What fee?

### Takeaway
Yes, one representative listing can cover several interchangeable rooms through connected software. The published single host fee is 15.5% for most hosts. No hotel-specific rate was found.

### Cited Findings
- "Room type inventory" lets software-connected hosts list several rooms under one listing and set how many are available each day — [Help 2350](https://www.airbnb.com/help/article/2350) [opened]
- Rooms must match in amenities, beds, size, decor and address. Listings with property type House are not eligible — [Help 2350](https://www.airbnb.com/help/article/2350) [opened]
- One channel manager says only hotel-style categories (hotel, aparthotel, hostel, lodge...) qualify, not House or Apartment — [SabeeApp](https://www.sabeeapp.com/knowledge-base/airbnb-room-type-inventory) [search only, vendor]
- A separate "multiple-unit property" feature caps at 30 units; its bed-and-breakfast features are for Brazil, Italy and France, and its pension features for Korea — [Help 4066](https://www.airbnb.co.in/help/article/4066) [opened]
- Most hosts pay a 15.5% single fee (16% in Brazil and Mexico), applied to the booking subtotal; VAT may apply. The page says home hosts switched to the single fee in 2026 — [Help 1857](https://www.airbnb.com/help/article/1857) [opened]
- Same 15.5% figure, updated 2 December 2026 — [Airbnb Resource Center](https://www.airbnb.com/resources/hosting-homes/a/simplifying-service-fees-on-airbnb-771) [opened]

### Inferences
- Hotel apartments may be groupable by type if set up in a hotel-style category. Chalets risk being classed as House, which would mean one listing per unit. Ask the chosen channel manager to confirm.

### Gaps
- The 14-16% range quoted on many blogs is no longer on the live help page.
- No official hotel-specific or Morocco-specific fee was found.

## Booking.com: switching channel manager, and commission

### Takeaway
The property keeps the old connection live while the new one is prepared. What happens to existing bookings is not stated in anything found.

### Cited Findings
- Extranet > Account > Connectivity provider > Switch providers. Do not deactivate the old connection; the switch completes when the new provider confirms — [Setting up a provider](https://partner.booking.com/en-us/help/channel-manager/setup/setting-and-working-connectivity-provider) [search only]
- The new provider does the mapping and configuration; the hotel should then check rates and availability, and ask the old provider whether the contract must be cancelled separately — [same page](https://partner.booking.com/en-us/help/channel-manager/setup/setting-and-working-connectivity-provider) [search only]
- Commission ranges between 10% and 25% by property type or location; the hotel's own agreement sets the rate — [Booking.com commission help](https://partner.booking.com/en-us/get-regional-support/how-much-does-bookingcom-charge-commission) [search only]

### Inferences
- Export all future reservations before cutover and reconcile them after, since import of existing bookings is undocumented here.

### Gaps
- Existing-reservation handling: ask the new provider in writing.
- The hotel's real commission is only in its contract or extranet.

## Rules on guest data, messaging, cards, scraping

### Takeaway
Airbnb explicitly bans automated access outside its API. Card data brings PCI duties on both Booking.com and Expedia. The dashboard should never receive raw card numbers.

### Cited Findings
- Airbnb terms ban scraping and any bots, crawlers or automated means of accessing or interacting with the platform — [Airbnb Terms](https://www.airbnb.com/help/article/2908) [opened; version dated 5 February 2026]
- Airbnb API data may not be used to build databases or static copies, or be passed to third parties unless partner terms allow (s.2.2 A, E) — [API Terms](https://www.airbnb.com/help/article/3418) [opened]
- Airbnb requires MFA, OWASP-type testing, patching of critical flaws in 7 days, and notice of some incidents within 1 hour; personal data is deleted within 30 days of termination (s.4.2) — [API Terms](https://www.airbnb.com/help/article/3418) [opened]
- Airbnb payments and pre-booking communication must stay on the platform, with exceptions for some connected hosts and hotels — [Help 2799](https://www.airbnb.com/help/article/2799) [opened]
- Booking.com serves reservations from a separate PCI host — [Connectivity docs](https://developers.booking.com/connectivity/docs) [opened]
- Booking.com guest card details are returned only to enabled providers, and the CVC is returned once and removed after about 15 minutes — [Payments API](https://developers.booking.com/connectivity/docs/payments-api/managing-payment-and-payout-details) [opened]
- Booking.com messaging: properties can write from booking until 7 days after checkout or cancellation, plus a 14-day reply window if the guest writes; guests can write until 66 days after checkout. Phishing content is redacted — [Messaging API](https://developers.booking.com/connectivity/docs/messaging-api/understanding-the-messaging-api) [opened]

### Inferences
- These API terms bind the connected provider directly. The agency inherits duties through its contract with that provider, so ask what data may be stored and for how long.
- Automating the Booking.com extranet with staff logins should be ruled out as a design, for security and contract risk.

### Gaps
- Booking.com's accommodation agreement was not found publicly, so its exact clause on extranet automation is unverified. A public "General Partner Terms" PDF is for affiliates, not hotels; do not cite it as the hotel's contract.

## Trip.com

### Takeaway
Use an existing channel manager. Direct partnership looks aimed at software companies with a business agreement.

### Cited Findings
- Trip.com says it works with most channel managers, and a market manager helps link one after the property goes live. Commission is set in the property contract — [Trip.com FAQ](https://us.trip.com/list-your-property/faq.html) [opened]
- PMS, channel manager and CRS vendors can ask to connect, subject to a business agreement — [Trip.com open platform](https://connect.trip.com/) [search only; the page did not load without JavaScript]

### Inferences
- Same pattern as the other channels: vendor yes, single hotel no.

### Gaps
- No official statement that individual hotels are refused was found.

## Google Hotels free booking links

### Takeaway
Free to appear in, but an independent hotel now needs a connectivity partner. Direct integration is currently unavailable.

### Cited Findings
- Google charges nothing for free booking links, and ads do not affect their ranking — [About free booking links](https://support.google.com/hotelprices/answer/10472393?hl=en) [opened]
- Direct integration is unavailable because of high demand. Hotels share prices through a CRS, booking engine, channel manager or PMS already integrated with Google — [Hotel owners, step 2](https://support.google.com/hotelprices/answer/11946931?hl=en) [opened]
- The partner directory includes SiteMinder, D-EDGE, Cloudbeds, HotelRunner and Amadeus Hospitality — [Google partner directory](https://developers.google.com/hotels/connectivity-partners) [opened]
- Manual rate entry in Business Profile reportedly ended on 30 July 2025 — [Google Help 10684696](https://support.google.com/hotelprices/answer/10684696?hl=en) [search only; the link now redirects to the help home page]

### Inferences
- Steps: complete the Business Profile, pick a booking engine or channel manager in Google's directory, ask it to send rates, and link to the hotel's own booking page.

### Gaps
- If Accor already sends this hotel's rates to Google, a second feed needs coordination.
