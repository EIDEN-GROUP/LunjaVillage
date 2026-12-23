# Channel manager / PMS vendors under a custom dashboard

All pages were seen on 22 December 2026 unless noted. Method: public pages fetched read-only; no sign-up, form or login. "Search excerpt" means the page itself was not opened and only search-engine text was seen, so treat it as weaker evidence.

## 1. Beds24 pricing: is it EUR 14.90 + 3.00 per room + 0.65 per link?

### Takeaway
CONFIRMED. The formula 14.90 + 3N + 6.50 (5 room types x 2 channels) matches the page's own calculator code and its live price feed exactly. No quantity discount is published.

### Cited Findings
- "Account subscription: €14.90 per month"; "Room: €3.00 per month"; "Each link costs €0.65 per month." — [Beds24 pricing](https://beds24.com/pricing.html) (redirects to /en/pricing/pricing)
- Live price feed used by the calculator returns base 14.9, room 3, channel_link 0.65, sub_account 2.3, dorm_bed 0.11 — [Beds24 price endpoint](https://beds24.com/en/api/beds24/pricing)
- Calculator code: total = base + rooms x room price + room types x channels x link price. No tiers in the code — [calculator script](https://beds24.citybreakweb.com/themes/custom/citybreakweb/cb_beds24/js/pricing-calculator-api.js)
- Link definition: "One link is a connection of one category or room type (can be multiple rooms of the same type) to one channel." — [pricing](https://beds24.com/pricing.html)
- What is billed: "calculated based on your actual number of rentals, rooms, apartments, villas or other rented units." — [pricing](https://beds24.com/pricing.html)
- Large or mixed portfolios: "If you manage a portfolio with different property types please contact us for a quote." — [pricing](https://beds24.com/pricing.html)
- Extras: SMS €0.10 each; extra user log-in €2.30/month; private label €19.00/month; integrations from €0.65/month; onboarding sessions from €79.00. Booking engine, payment processing, inbox, mobile app and multi-property are "Included at no extra cost" — [pricing](https://beds24.com/pricing.html)
- Minimum payment: none, but "if you pay less than €50.00 we charge a small handling fee". VAT: "Customers outside the EU are VAT free." — [pricing](https://beds24.com/pricing.html)
- Trial: "test everything for free for 14 days"; going live needs a first payment, account details and identity verification — [FAQ](https://beds24.com/faq.html)
- API: 100 credits per 5 minutes included; raising it to 200 costs EUR 10/month — [API V2 wiki](https://wiki.beds24.com/index.php/API_V2.0)

| Units | 5 types x 2 channels | 5 types x 5 channels |
|---|---|---|
| 20 | EUR 81.40 | EUR 91.15 |
| 104 | EUR 333.40 | EUR 343.15 |
| 180 | EUR 561.40 | EUR 571.15 |
| 284 | EUR 873.40 | EUR 883.15 |

The totals were computed from the calculator's code and live prices; the button itself was not clicked.

### Inferences
- "Room" means each physical unit, not each room type. The page wording and the separate "rooms" and "room types" inputs both point this way.
- One room type with many units mapped to one Airbnb listing is one link. Several separate Airbnb listings for the same type would probably need more mappings and so more links; Beds24 does not state this.
- Moroccan resort: outside the EU, so no Beds24 VAT by the page's wording. Local tax treatment (reverse charge, withholding) was not checked.

### Gaps
- Whether Beds24 negotiates a discount at 100+ units. Not published; needs a quote.
- No separate per-property fee was found on the pricing page.

## 2. Beds24: no contract and no setup fee?

### Takeaway
CONFIRMED.

### Cited Findings
- "Pay as you go: no contract, no minimum term, no set-up fees." — [pricing](https://beds24.com/pricing.html)
- "You pay as you go, like a prepaid phone, and top up your account" — [pricing](https://beds24.com/pricing.html)

### Gaps
- The full terms of service were not found at a working public URL, so notice and liability terms are unread.

## 3. Beds24 API V2, partner status, limits and security

### Takeaway
PARTLY confirmed. The API is open to every account and fits a dashboard. Three warnings: no sandbox, the documented API caps a room type at 99 units, and little public security certification was found.

### Cited Findings
**Access and tokens**
- "API V2 access is available on every Beds24 account" — [API V2 wiki](https://wiki.beds24.com/index.php/API_V2.0)
- Long-life tokens are read-only. Refresh tokens create read/write tokens lasting 24 hours; unused refresh tokens expire after 30 days and unused long-life tokens after 90 — [same](https://wiki.beds24.com/index.php/API_V2.0)
- Scopes: bookings, bookings-personal, bookings-financial, inventory, properties, accounts, each with read/write/delete methods. IP whitelisting is available on invite codes — [same](https://wiki.beds24.com/index.php/API_V2.0)
- Internal conflict: one FAQ entry says invite codes last 24 hours, while search excerpts of other revisions say 15 minutes — [same](https://wiki.beds24.com/index.php/API_V2.0)

**Limits**
- "by default 100 credits per 5 minutes", counted per account; cost varies by request; over the limit gives 429. POST is about 1 MB or 10,000 items; about 100 bookings per page — [same](https://wiki.beds24.com/index.php/API_V2.0)
- "There is no sandbox so test carefully before going live." — [same](https://wiki.beds24.com/index.php/API_V2.0)

**Endpoints and webhooks**
- Spec lists bookings, bookings/messages, bookings/invoices, inventory (offers, availability, unitBookings, calendar), fixedPrices, properties, rooms, channel settings, Airbnb listings and reviews, Booking.com and its reviews, and Stripe — [OpenAPI spec](https://beds24.com/api/v2/apiV2.yaml)
- Booking webhooks fire on new bookings and significant changes; "message activity is included in the booking webhook". The spec labels the webhook payload "Alpha" — [wiki](https://wiki.beds24.com/index.php/API_V2.0), [spec](https://beds24.com/api/v2/apiV2.yaml)

**Card data**
- "Credit card data is PCI sensitive, so access depends on your account setup". The spec has an action that accepts a raw card number and CVC to add a payment method — [wiki](https://wiki.beds24.com/index.php/API_V2.0), [spec](https://beds24.com/api/v2/apiV2.yaml)

**Units per room type**
- The spec's `room` object sets `qty` minimum 1, maximum 99 — [spec](https://beds24.com/api/v2/apiV2.yaml)
- Airbnb: "Our connection supports room types with a quantity of more than one", but not with the "House or Villa or Cottage" property type — [Beds24 wiki revision](https://wiki.beds24.com/index.php/Special:MobileDiff/22766...24637)

**Partner status and channels**
- Beds24's claim: "Preferred and Premier Channel Management Partner with Airbnb, Vrbo, Booking.com, Expedia." — [Beds24 home](https://beds24.com/)
- Airbnb confirms: Beds24 is listed as Preferred+ on its current partner page and its 2025 list — [Airbnb partners](https://www.airbnb.com/software-partners), [2025 list](https://news.airbnb.com/announcing-our-2025-preferred-software-partners/)
- Channel list includes Airbnb, Booking.com, Expedia, Hotels.com, Agoda, Trip.com, Hotelbeds, Hostelworld, Traveloka, Google Hotel Ads; Vrbo group is named as a two-way connection. Accor was not found on the channel or marketplace page — [channel manager](https://beds24.com/en/channel-manager/channel-manager), [marketplace](https://beds24.com/en/marketplace)

**Security and hosting**
- 2FA can be turned on in Settings > Account > Privacy — [Beds24 blog, search excerpt](https://blog.beds24.com/?p=1581)
- "Yes. Beds24 complies to GDPR." — [Beds24 wiki revision](https://wiki.beds24.com/index.php/Special:MobileDiff/12229...24221)
- api.beds24.com and beds24.com resolved to 188.34.132.40, registered to Hetzner Online GmbH, country DE (own DNS and whois lookup)
- Status page showed channel manager, booking engine and control panel "Running normally"; it shows no incident history — [status](https://beds24.com/en/using-beds24/status)

**Reviews (search excerpts)**
- Capterra 4.7/5 from 117 reviews — [Capterra](https://www.capterra.com/p/123511/Beds24-com/reviews/); G2 4.2/5 from 13 — [G2](https://www.g2.com/products/beds24/reviews)

### Inferences
- A resort with 104-284 units over about 5 types averages 21-57 per type, below 99. Any single type above 99 may need splitting into two types, with one more EUR 0.65 link per channel. Ask Beds24 whether the control panel has the same cap.
- The dashboard should request no card data at all.

### Gaps
- Booking.com Premier status is the vendor's own claim; no Booking.com page confirming it was found.
- No public ISO 27001, SOC 2 or PCI certificate was found for Beds24. No outage history was found either way.

## 4. Cloudbeds: price, contract, API

### Takeaway
"No public price" is CONFIRMED. The "$4.38-$11" range is PARTLY supported: about $11 appears once, for 100 rooms; $4.38 was not found on any page checked.

### Cited Findings
- All tiers (Flex, One, Experience, Enterprise) say "Request Pricing"; "Pricing is tailored to your property and shared with you during your 30-minute demo" — [Cloudbeds pricing](https://www.cloudbeds.com/pricing/)
- roommaster (a competitor): "A 100-room hotel or small group. At ~$11 per room the core is about $1,100"; about $15 per room at entry; $18 to $25+ fully loaded — [roommaster](https://www.roommaster.com/blog/cloudbeds-pricing)
- pmscompare: 100 units $900/month, $9 per unit; labelled "Indicative list pricing collected from public sources" — [pmscompare](https://www.pmscompare.com/pms/cloudbeds)
- 6hoteliers: "From ~$100/month, four plan tiers"; no per-room figure — [6hoteliers](https://6hoteliers.com/pricing/)
- Contract: "Payment obligations are non-cancelable, Fees paid are non-refundable" with narrow exceptions; the term is whatever the Order Form says; early exit is for uncured material breach (30 days). Fees may rise yearly with 90 days' notice — [2026 master terms, s.6.1, 6.4, 8](https://www.cloudbeds.com/master-terms-2026/)
- Archive status: the 2026 page is live. Its footer reads "Terms archived on September 30, 2026" and links to the older terms, so the OLD document is the archived one — [2026 terms](https://www.cloudbeds.com/master-terms-2026/), [old terms](https://www.cloudbeds.com/hospitality-service-terms/)
- API: if not included in the account, it is offered "as an add-on or to upgrade your Cloudbeds subscription" — [Cloudbeds developers](https://developers.cloudbeds.com/docs/property-and-group-account-api-access)

### Inferences
- At 104 units, third-party figures suggest roughly $940-1,140/month ($9-11 per room). Indicative only. No source covers 284.

### Gaps
- The length of a normal subscription term: the terms use 12 months only as an example.

## 5. Channex: is it $137/month?

### Takeaway
CONFIRMED as arithmetic for one hotel: $130 platform fee + $7 hotel = $137, before VAT. Messages and reviews add $7, making $144. Channex itself says it is probably not right for one hotel.

### Cited Findings
- "Platform fee: $130 per month (flat)"; "Hotels: $7.00 per property"; Chat & Reviews $7.00 per hotel; "All prices are excluding VAT." — [Channex pricing](https://channex.io/pricing.md)
- Hotel limit included: 20 room types and 200 rate plans; the hotel price does not depend on the number of rooms — [pricing](https://channex.io/pricing.md)
- Vacation rentals are $0.50 per unit instead — [pricing](https://channex.io/pricing.md)
- "Probably not, if: You run one hotel and want to connect it to OTAs — buy a channel manager directly instead" — [pricing](https://channex.io/pricing.md)
- "A good fit if" includes "your own in-house system". White label, unlimited users, onboarding included; no setup or certification fee; 30 days' notice; free staging server — [pricing](https://channex.io/pricing.md)
- Certification is mandatory for production and ends with a live screenshare: "If the Channex call doesn't fire from your real update path, you don't pass." — [certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests.md)
- Card details require the client's PCI proof (SAQ D AOC) or a tokenisation service; otherwise "we will not provide you with any card details" — [PCI guide](https://docs.channex.io/guides/guide-to-pci.md)
- Webhooks with HMAC signing, messages and reviews APIs exist — [docs index](https://docs.channex.io/llms.txt)
- Rate limits today: 10 price/restriction and 10 availability requests per minute per property; new limits are planned — [rate limits](https://docs.channex.io/api-v.1-documentation/rate-limits.md)
- 79 channels including Booking.com, Expedia, Airbnb, Agoda, Trip.com. Accor was not found in the directory — [integrations](https://channex.io/integrations.md)
- Listed as Airbnb Preferred+ — [Airbnb partners](https://www.airbnb.com/software-partners)

### Inferences
- Channex is the cheapest at 284 units but supplies no PMS. The team would have to build and maintain inventory, rates, queueing and retries, because overbookings would then be their responsibility.

## 6. eZee / Yanolja Cloud Solution (YCS): can the dashboard sit on the existing system?

### Takeaway
YES in principle, and it should be checked first. YCS now has a documented REST API with signed webhooks at a published $100, and it avoids migrating channels. The condition is that the resort must have YCS PMS, not only the ipms247 booking engine.

### Cited Findings
**Price**
- "One price covers your PMS, channel manager, booking engine and payments." — [YCS pricing](https://yanoljacloudsolution.com/pricing)
- Prices by room band, read from the page's embedded plan data (the rendered page shows only the band selected):

| Rooms | Essential | Growth |
|---|---|---|
| 11-20 | $160 | $280 |
| 101-150 | $384 | $592 |
| 151-200 | $424 | $640 |
| 251-300 | $578 | $828 |

- "YCS API $ 100 per package, self-service"; Marketplace $30 unlimited integrations — [YCS pricing](https://yanoljacloudsolution.com/pricing)
- No setup or onboarding fees — [YCS pricing](https://yanoljacloudsolution.com/pricing)
- Cancel "any time" by email, with at least 7 days' written notice before the next billing cycle — [terms](https://yanoljacloudsolution.com/terms-and-conditions), [refund policy](https://yanoljacloudsolution.com/refund-policy)

**API access**
- "YCS API is a paid add-on: our sales team contacts you, and once payment is complete we activate it. Every new integration starts in the sandbox and goes live only after certification." — [Request a subscription](https://developers.yanoljacloudsolution.com/docs/request-a-subscription)
- The request is made inside "YCS PMS" under Configuration > YCS API — [same](https://developers.yanoljacloudsolution.com/docs/request-a-subscription)
- 30-day demo sandbox — [FAQ](https://developers.yanoljacloudsolution.com/docs/faq)
- The full certification process is marked "Coming soon"; only a checklist is published — [Certification](https://developers.yanoljacloudsolution.com/docs/certification)

**Capability**
- Reservations (read, create, change, cancel), guests, rooms, room blocks, availability, restrictions, rates, folios, housekeeping, check-in/out — [API index](https://developers.yanoljacloudsolution.com/llms.txt)
- 29 webhook events including reservation created, status, dates and room-type changes, availability and rate updates — [Event reference](https://developers.yanoljacloudsolution.com/docs/event-reference)
- Most events also fire when "a booking channel" makes the change; delivery is at-least-once, 8 attempts over about two days, signed — [FAQ](https://developers.yanoljacloudsolution.com/docs/faq)
- Limits per property in production: 5/second, 150/minute, 4,500/hour, 20,000/day, 500,000/month — [Rate limits](https://developers.yanoljacloudsolution.com/docs/errors-and-rate-limits)
- API key lasts 8 hours; client secret must be rotated every 30 days; IP allowlist available — [Authentication](https://developers.yanoljacloudsolution.com/docs/authentication)
- "YCS API doesn't support idempotency keys yet", so blind retries can create duplicate bookings — [Rate limits](https://developers.yanoljacloudsolution.com/docs/errors-and-rate-limits)
- No OTA guest-message or review endpoint was seen in the API index — [API index](https://developers.yanoljacloudsolution.com/llms.txt)

**Older API**
- api.ezeetechnosys.com documents HotelCode + AuthCode calls such as "Pull Historical Bookings" (search excerpt; the site returned HTTP 406 to a direct read) — [eZee API](https://api.ezeetechnosys.com/?p=751)
- YCS refers to moving "from the old Open API platform" — [Event reference](https://developers.yanoljacloudsolution.com/docs/event-reference)

**Channels and security**
- "You can connect to 130+ channels, including Booking.com, Expedia, Airbnb, and Agoda"; claims "Premier Partner of Booking.com and Elite Partner of Expedia". Other YCS pages say 160+. Accor is not named on this page — [YCS channel manager](https://yanoljacloudsolution.com/platform/channel-manager)
- Airbnb listed YCS as Preferred (not Preferred+) in 2025 — [Airbnb 2025](https://news.airbnb.com/announcing-our-2025-preferred-software-partners/)
- States ISO 27001:2022 (BSI), SOC 2 Type II, PCI DSS v4.0 Level 1; hosted on AWS — [Security](https://yanoljacloudsolution.com/security-and-compliance), [FAQ](https://developers.yanoljacloudsolution.com/docs/faq)

### Inferences
- Published cost with API: $484/month at 104 units and $678/month at 284 (Essential + $100). This assumes the $100 is monthly, like the neighbouring add-ons; the page says only "per package".
- If the resort already pays for YCS PMS, the added cost could be about $100. It may be on an older eZee plan with a different price.

### Gaps
- Which YCS products the resort has. An ipms247.com booking page shows use of the booking engine, not that the PMS or channel manager is active.
- Whether published USD prices apply in Morocco.

## Accor connectivity (applies to all vendors)

### Takeaway
UNVERIFIABLE. None of the vendor lists checked names Accor as a channel.

### Cited Findings
- Accor chose its own subsidiary D-EDGE to run the TARS platform and roll out the next-generation reservation system (search excerpt) — [Hospitality Net](https://www.hospitalitynet.org/news/4109669/accor-chooses-d-edge-to-provide-the-next-generation-crs-to-their-hotels-worldwide)

### Inferences
- Accor sales usually come with an affiliation and Accor's own reservation system, so a normal channel-manager link is unlikely. Ask the resort whether it is Accor-affiliated.

## Alternatives

### Takeaway
None clearly beats YCS or Beds24 for one resort of this size. Several do not publish a usable price.

### Cited Findings
- HotelRunner: Essential Sell 1.25% of monthly channel booking revenue (minimum $29.95); Complete 1% (minimum $39.95); unlimited rooms; "On-demand API access" is listed among other plan features — [HotelRunner](https://hotelrunner.com/en/pricing/). Named Booking.com Premier Plus for 2027 (search excerpt) — [Hospitality Net](https://www.hospitalitynet.org/news/4136065/hotelrunner-once-again-earns-bookingcom-premier-plus-connectivity-partner-status-for-2027)
- Smoobu: from €29/month (Flex), €35 and €55 list for higher plans at the default unit count; price rises with units; "Full API Access" is listed — [Smoobu](https://www.smoobu.com/en/pricing/)
- QloApps channel manager: "$ 30 USD per month per property", or $300/year; syncs Booking, Expedia, Airbnb, Agoda with the QloApps PMS — [QloApps](https://qloapps.com/channel-manager/)
- Mews: per-room, quote only; open API — [Mews](https://www.mews.com/en/pricing)
- SiteMinder: $85 and $119/month plans (search excerpt; vendor page returned 403) — [Capterra](https://www.capterra.com/p/123133/SiteMinder/pricing/)

### Comparison (monthly, before tax)
Scores are the researcher's judgement, 0-5 each: price clarity, API fit, hotel fit at 100-284 units, security evidence, ease of adoption. Maximum 25.

| Vendor | 104 units | 284 units | Clarity | API | Hotel fit | Security | Ease | Total |
|---|---|---|---|---|---|---|---|---|
| YCS / eZee Essential + API | $484 | $678 | 4 | 4 | 5 | 5 | 4 | 22 |
| Beds24 (2 channels) | EUR 333.40 | EUR 873.40 | 5 | 4 | 3 | 2 | 3 | 17 |
| Channex + messages (no PMS) | $144 | $144 | 5 | 5 | 2 | 3 | 1 | 16 |
| Cloudbeds | ~$940-1,140, third party | not found | 1 | 4 | 5 | 3 | 3 | 16 |
| Mews | quote | quote | 1 | 4 | 5 | 3 | 2 | 15 |
| HotelRunner Complete | 1% of channel revenue, min $39.95 | same | 3 | 2 | 4 | 2 | 3 | 14 |
| SiteMinder | from $85, unconfirmed | not found | 2 | 2 | 5 | 2 | 3 | 14 |
| QloApps + channel manager | $30 + hosting | $30 + hosting | 4 | 3 | 2 | 1 | 2 | 12 |
| Smoobu | not computed | not computed | 3 | 4 | 1 | 2 | 2 | 12 |

YCS ease assumes the resort already runs YCS PMS; if not, it drops to about 2. Security scores for Cloudbeds, Mews, Channex, HotelRunner, SiteMinder, QloApps and Smoobu rest on little or no checking.

### Gaps
- Not assessed: Hostaway (pricing page was empty without scripts), Lodgify, Little Hotelier and Su API (returned 403, not bypassed), D-EDGE, Rentals United and NextPax.
