# Morocco: legal, payment and tax requirements (hotel dashboard + direct booking site)

All sources opened 22 December 2026 unless marked "search summary only". Quotes are from the French official text; English translations are mine. LAWYER / ACCOUNTANT marks points a Moroccan professional must confirm. This is research, not legal advice.

| # | Claim | Verdict |
|---|---|---|
| 1a | Stripe not available to Moroccan companies | CONFIRMED (Morocco absent from Stripe's own list) |
| 1b | PayPal in Morocco | Merchant fee page exists for Morocco and lists receiving and withdrawal fees; repatriation terms UNVERIFIABLE |
| 2 | CMI barred from signing new merchants since Nov 2024, by joint communique | PARTLY: the ban is right, the source attribution is wrong, and the picture has moved on |
| 3 | Law 80-14 arts 36-38 + Decree 2-15-865: daily electronic declaration, one-year archive | CONFIRMED |
| 3b | STDN has an API or file import | PARTLY: official Excel import; no public API found |
| 4a | Website must be declared to CNDP; hosting abroad needs form F-118 | CONFIRMED, with an important extra: national ID numbers trigger prior AUTHORISATION |
| 4b | Law 09-08 has been reformed | WRONG as of today: no adopted reform found |
| 5a | Law 05-20 imposes hosting rules on an ordinary hotel | WRONG on the text of art. 1, unless designated (LAWYER) |
| 5b | 7-day withdrawal right does not apply to dated accommodation | CONFIRMED (art. 42), but information duties still apply online |
| 5c | E-invoicing has a fixed 2026/2027 start date | WRONG: no decree, threshold or date found |
| 5d | VAT on accommodation is 10% | CONFIRMED for CGI 2026; 2027 text not checked directly |
| 5e | Taxe de sejour | CONFIRMED national ranges; the commune's actual rate UNVERIFIABLE online |
| 5f | Taxe de promotion touristique | UNVERIFIABLE from official sources |
| 5g | OTA foreign-currency payouts must be repatriated | CONFIRMED for service exports: 90 days |

## 1. Stripe and PayPal

### Takeaway
A company registered only in Morocco cannot plan on Stripe. PayPal is a possible secondary method, expensive and with exchange-control questions, not the main checkout.

### Cited Findings
- Stripe's availability page lists 51 countries/regions and does not include Morocco. African entries are Cote d'Ivoire, Ghana, Kenya, Nigeria and South Africa, labelled "Extended network" and linking to Paystack. — [Stripe global](https://stripe.com/global)
- For businesses outside supported countries the page promotes Stripe Treasury with stablecoins but says "Payments not supported yet." — [Stripe global](https://stripe.com/global)
- PayPal publishes a Morocco merchant fee page (page update 28 Oct 2026): 4.40% + fixed fee on standard domestic receipts; bank withdrawal free above MAD 2,000 without conversion, MAD 30 below; conversion of balances 3.0% above base rate; 2.0% + USD 1.50 through third-party providers. — [PayPal MA merchant fees](https://www.paypal.com/ma/webapps/mpp/merchant-fees)
- PayPal withdrawals in dirhams through the Cash Plus app were announced in a company press release. — [Zawya](https://www.zawya.com/en/press-release/companies-news/cashplus-partners-with-paypal-to-simplify-withdrawals-and-global-shopping-for-moroccos-digital-generation-j5jhisl1)
- Withdrawal to Attijariwafa bank was announced in November 2014; whether it still operates was not checked. — [EPI](https://www.electronicpaymentsinternational.com/news/attijariwafa-bank-paypal-launch-new-service-for-moroccan-merchants-241114-4448393)

### Inferences
- Stripe through a foreign group company would raise exchange-control, tax and contract questions. LAWYER + ACCOUNTANT.

### Gaps
- PayPal's Morocco user agreement did not load. A 30-day repatriation condition for PayPal balances appeared only in a search summary; do not state it as fact.

## 2. CMI and card acquiring

### Takeaway
CMI may not sign new merchants and had to sell its whole merchant book by 31 January 2026 (private) and 30 April 2026 (public). It survives as a shared technical processor. A hotel now contracts with a licensed payment institution. NAPS is the only one for which I found published e-commerce prices and features that fit a hotel.

### Cited Findings
- 31 Oct 2024: the Conseil de la concurrence made the CMI and shareholder-bank commitments binding (decision 152/D/2024). CMI undertakes to "S'interdire de démarcher tout nouveau client ou de conclure de nouveaux contrats d'adhésion aux systèmes cartes ou de contrat lié à son activité passerelle de paiement en ligne" (refrain from soliciting any new client or concluding new card-acceptance or online-gateway contracts). — [Conseil communique, 4 Nov 2024](https://conseil-concurrence.ma/wp-content/uploads/2024/11/Communique-CC-FR.pdf)
- That November 2024 communique is the Conseil's alone; Bank Al-Maghrib representatives attended the session. The case followed a complaint by NAPS. — [same](https://conseil-concurrence.ma/wp-content/uploads/2024/11/Communique-CC-FR.pdf)
- 31 Oct 2025: deadline extended to 31 January 2026 for ordinary merchant contracts and 30 April 2026 for public bodies, with a daily penalty for overrun. CMI continues as a multi-acquirer technical platform. — [Conseil communique](https://conseil-concurrence.ma/wp-content/uploads/2025/10/Communique-CMI-du-31-10-2025-Fr.pdf)
- 10 July 2026: this is the JOINT Conseil + Bank Al-Maghrib communique. It says the decision "interdit au CMI de démarcher de nouveaux commerçants à compter du 1er novembre 2024" and that the market has moved to a "multi-acquéreurs" architecture. — [Joint communique](https://www.bkam.ma/fr/content/download/847294/9161367/CdP_Conjoint_BAM_CC.pdf)
- 13 July 2026: domestic interchange cap cut from 0.65% to 0.50% (excl. tax) from 1 October 2026 (decision 265/W/2026). Surcharging the customer is prohibited: the merchant commission cannot "en aucun cas, être répercutée sur le client" (in any case be passed on to the customer). — [Bank Al-Maghrib](https://www.bkam.ma/content/download/847360/9161788/CdP_interchange.pdf)
- December 2025 notifications: six buyers of CMI assets: Naps, Attijari Payment, Lana Cash, CDM Pay, Maroc Traitement de Transactions (M2T), Al Filahi Cash. — [Le360](https://fr.le360.ma/economie/paiements-electroniques-six-projets-dacquisition-des-actifs-du-cmi-notifies-au-conseil-de-la_ZFU2DQU6ABHEFGZ4DROCQIK534/)
- The latter five were notified for terminals plus online acceptance and gateway contracts; Naps for terminals only (Naps already had its own online product). These were notifications, not final awards. — [Aujourd'hui le Maroc](https://aujourdhui.ma/?p=508419)

#### Provider comparison (published facts only)
| Provider | Hosted page | Foreign cards | 3-D Secure | Currency | Published fee |
|---|---|---|---|---|---|
| NAPS ePay | Yes; also API, payment link, pre-authorisation, card on file | Yes | Yes | MAD or customer's currency (DCC) | 1.65% national; 3.2% international/premium; + MAD 1 per successful transaction; ePay Go MAD 6,900 + 2,900/yr; Premium MAD 29,900 + 5,900/yr; card on file MAD 6,000 |
| YouCan Pay | not checked | not stated | not stated | caps in MAD | 3.9% + MAD 2 (Moroccan cards); default caps MAD 5,000/day and 35,000/week |
| Attijari Payment | not found | not found | not found | not found | none found |
| Lana Cash, CDM Pay, M2T, Al Filahi Cash, Saham Paiements, Payzone (VPS) | not found | not found | not found | not found | none found (Payzone site refused access) |

- NAPS figures (MAD, excl. VAT): [fees](https://naps.ma/tarifs/); features: [online payments](https://naps.ma/paiements-en-ligne/). YouCan Pay: [pricing](https://youcanpay.com/pricing)
- CMI launched online DCC with Global Blue in February 2025, before the sale of its merchant book. — [FNH](https://fnh.ma/article/actualite-economique/cmi-maroc-paiement-en-ligne-commerce)

### Inferences
- "Customer pays in own currency" (DCC) is not the same as the hotel being settled in EUR/USD. Ask each acquirer about settlement currency.
- YouCan Pay's default caps make it unsuitable for resort deposits.
- Request written quotes from NAPS, Attijari Payment and the hotel's own bank's payment affiliate. Ask for: hosted page, 3-D Secure 2, pre-authorisation, refunds, settlement currency, payout delay, webhook/API documentation.

### Gaps
- No official current list of acquirers active in e-commerce was found. HPS, Chaabi Payment and Bank of Africa's position were not established.
- If the hotel already had a CMI contract, find out which buyer now holds it.

## 3. Guest declaration (STDN)

### Takeaway
The duty is criminal-law backed: declare every guest electronically each day before 08:00 and archive signed forms for one year. STDN is the official portal, https://www.stdn.ma. The realistic integration is generating its Excel import file; I found no public API.

### Cited Findings
- Law 80-14 art. 36: the operator must "déclarer quotidiennement auprès de l'administration, par procédé électronique dénommé télé-déclaration, les données relatives à sa clientèle" (declare daily, electronically, the data on its guests), on the day of arrival, in compliance with data-protection law. — [Law 80-14, BO 6404, 15 Oct 2015](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n°80-14-Fr.pdf)
- Art. 37: the guest must produce identity documents and complete and sign an individual form on arrival. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n°80-14-Fr.pdf)
- Art. 38: forms must be "archivés par lesdits exploitants pendant une période d'une année" (archived for one year) and given to police or gendarmerie on request. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n°80-14-Fr.pdf)
- Art. 48: one to six months' imprisonment and a fine of MAD 50,000 to 100,000, or one of the two, for breach of arts 36-38; art. 50 doubles penalties on repeat offence. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n°80-14-Fr.pdf)
- Art. 56 gave two years to comply from publication of the implementing text. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n°80-14-Fr.pdf)
- Decree 2-15-865 of 9 June 2016, art. 1: declaration "chaque jour avant huit heures (8 h) suite à leur arrivée et à leur départ" to the DGSN or Gendarmerie royale. The tourism ministry gets statistics only. — [Decree, BO 6488, 4 Aug 2016](https://mtaess.gov.ma/wp-content/uploads/2025/06/Decret-n°2-15-865-teledec.pdf)
- Decree art. 3: registration and an authentication certificate or security dongle. Arts 4-6: if down over 24 hours, deposit paper copies before 08:00; operator has 48 hours to fix its own problems; missing data must be entered within 72 hours of recovery. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Decret-n°2-15-865-teledec.pdf)
- Mandatory form fields (Annex 1): room number (at the head of the form), surname, first name, sex, nationality, date of birth, country of residence, number of children under 18, arrival date, expected departure date, type of ID (CNIE, passport, residence permit, other), ID number. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Decret-n°2-15-865-teledec.pdf)
- Complementary fields: place of birth, home address, city, socio-professional category, reason for stay, how the stay was organised. Date and guest signature close the form. — [same](https://mtaess.gov.ma/wp-content/uploads/2025/06/Decret-n°2-15-865-teledec.pdf)
- STDN home page: titled as the portal for tele-declaring hotel nights, copyright 2012 Direction Générale de la Sûreté Nationale. — [stdn.ma](https://www.stdn.ma)
- The official guide (Interior, Tourism, DGSN, Gendarmerie) says the declaration is obligatory daily before 08:00. It documents an Excel template from "Espace pratique", files named JJMMAAAAhhmm, then "Importer des nuitées". It says the system can be fed by importing PMS data. — [Guide, hosted by MGH, 2024](https://www.mgh-association.com/wp-content/uploads/2024/12/Guide-Teledeclaration-def.pdf)
- The same guide says paper forms must CONTINUE to be deposited, and the guest register stamped monthly, until DGSN/Gendarmerie grants a dispensation. It also covers zero-night days. Souss-Massa support: stdn_agadir@tourisme.gov.ma. — [Guide](https://www.mgh-association.com/wp-content/uploads/2024/12/Guide-Teledeclaration-def.pdf)
- The user manual adds an import report, closing each stay with the actual departure date, and that identity fields cannot be edited after entry. — [Manual, third-party copy](https://gohotel.ma/wp-content/uploads/2020/03/Manuel_utilisation-stdn-teledeclation-hotel-maroc.pdf)

### Inferences
- With Arabic publication on 25 July 2016, the art. 56 grace period ended around July 2018, so the duty is in force now.
- Guide and law differ: art. 38 exempts operators from depositing forms, while the guide keeps the deposit until dispensation. Ask the local DGSN/Gendarmerie in writing. LAWYER.
- Dashboard: collect the Annex 1 fields, export the official template, track each day's status before 08:00, record zero-night days and departures. Do not automate the portal login.

### Gaps
- Exact Excel columns and technical specifications sit in "Espace pratique" and were not opened. The hotel should download the current template.

## 4. Data protection (Law 09-08 / CNDP)

### Takeaway
File F-214 for online sales and for customer management, F-118 for any hosting abroad, and treat guest ID data separately, because processing the Moroccan national ID number needs prior authorisation (F-112). EU hosting is on the recognised list; the United States is not.

### Cited Findings
- Art. 12: processing requires prior authorisation for listed categories, including "des données comportant le numéro de la carte d'identité nationale de la personne concernée", and prior declaration in other cases, "Sauf dispositions législatives particulières" (unless specific legislation provides otherwise). — [Law 09-08, Ministry of Justice](https://adala.justice.gov.ma/api/uploads/2024/04/30/Protection%20des%20personnes%20physiques-1714464099884.pdf)
- Forms: customer management = F-214 (deliberation 32-2015); online sales = F-214 (deliberation 508-AU-2014); CCTV = F-214 (350-2013); other declaration = F-211; prior authorisation = F-112; transfer abroad = F-118 (236-2015). — [CNDP procedure, 24 July 2025](https://www.cndp.ma/wp-content/uploads/2025/07/CNDP_Procedure-de-Notification-des-traitements_20250724.pdf)
- Deliberation 508-AU-2014 art. 10: transfer abroad must be notified first, "notamment dans le cas d'hébergement ou de stockage des données sur des serveurs situés à l'extérieur du territoire national" (notably hosting or storage on servers outside Morocco). — [CNDP 508-AU-2014](https://www.cndp.ma/wp-content/uploads/2023/01/deliberation-n-508-AU-2014-14-11-2014.pdf)
- Same, art. 4: the internal customer code must be neither a bank card number nor a national identifier such as the CNI or passport number. — [CNDP 508-AU-2014](https://www.cndp.ma/wp-content/uploads/2023/01/deliberation-n-508-AU-2014-14-11-2014.pdf)
- Same, art. 6: card numbers may be kept only with express consent; expiry date and verification codes may never be kept after the transaction; web analytics up to six months. — [CNDP 508-AU-2014](https://www.cndp.ma/wp-content/uploads/2023/01/deliberation-n-508-AU-2014-14-11-2014.pdf)
- Same, arts 7-8: privacy notice must cite the controller, purposes, recipients, transfers, rights contact and CNDP receipt reference; analytics needs information and consent. — [CNDP 508-AU-2014](https://www.cndp.ma/wp-content/uploads/2023/01/deliberation-n-508-AU-2014-14-11-2014.pdf)
- Deliberation 32-2015: customer data kept no longer than the commercial relationship needs, with archiving allowed for proof or legal duty. ID document numbers are not among its listed data. — [CNDP 32-2015](https://www.cndp.ma/wp-content/uploads/2023/01/deliberation-n-32-2015-13-02-2015.pdf)
- Recognised countries (18 Dec 2015): Germany, Austria, Belgium, Bulgaria, Canada, Cyprus, Denmark, Spain, Estonia, Finland, France, Greece, Hungary, Ireland, Iceland, Italy, Latvia, Liechtenstein, Lithuania, Luxembourg, Malta, Norway, Netherlands, Poland, Portugal, Czech Republic, Romania, United Kingdom, Slovakia, Slovenia, Sweden, Switzerland. Notification is still required. Croatia (EU) and the USA are absent. — [CNDP 236-2015](https://www.cndp.ma/wp-content/uploads/2023/12/deliberation-n-236-2015-18-12-2015.pdf)
- F-118: the underlying processing must already be notified; CNDP answers within 2 months, extendable once. — [CNDP transfer page](https://www.cndp.ma/notifier-une-demande-de-transfert-a-letranger/), [form](https://www.cndp.ma/wp-content/uploads/2025/09/CNDP-Transfert-Etranger-F118.pdf)
- Declaration receipt is issued within 24 hours; CNDP can move a file to the authorisation route within 8 days. — [CNDP declaration page](https://www.cndp.ma/notifier-une-declaration-type-de-declaration-formulaires/)
- Transfers to unlisted countries: express consent, contract necessity and other art. 44 cases, or CNDP authorisation based for example on contractual clauses. — [Law 09-08](https://adala.justice.gov.ma/api/uploads/2024/04/30/Protection%20des%20personnes%20physiques-1714464099884.pdf)
- Penalties (same law): art. 52 no declaration/authorisation, MAD 10,000-100,000; art. 55 excessive retention, art. 58 missing security and art. 60 unlawful transfer, each 3 months to 1 year and/or MAD 20,000-200,000; art. 61 misuse or disclosure to unauthorised third parties, even by negligence, 6 months to 1 year and/or MAD 20,000-300,000; art. 64 fines doubled for companies, with possible closure; art. 65 doubled on repeat. — [Law 09-08](https://adala.justice.gov.ma/api/uploads/2024/04/30/Protection%20des%20personnes%20physiques-1714464099884.pdf)
- Reform: a 26 Nov 2026 article relays an unnamed-source report that a draft has reached the government secretariat (SGG); its content is not public. — [Digital.ma](https://digital.ma/articles/donnees-personnelles-cndp-resolution-mondiale-technologies-protection-vie-privee)

### Inferences
- Host in a listed EU country, file F-118, and list every processor (hosting, email, channel manager, analytics). US-based sub-processors need the art. 44 route.
- Use a random guest ID, keep ID numbers in a separate encrypted store with restricted access, and delete after the one-year archive unless another duty applies.
- Law 80-14 requires ID to be PRODUCED and its number recorded; it does not say to keep a photocopy. Avoid storing scans by default. LAWYER.
- LAWYER: whether Law 80-14 counts as the "specific legislation" exception, or F-112 is still needed for CNIE numbers.
- Allow 2 to 4 months before go-live for CNDP filings.

### Gaps
- No CNDP text specific to hotel ID copies was found. No later version of the 2015 country list was found.

## 5. Other rules

### Takeaway
The main build impacts are pre-contract information on the website, a separate tourist-tax line on invoices, a configurable tax engine, and a currency repatriation trail. E-invoicing should be prepared for but has no confirmed date.

### Cited Findings

#### Cybersecurity Law 05-20
- Art. 1 covers State bodies, local authorities, public enterprises and other public-law entities; "infrastructures d'importance vitale"; and operators (telecoms, ISPs, cybersecurity and digital service providers, internet platform publishers). Private hotels are not named. — [Law 05-20](https://adala.justice.gov.ma/api/uploads/2024/03/20/La%20cybersécurité-1710937403606.pdf)

#### Consumer Law 31-08
- Art. 36 gives 7 days' withdrawal, 30 if written confirmation is missing. — [Law 31-08](https://adala.justice.gov.ma/api/uploads/2024/03/01/protection%20de%20consommateur-1709283839988.pdf)
- Art. 42 disapplies arts 29, 32, 36 and 37 to "La prestation de services d'hébergement, de transport, de restauration ou de loisirs qui doivent être fournis à une date ou selon une périodicité déterminée". It then restores arts 29 and 32 (information and written confirmation) for contracts concluded electronically. — [same](https://adala.justice.gov.ma/api/uploads/2024/03/01/protection%20de%20consommateur-1709283839988.pdf)
- Art. 35: the supplier guarantees the security of the payment means offered. Art. 40: refund within 15 days if the service is unavailable. Art. 44: these rules are mandatory. — [same](https://adala.justice.gov.ma/api/uploads/2024/03/01/protection%20de%20consommateur-1709283839988.pdf)

#### Electronic invoicing
- CGI 2026 art. 145-IX requires businesses to have a computerised invoicing system meeting administration criteria, with application rules set by regulation. — [CGI 2026, third-party copy](https://upsilon-consulting.com/documents/cgi-2026-maroc.pdf)
- 10 Dec 2026: the platform is technically ready but go-live depends on an unpublished decree; model is pre-clearance with signed structured XML; no start date. — [Le Matin](https://lematin.ma/economie/facturation-electronique-au-maroc-la-plateforme-de-la-dgi-est-prete/380274)
- Finance Law 2027 (no. 60-26, reported in BO 7568 bis of 11 Dec 2026) provides phased application by turnover threshold set by regulation; suppliers to public bodies are outside the threshold. — [Maroc-Compta](https://www.maroc-compta.com/2026/12/loi-de-finances-2027-publiee-au-bo-7568.html)

#### VAT
- CGI 2026 art. 99-B-1: 10% with right of deduction for "les opérations d'hébergement et de restauration"; 20% is the standard rate. — [CGI 2026, third-party copy](https://upsilon-consulting.com/documents/cgi-2026-maroc.pdf)
- Two Finance Law 2027 summaries mention no change to accommodation VAT. — [Auditus](https://auditus.ma/publications/loi-de-finances-2027-principales-mesures/), [Maroc-Compta](https://www.maroc-compta.com/2026/12/loi-de-finances-2027-publiee-au-bo-7568.html)
- CGI also gives hotel companies a five-year corporate tax exemption on the share of profit from foreign-currency turnover duly repatriated, subject to a supporting statement by establishment. — [CGI 2026](https://upsilon-consulting.com/documents/cgi-2026-maroc.pdf)

#### Taxe de sejour (communal), Law 47-06 consolidated to 3 July 2025
- Art. 73 ranges, per person per night: luxury hotels, guest houses and convention centres MAD 15-30; hotels 5* 10-25, 4* 5-10, 3* 3-7, 1-2* 2-5; hotel clubs 10-25; riads and houses let to tourists 10-25; holiday villages 5-10; tourist residences 3-7; other establishments and forms 2-5. — [Law 47-06](https://adala.justice.gov.ma/api/uploads/2026/07/27/Dahir%20n%C2%B0%201-07-195%20portant%20promulgation%20de%20la%20loi%20n%C2%B0%2047-06%20relative%20%C3%A0%20la%20fiscalit%C3%A9%20des%20collectivit%C3%A9s%20locales-1785161433649.pdf)
- Art. 70: charged on top of the room price. Art. 71: children under 12 exempt. Art. 74: annual declaration before 1 April. Art. 76: operator collects it, shows it separately on invoices, and pays quarterly before the end of the following month. — [same](https://adala.justice.gov.ma/api/uploads/2026/07/27/Dahir%20n%C2%B0%201-07-195%20portant%20promulgation%20de%20la%20loi%20n%C2%B0%2047-06%20relative%20%C3%A0%20la%20fiscalit%C3%A9%20des%20collectivit%C3%A9s%20locales-1785161433649.pdf)

#### Taxe de promotion touristique
- A consultancy gives MAD 15 (luxury), 11 (5*) and 8 (4*) per person per night; other pages give different amounts. Search summary only; no official text opened. — [Upsilon](https://upsilon-consulting.com/quelle-fiscalite-des-hotels/)

#### Foreign exchange (IGOC 2026)
- A service export is a service rendered "au Maroc ou à l'étranger par un résident en faveur d'un non-résident" for payment. All receipts must be repatriated within "quatre-vingt-dix (90) jours à compter de la date de la réalisation des prestations de services". — [IGOC 2026, section 4, p. 68](https://www.oc.gov.ma/sites/default/files/reglementation/pdf/2026-01/IGOC%202026_0.pdf)
- Up to 70% of repatriated export receipts can be credited to a foreign-currency or convertible-dirham account (p. 159). — [same](https://www.oc.gov.ma/sites/default/files/reglementation/pdf/2026-01/IGOC%202026_0.pdf)
- Imported services that tourism operators may pay for include online booking, "dans la limite de 20% du montant facturé". Commissions deducted abroad under a representation or brokerage contract are limited to 10% (p. 69). — [same](https://www.oc.gov.ma/sites/default/files/reglementation/pdf/2026-01/IGOC%202026_0.pdf)
- Card slips or the acceptance network's statement count as proof of foreign tourists' card payments. — [same](https://www.oc.gov.ma/sites/default/files/reglementation/pdf/2026-01/IGOC%202026_0.pdf)

### Inferences
- Under-12s are exempt from taxe de sejour, but the police form counts children under 18: store ages or birth dates, not just a "child" flag.
- For each OTA booking store gross amount, commission, net payout, currency, stay-completion date and bank credit date, to evidence the 90 days and the commission share.
- ACCOUNTANT: which commission limit (20% or 10%) governs OTA payouts received net of commission; whether an OTA payout is a sale to a non-resident; VAT on OTA commissions; VAT on taxes and extras.
- The property's official classification (holiday village, tourist residence, club, hotel stars) decides the tax band. Read it from the classification decision, not from marketing copy.
- Keep all rates configurable, with effective dates.

### Gaps
- The commune's current arrêté fiscal (Agadir, Aourir or Taghazout, whichever has jurisdiction) was not found online. Ask the commune for it.
- The Finance Law 2027 official text was not opened; secondary summaries only. Law 05-20 designation lists are not public in what I read.
- The CGI copy came from a consultancy site, not tax.gov.ma.
- IGOC article numbers did not survive text extraction; page numbers are given instead.
