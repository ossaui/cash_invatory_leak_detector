# Folio · Cashflow & inventory

A Next.js 15 App Router portal for reviewing idle inventory and margin erosion. The app computes the numbers in TypeScript and uses PostgreSQL with pgvector for the private analyst. A public, fictional example works without credentials.

## Try the sample

Use Node.js 22.9 or newer and npm.

```sh
npm ci
npm run dev
```

Open [the portal](http://localhost:3000/portal), choose **Ask analyst**, and try **Where is my cash trapped?** The sample has 24 SKUs, ₹2,61,240 tied up at cost, four margin alerts and five ranked actions. SKU-402 contributes ₹1,40,000 from 80 units costing ₹1,750 each. Download the [sample ledger](http://localhost:3000/sample.csv) to see the input format. Sample chat uses only the fixture, with no private database, model or Redis access.

## Enable private workspaces

1. Create a PostgreSQL database on Neon or Supabase. Enable the vector extension or use a migration role that can create it. Run [db/schema.sql](db/schema.sql) once in the provider SQL editor. The script can be rerun. It creates a private `folio` schema. Keep it out of public API schemas.
2. Copy [.env.example](.env.example) to `.env.local` and set `DATABASE_URL` to a pooled PostgreSQL connection string with TLS. A runtime role separate from the migration owner needs usage on `folio` and the vector extension schema plus read/write permissions on the Folio tables. Never expose the database credentials to the browser.
3. Alternatively, after configuring the URL, run `npm run db:migrate` with migration credentials. Run migrations separately from the Vercel build.
4. Set `NEXTAUTH_URL` to the exact site origin, such as `http://localhost:3000`. Create a Google OAuth web client. Register the callback at `<origin>/api/auth/callback/google` for each development and production origin. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Generate two independent secrets. Run the following command twice, using one result for `NEXTAUTH_SECRET` and the other for `PII_ENCRYPTION_KEY`. Store them in the hosting secret manager. The encryption key must contain exactly 64 hexadecimal characters.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

6. Restart the app and sign in with a verified Google account. Upload the sample file, then reload to confirm the private report persisted. A new upload replaces only that account’s previous report.

The server derives the owner from the Google subject. Only the verified email `ambar0gurav@gmail.com` gets the admin role. The admin page shows workspace counts and the payment setting. Admin chat is subject to the same ownership rules as client chat. No email address is returned in a session. Account emails and Redis answer values use AES-256-GCM with randomized nonces and context binding. Preserve the encryption key and plan a data migration before rotating it.

## Input contract

Upload UTF-8 CSV or a single-sheet .xlsx file with a header row, up to 4 MB, 30,000 data rows, 1,000 SKUs and 64 columns. The workbook reader caps expanded XML at 16 MB. Paste values before uploading. Formulas, ambiguous dates, .xls files, returns, negative amounts and non-integer quantities are unsupported.

| Column | Meaning |
| --- | --- |
| `sku` | Product code, case-insensitive, 1–48 characters. Start with a letter or digit. Other allowed characters are dot, slash, underscore and hyphen. Store codes with leading zeros as text. |
| `date` | YYYY-MM-DD or an Excel 1900-system date serial without time. |
| `unitsSold` | Incremental daily units or transaction units. Use zero to record idle stock. |
| `remainingQty` | Closing units on hand. Repeated rows on a date must agree on the daily snapshot. |
| `unitCost` | INR cost per unit on that date, up to two decimals without grouping or currency symbols. |
| `sellingPrice` | INR selling price per unit, formatted like unit cost. |

Use a complete 90-day history with an up-to-date closing row for **every** SKU. Missing sales count as zero. Unlisted SKUs cannot be detected. Repeated sale rows add to sales, so remove duplicates before import. Keep names, personal identifiers and payment details out of product codes. Extra columns are ignored. The app discards the uploaded file after analysis. Report JSON, SKU identifiers, financial aggregates and search chunks are stored in PostgreSQL in readable form.

### Calculations

- The window includes the selected end date and 89 prior UTC calendar dates. It defaults to the latest date in the file. The latest closing stock snapshot is used once per SKU. Positive remaining quantity and fewer than two units sold trigger the stock flag.
- Cash tied up is unit cost multiplied by closing units. All currency fields in the report API and JSON are integer paise. Percentages use basis points. Gross margin is (selling price − unit cost) / selling price. A zero price triggers review with undefined margin.
- The margin alert fires below the chosen floor (15% by default) or when the latest change raised cost at an unchanged price. The comparison skips unchanged snapshots. The target price restores the floor and, where possible, the prior margin after a flat-price cost increase. It rounds up to the next paise.
- The five largest rupee amounts are shown, with one action per SKU. Slow stock takes priority. Its book value is at cost. Repricing potential equals incremental unit price times trailing 90-day units, assuming unchanged sales volume and cost. The two amounts must not be summed as realized profit.
- Monthly totals cover recorded sales and cost of sales in the file. Missing months have no observations. They are omitted. The report does not model bank balances, collections, overhead, demand elasticity or realized clearance proceeds.

## Analyst and cache

Each successful upload indexes summary, SKU, action, supplier draft, top seller and monthly facts in the same transaction as the new active dataset. The previous dataset and chunks are deleted on commit. A failed import rolls back. PostgreSQL filters both the session user ID and active dataset ID in a materialized query before cosine ranking.

The server builds 256-dimensional local domain vectors from shared finance concepts and hashed token features. This keeps indexing independent of remote embedding quotas. Exact identifiers and report rankings take priority. Nearest matches are thresholded. This English vocabulary is intentionally limited. Ask for a SKU, a report-wide month such as 2026-07, or a supported action. Chat does not retain a copy of raw transactions or supply a separate monthly breakdown per SKU.

- Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to enable Upstash. A SHA-256 key includes tenant, immutable dataset UUID and normalized question. A second entry uses cosine similarity of at least 0.95 within a small allowlist of equivalent unqualified requests. SKU and date questions only use exact keys. Entries expire after 24 hours. The active-version check runs before both cache reads. Old keys become unreachable immediately and expire naturally. A Redis outage falls back to retrieval.
- Optionally set an HTTPS OpenAI-compatible streaming chat completions URL, API key and supported model ID via `ANALYST_API_URL`, `ANALYST_API_KEY` and `ANALYST_MODEL`. Choose a provider and model within your own quota. When enabled, a fresh question and its retrieved evidence go to that provider. Review its handling of financial data before enabling it. Leave the key unset to keep answers local.
- The model selects and quotes evidence. The server accepts only complete verified content or matching SKU sentences, attaches its own citations and streams newline-delimited JSON. Missing or invalid output falls back to the original facts. A supplier message is a draft only. The app never sends WhatsApp messages.
- Limit per account is four upload attempts and twenty private questions per minute. The server does not log ledger rows, questions or provider responses. Avoid enabling body logging in external proxies or telemetry.

## Vercel

Import the branch in Vercel as a Next.js project with the repository root as the project directory. Use Node 22 or 24 and the default build command. Set server variables in the appropriate deployment environment. Configure the deployed origin and its Google callback URL, then redeploy. Use a stable domain for authenticated previews. No background worker, persistent disk, paid embedding API or separate API host is required.

Vercel [Hobby terms](https://vercel.com/legal/terms) limit use to personal or non-commercial projects. Use fictional data for a public demo and keep `ENABLE_PAYMENTS=false`. Free database, Redis, model and hosting allowances are independent and can change. The 4 MB upload limit leaves room for multipart overhead under the [default function request limit](https://vercel.com/docs/functions/limitations).

For a deployment that permits commercial use, set `ENABLE_PAYMENTS=true` to expose the authenticated UPI QR and GPay links for `nn0242941-1@oksbi`. The payer enters the agreed amount. Reconcile payments manually. A click or redirect never marks an invoice paid.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run test:http
```

The tests use local PostgreSQL via PGlite with pgvector, synthetic workbooks and mock Redis/model responses. The HTTP test starts the compiled Next.js server and a temporary database on loopback ports 34167 and 54167. It uses temporary signed test sessions, exercises uploads, the private portal, authorization, version changes and the payment page, and makes no real payment. Live Google, cloud database, Redis, AI and payment-app connections require separate deployment checks.
