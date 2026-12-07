# Service operations dashboard

## Run it

I used Node **22.22.3**, pinned in `.nvmrc`. Run this command from the project root.

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). The command installs dependencies, builds the Angular and NestJS apps, and starts NestJS. The first install needs access to the npm registry. The dashboard uses local assets at runtime. The supplied input is in `data/service-usage.json`.

## What the lead sees and why

I show the request error rate first so the lead can see whether failures are rising, then the service with the highest typical daily p95 latency so they have somewhere to investigate. On this snapshot, the overall error rate rose from **0.35% to 0.60%**, and `search` had the highest median daily p95 at **1,102 ms**, up from **264 ms** for that same service.

The attention alert surfaces `search` because its own error rate rose from **0.84% to 2.70%**. Its service link changes the service filter. The dropdown and inclusive date range update the KPIs, chart, and table. Search matches service names in the table only. The URL keeps the applied filters and search so a reviewer can refresh or share a view. The data-quality panel shows what was changed and where coverage is missing.

## Data issues found and how I handled them

I ran `node scripts/profile.js`. There were 241 rows over October 1–30, 2026. Normalizing nine raw service labels left eight services, each in one observed region. The cleaner retained 238 rows.

| Issue | Example | Count | What I did and why |
| --- | --- | ---: | --- |
| Service casing | `Payments-API` | 1 label | Trimmed and lowercased service labels before checking for duplicates. |
| Identical duplicate | `payments-api`, Oct 12 | 1 extra row | Kept one copy so the day contributes once. |
| Conflicting duplicate | `payments-api`, Oct 19, 95,398 vs 588,035 requests | 1 group, 2 rows excluded | Excluded both records. There was no timestamp or source priority to decide which was authoritative. |
| Missing service-days | `web-gateway` and `payments-api`, Oct 19 | 1 source gap, 1 from the conflict | Recorded each gap and its reason. Where a service has no observation, its counts stay unknown. |
| Missing p95 | `media-resize`, Oct 5 and `auth-api`, Oct 15 | 2 values | Kept traffic counts and omitted those p95 values from the median. |
| Negative cost | `search`, Oct 9, −$130.28 | 1 value | Kept the signed cost and flagged it. It could be a credit and does not affect either KPI. |
| Extreme values | `search`, Oct 30, 9,911 errors and 1,389 ms | 9 error values, 1 p95 value, 1 cost value | Flagged values beyond three interquartile ranges from the quartiles. Kept the plausible `search` spikes. The cost flag is the negative cost already counted above. |

No rows were excluded for invalid structure or traffic counts in this file. The cleaner also rejects invalid dates and invalid required fields, including numeric strings for traffic counts. It keeps usable traffic when optional cost or latency is invalid. Counts for field flags can overlap with each other and with row removals.

## Metrics and formulas

- **Request error rate** is `sum(errors) / sum(requests)` over observed rows. The delta is `(current rate − prior rate) × 100` in percentage points. A zero request denominator yields an unavailable rate.
- **Highest median daily p95** takes each service’s median of available daily p95 values and shows the highest one. Its delta compares that service with its own prior median. For a selected service, I show its median directly. A missing daily p95 contributes no sample. This is a summary of daily percentiles, since the source does not include individual request latencies.
- **Comparison periods** default to the last seven calendar days in the snapshot and the previous seven. A custom date range uses an immediately preceding period of equal length. I show observed vs expected service-days and latency sample counts. The chart defaults to the full dataset, marks partial coverage, and breaks the line when a day has no observed rate.
- **Attention alert** uses the latest seven days and the seven before that, independent of the selected filters. A service needs at least five observed days and 10,000 requests in each period. Its error rate must rise by at least 0.5 percentage points and reach at least 1.5 times the prior rate. Traffic mix, missing days, and a single incident can still affect the comparison.

## Architecture

`backend-app` is the NestJS API. The repository loads and cleans the JSON once at startup. Pure TypeScript functions handle cleaning and metrics, and the service applies the route filters. The API exposes `/api/services`, `/api/usage`, `/api/summary`, and `/api/data-quality`.

`web-app` is Angular with Bootstrap 5 and an inline SVG chart. Nest serves the Angular build and Bootstrap assets on the same origin as the API. Both apps are npm workspaces with one lockfile and one root start command.

## Decisions and trade-offs

- I kept the API and web source in separate folders and served them from one Nest process, so the reviewer only needs one command and one port.
- I used Angular for the filter state and view updates. I kept Bootstrap local and drew the one trend directly in SVG, which keeps runtime requests on the local server.
- I used request-weighted rates because the services and days have different traffic volumes. I left unknown values visible in the coverage counts because filling gaps with zero would distort the comparison.

## Tests

Run `npm test` after dependencies are installed. It builds both apps and runs Jest. I ran it on Node 22.22.3 and all 22 tests passed across 3 suites. The unit tests use small inline fixtures for data issues, hand-calculated metrics, and alert thresholds. The NestJS/Supertest test checks the summary shape, inclusive date filtering, and `400` and `404` responses. Its repository also uses inline fixture data.

## What I’d change with more time

I’d add source timestamps or revision IDs first. That would let me choose the authoritative `payments-api` record on October 19 and recover the day. I’d also verify the meaning of negative costs with the data owner before adding a cost metric.

## Where I stopped

I finished the API, Angular dashboard, tests, attention alert, date filters, and table search. The app reads a local snapshot at startup. Updating the file takes effect after restart.
