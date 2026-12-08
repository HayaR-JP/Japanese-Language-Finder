# Japanese Language School Finder

A neutral search and comparison site for Japanese language schools in Japan. It helps students find the right school from more than 1,400 options, using the official government lists.

**Live site:** https://www.schoolfinder.workers.dev

**Status:** prototype. The school list is real and complete. Fees are collected for 37 Tokyo schools so far. Intakes, dorms, class sizes and contacts are still being collected and show as "Not yet collected".

## Features

- **Search and filters:** search by name, city or prefecture. Filter by region, prefecture, MOJ designated and MEXT certified. Filters for cost, start month, course length, dorm, class size and goal switch on as that data is collected.
- **Trust badges:** MOJ designated, MEXT certified, and whether the school is ready for the March 2029 certification deadline.
- **Map:** OpenStreetMap with a bubble per prefecture showing its school count. Zoom in to see a pin for each school with a known address. Schools that only have a prefecture so far are counted in the prefecture bubble and listed below the map.
- **Total cost calculator:** school fees (real figures for 37 Tokyo schools, a typical price otherwise), rent by region, living costs, visa extension fees and part-time income. Shows the course total, a monthly breakdown and the amount to have ready at the start. Every figure says where it comes from.
- **Compare:** up to 3 schools side by side.
- **Inquiry form:** students can contact a school from its card. See [Inquiries](#inquiries).
- **6 languages:** English, 日本語, नेपाली, 中文（简体）, Tiếng Việt, မြန်မာ.
- **Mobile-first** layout.

## Data sources

| Data | Source | Date |
| --- | --- | --- |
| 1,370 designated schools | Immigration Services Agency (MOJ) notice 平成二年法務省告示第百四十五号, Tables 1 and 3 | 20 Oct 2026 |
| English school names (about 800) | MOJ reference list of Table 1 schools in English | 20 Oct 2026 |
| 174 certified schools, with address, capacity and website | MEXT portal, list of certified Japanese language institutions (認定日本語教育機関) | 8 Dec 2026 |
| Fees for 37 Tokyo schools | Each school's page on Nisshinkyo | |
| Living costs | JASSO student life survey | FY2023 |
| Minimum wages, immigration fees | Government figures | Oct 2026 |
| Map coordinates | Geolonia open address data (CC BY 4.0) | |
| Map tiles | OpenStreetMap | |

MEXT schools were matched to MOJ rows by name within the same prefecture. 94 matched; the other 80 are newer schools certified directly by MEXT. Together that makes 1,450 schools.

## Project structure

```
docs/                     The website (served as static files)
  index.html              The whole app, with the school list embedded
  i18n.js                 Interface text for all 6 languages
  costs.js                Cost calculator data (built by tools/build_costs.py)
  data/
    schools.csv           One row per school (also as japanese-language-schools.xlsx)
    geo.json              Map coordinates (built by tools/geocode.py)
    tokyo-school-costs-nisshinkyo.xlsx   Source for costs.js
  vendor/leaflet/         Leaflet 1.9.4 and Leaflet.markercluster 1.5.3
src/worker.js             Cloudflare Worker: serves docs/ and handles /api/* requests
migrations/               D1 database schema (optional; the worker creates the table itself)
tools/                    Python scripts that rebuild the data files
wrangler.jsonc            Cloudflare Workers configuration
```

## Updating the data

- **Map coordinates:** `python3 tools/geocode.py` geocodes the MEXT addresses offline from Geolonia's data. Schools already placed are kept, so re-run it after adding addresses.
- **Costs:** edit `docs/data/tokyo-school-costs-nisshinkyo.xlsx`, then run `python3 tools/build_costs.py`. Living costs, minimum wages and fees are constants at the top of that script.
- **Translations:** edit `docs/i18n.js`. To review them side by side, run `python3 tools/build_review.py review.xlsx` (needs `pip install openpyxl`). It writes a spreadsheet with English next to each language and a column to mark OK or Fix.

The page picks the visitor's browser language. Add `?lang=ja` (or `ne`, `zh`, `vi`, `my`) to the address to force one. School names are not translated.

## Inquiries

`src/worker.js` handles `POST /api/inquiry`. It checks the consent box, a hidden anti-bot field and a limit of 5 inquiries per hour per sender. It then translates the message into Japanese and English with Workers AI, saves it in the D1 database `schoolfinder-inquiries`, and emails it through Resend with reply-to set to the student. A daily cron deletes inquiries older than 12 months, as the privacy notice says.

## Setup and deploy

The site runs on Cloudflare Workers. The worker is named `www`, so it's served at `www.<your-subdomain>.workers.dev`.

**Cloudflare build settings** (Workers & Pages > `www` > Settings > Build):

- Build command: leave empty
- Deploy command: `npx wrangler deploy`

Every push to `main` deploys. Pull requests get a preview build.

**Secrets** (Workers & Pages > `www` > Settings > Variables and Secrets, type **Secret**):

| Name | What it is |
| --- | --- |
| `RESEND_API_KEY` | From resend.com > API Keys |
| `INQUIRY_TO` | The inbox that receives inquiries. Until a domain is verified in Resend, this must be the email you signed up to Resend with. |
| `MAIL_FROM` (optional) | For example `School Finder <hello@yourdomain.com>`, once a domain is verified in Resend |

`keep_vars` is on in `wrangler.jsonc`, so these stay in place when a new version deploys.

**D1 database:** `schoolfinder-inquiries` is already linked in `wrangler.jsonc`, for production and previews. To read inquiries, open D1 > `schoolfinder-inquiries` > Console and run:

```sql
SELECT * FROM inquiries ORDER BY id DESC;
```

**Workers AI** is bound as `AI` and uses the free daily allowance.

## Run it locally

```
npx wrangler dev
```

This runs the site and the API at http://localhost:8787. Put local secrets in a `.dev.vars` file (it's git-ignored). Opening `docs/index.html` directly also works for browsing, but inquiries can't be sent that way.

## Notes

Map tiles come from the OpenStreetMap Foundation's free tile server. That's fine for a prototype, but if traffic grows, switch the tile URL in `ensureMap()` in `docs/index.html` to a hosted provider such as MapTiler or Stadia Maps (both have free tiers).
