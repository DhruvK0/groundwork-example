# Research: e-signature, online payments, QuickBooks Online

## E-signature (US: ESIGN Act + UETA)
Four core requirements ([DocuSign: ESIGN & UETA](https://docusign.com/learn/esign-act-ueta),
[Adobe: ESIGN Act](https://www.adobe.com/sign/resources/esign-act.html)):
1. **Intent to sign** — an explicit act (typing/drawing + pressing "Sign").
2. **Consent to do business electronically** — consumers must get a consent disclosure and affirmatively agree.
3. **Association of signature with the record** — keep how the signature was made, tied to exactly what was signed.
4. **Record retention** — the signed record must be retainable and accurately reproducible for all parties.

Groundwork design: consent checkbox with disclosure text; typed or drawn signature; we store signer name/email, method,
image or typed text, IP, user agent, timestamp, and a SHA-256 hash of the exact document snapshot signed; a signed PDF
with a signature certificate page is downloadable by both parties. Snapshot is immutable (the baseline).

## Payments
Stripe US standard pricing (checked 2026-12): cards **2.9% + $0.30**; ACH Direct Debit **0.8% capped at $5**
([Stripe pricing](https://stripe.com/pricing)). Residential deposits of $10–50K make ACH much cheaper; firms often pass
card fees through. **Assumption/flag:** card surcharging is regulated (card-network rules, some states restrict it), so
pass-through is an org setting, off by default, and shown to the client as a separate "processing fee" line before paying.

## QuickBooks Online API (v3, REST, OAuth 2.0)
([Intuit: create a request](https://developer.intuit.com/app/developer/qbo/docs/get-started/create-a-request),
[REST API features](https://developer.intuit.com/app/developer/qbo/docs/learn/rest-api-features))
- Base URL: `https://sandbox-quickbooks.api.intuit.com/v3/company/{realmId}/{entity}?minorversion=…` (prod: `quickbooks.api.intuit.com`).
- Entities we use: `customer` (DisplayName), `invoice` (CustomerRef, Line[].SalesItemLineDetail.ItemRef, DocNumber),
  `payment` (CustomerRef, TotalAmt, Line[].LinkedTxn → Invoice), `bill` (VendorRef, AccountBasedExpenseLineDetail.AccountRef), `vendor`.
- Two-way: push customers/invoices/payments/bills; pull payments recorded directly in QBO (query `select * from Payment where MetaData.LastUpdatedTime > …`).
- QBO stays the general ledger; Groundwork keeps job-level truth and stores the QBO id on each synced record.
