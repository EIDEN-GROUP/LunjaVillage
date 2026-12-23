# Moroccan Compliance — What the Software Supports (Not Legal Advice)

> This is a software requirements summary, not legal advice. The operator must validate every item with Moroccan counsel, the accountant and the relevant authorities before production use. Sources are those gathered in `research/README.md`, `research/Lunja Village Final Report.html` and `research/research_notes/…/morocco.md` (checked 22 December 2026).

## 1. Guest declaration — Law 80-14 (arts. 36–38, 48) & Decree 2-15-865

**What applies:** tourist accommodation establishments must declare guests electronically (daily, before 08:00 according to the research summary), keep the individual accommodation bulletins for one year, and produce identity documents at check-in. Penalties can reach 1–6 months' imprisonment and/or MAD 50,000–100,000. STDN accepts a structured file import; no public API was found.

**What the platform provides**
- Front desk captures each reservation’s arrival date, adults/children, unit type and guest nationality; guest records store document type, **masked** document number, nationality and expiry.
- `GET /api/v1/frontdesk/declarations?date` lists guests staying on a date with `declaration_status` (`pending → exported → reconciled`).
- “Export CSV” (`GET /api/v1/frontdesk/declarations/export?date`) produces a UTF-8 file with reference, guest, nationality, document type/number (masked for non-privileged roles), stay dates, occupancy and unit type, then marks pending rows as `exported` and writes an audit event.
- Retention field: guest records keep document metadata with the reservation; a production retention job should purge declaration data 12 months after departure (documented gap to schedule).

**What stays with the operator:** STDN access and credentials, the actual daily filing before the deadline, the approved bulletin format, corrections, and confirming whether a custom PMS can submit electronically or only via the STDN Excel import. The platform does **not** claim to file declarations automatically.

## 2. Personal data — Law 09-08 & CNDP

**What applies:** guest names, contacts, identity data and stay/payment records are personal data. The controller must make CNDP filings (F-214 for online sales; F-118 for hosting abroad when applicable; national ID card numbers may require prior authorisation, form F-112 per the research notes). Data subject rights (access, rectification, opposition) must be supported.

**What the platform provides**
- Data minimisation: only fields needed for the booking and legal duties; raw ID documents are never stored (masked metadata only); card data is out of scope entirely.
- Consent separation: `marketing_consent` is an explicit guest flag never inferred from a booking.
- Access control: RBAC + PII masking; `guests:pii` is only granted to GM, reservations manager and front desk.
- Transparency: privacy notice and booking terms in FR/EN/AR, editable in Settings → Property & policies and rendered on the website before checkout; terms acceptance timestamp stored on the reservation.
- Data subject workflows: guest profile edit (rectification), export via reports/CSV, deletion can be performed by an administrator/SQL procedure with audit.
- Audit trail of administrative access and exports (`audit_events`).

**What stays with the operator:** determine the legal data controller (owner/operator, EIDEN or another entity), sign the processor agreement, complete CNDP declarations/authorisations, decide hosting location (EU countries are on the 2015 recognised list per the research; USA is not), file F-118 if hosting/access is abroad, and approve retention periods.

## 3. Invoicing, VAT & tourist tax

**What applies:** VAT on accommodation 10% (CGI 2026); tourist tax depends on classification and commune; invoice mentions and numbering must satisfy accounting rules; e-invoicing has no fixed start date yet per the research.

**What the platform provides**
- Settings: `vat_rate_percent` (10), `tourist_tax_minor` (MAD 22/adult/night placeholder), `deposit_percent` (20), invoice series (`FAC`) and legal footer (ICE placeholder in the demo). All editable, all applied consistently in quotes, folios, invoices and reports.
- Automatic folio lines: room night-by-night, promotion/discount, VAT, tourist tax, manual extras/adjustments.
- Sequential, gap-free invoice numbering per series & year (`FAC-2026-000001`), immutable snapshots of customer and lines, cancellation with reason, print-ready invoice view.
- Reports separate gross room revenue, discounts, VAT, tourist tax, collected payments, refunds and outstanding balances; OTA commission tracked separately.

**What stays with the operator / accountant:** confirm VAT rate and taxable base, actual tourist tax rate and collection rules, legal mentions (ICE, RC, IF, address), invoice series, deposit/refund policy, and e-invoicing obligations. The seeded ICE and footer are placeholders and must be replaced.

## 4. Payments & foreign exchange

**What applies:** card acquiring is moving to a multi-acquirer market (CMI no longer signs new merchants; NAPS, YouCan Pay, banks publish offers; NAPS ePay publishes 1.65% national / 3.2% international + MAD 1). Surcharging customers is prohibited. Service-export income must be repatriated within 90 days.

**What the platform provides:** payment methods `cash`, `bank_transfer`, `card_terminal` (reference only), `payment_link`, `ota_collect`, `other`; **no card data storage**; online checkout limited to pay-at-property and bank transfer with a 20% deposit instruction; a disabled flag (`PAYMENTS_CARD_ENABLED=false`) and documented extension point for a hosted PSP redirect.

**What stays with the operator:** choose and contract a licensed provider, approve its fees, configure treasury/repatriation, and only then enable card payments through a hosted/tokenised flow (never in our database).

## 5. Consumer information & tourism classification

**What the platform provides:** total price incl. taxes, cancellation policy, rate-plan conditions, hotel identity and contacts shown before confirmation; terms acceptance stored. Tourist tax and check-out time are settings, not hard-coded. The “210 hotel suites” figure from the old website is **not** loaded as sellable inventory.

**What stays with the operator:** official classification (which drives tourist tax), accurate facility descriptions, and confirming the operating/management rights for every unit and OTA listing.

## 6. Go-live gate (summary)

Before any real guest data enters the system:
1. Written management authorization, inventory register signed off, unit ownership/operating rights confirmed.
2. Legal entity & CNDP formalities completed (controller/processor, F-214, F-118/F-112 as applicable).
3. Hosting location approved; production server hardened; backups off-site and restore tested.
4. MFA enforced for privileged roles (`MFA_ENFORCED_ROLES`); passwords rotated; individual named accounts only (the bootstrap creates one administrator, add staff from Settings → Users).
5. Producer/operator confirms STDN procedure and trains front desk on the declaration export workflow.
6. Accountant validates VAT, tourist tax, invoice series/mentions and payment provider contract.
7. External penetration test / security review and staff training completed; rollback plan documented.
8. Existing website booking CTA switched only after UAT and written cutover approval.
