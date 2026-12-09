# Japanese Language School Finder

A neutral search and comparison site for Japanese language schools in Japan. It helps students find the right school from more than 1,400 options, using the official government lists.

**Live site:** https://www.schoolfinder.workers.dev

**Status:** prototype. The school list is real and complete. Fees are collected for 37 Tokyo schools so far. Intakes, dorms, class sizes and contacts are still being collected and show as "Not yet collected".

## Features

- **Search and filters:** search by name, city or prefecture. Filter by region, prefecture, "Can sponsor a student visa", MOJ designated and "Certified for 2029" (MEXT certified). Student visa and Certified for 2029 also have one-tap buttons next to Filters. Filters for cost, start month, course length, dorm, class size and goal switch on as that data is collected.
- **Trust badges:** whether the school can sponsor a student visa, MOJ designated (or removed from the MOJ list), MEXT certified, and whether the school is ready for the March 2029 certification deadline. See [Student visa sponsorship](#student-visa-sponsorship).
- **Map:** OpenStreetMap with a bubble per prefecture showing its school count. Zoom in to see a pin for each school with a known address. Schools that only have a prefecture so far are counted in the prefecture bubble and listed below the map.
- **School results (37 Tokyo schools):** JLPT N1/N2 passes, N1 passes per 100 students, where graduates went (university, vocational school, other) and the Google Maps rating, each with its year and a link to the source page. Schools whose Nisshinkyo page is years old are flagged as old data. Dorm prices show on the card when known.
- **Fees, dorm and rent on every card:** school fees for 2 years and 1.5 years (from the school's Nisshinkyo page, 37 Tokyo schools so far), the school dorm price, and rent nearby: the 1K and studio average on the real-estate site at home (athome.co.jp) for the school's city or ward, with a link. When a school's city isn't known it shows the median 1K of the areas we have in that prefecture, and the JASSO student average where we have none. The data is in `docs/data/athome-rent.tsv`.
- **Compare:** up to 3 schools side by side.
- **Goal finder:** above the list, the student picks a goal (Japanese university or grad school, vocational school, or JLPT N1). The list narrows to schools that report that figure and ranks them by it (share of graduates going on, or N1 passes per 100 students), with the rank on each card. Old data and schools with under 10 graduates are left out. Tokyo only for now.
- **My list:** a heart on each school saves it; My list shows saved schools and the last 30 schools the student looked into (opened the map, costs, contact, compare or a link). Both live only in the browser's localStorage (`jsf.fav`, `jsf.seen`), so there's no login and nothing is sent to the server. Saved schools can be shown alone in the list or sent to Compare.
- **Reviews and what students did next:** each card has a Reviews button. Former and current students rate teaching, exam prep, career support, daily life and value, and say what they did after graduating (university, grad school, vocational school, work in Japan, home). Every review waits for approval on `/admin.html` before it shows. Rules ban paid or fake reviews, reviews by school staff, and personal attacks or names. Anyone, including the school, can report a review, and the school's reply shows under it. No names or emails are collected. See [Reviews](#reviews).
- **Direct links on every card:** official site, contact page, Google Maps directions, Google reviews and the Nisshinkyo page, so a student can take each step from one place. Google's review text can't be copied onto the site under Google's terms, so it's a link.
- **Inquire button:** translates the student's message into Japanese and opens the student's own email app addressed to the school, or the school's contact page when no email is known. See [Inquiries](#inquiries).
- **6 languages:** English, 日本語, नेपाली, 中文（简体）, Tiếng Việt, မြန်မာ.
- **Mobile-first** layout.

## Data sources

| Data | Source | Date |
| --- | --- | --- |
| 1,370 schools on the MOJ notice: 822 currently designated (Table 1) and 548 removed (Table 3) | Immigration Services Agency (MOJ) notice 平成二年法務省告示第百四十五号, Tables 1 and 3 | 20 Oct 2026 |
| English school names (about 800) | MOJ reference list of Table 1 schools in English | 20 Oct 2026 |
| 174 certified schools, with address, capacity and website | MEXT portal, list of certified Japanese language institutions (認定日本語教育機関) | 8 Dec 2026 |
| Fees, dorm prices, JLPT results and graduate destinations for 37 Tokyo schools | Each school's page on Nisshinkyo (most report FY2024) | Read Oct to Dec 2026 |
| Google Maps ratings for the same schools (shown with 5+ reviews) | Google Maps | 8 Dec 2026 |
| Living costs | JASSO student life survey | FY2023 |
| Minimum wages, immigration fees | Government figures | Oct 2026 |
| Map coordinates | Geolonia open address data (CC BY 4.0) | |
| Map tiles | OpenStreetMap | |

MEXT schools were matched to MOJ rows by name within the same prefecture. 94 matched; the other 80 are newer schools certified directly by MEXT. Together that makes 1,450 schools.

## Student visa sponsorship

A school can sponsor a student (留学) visa, meaning it files the Certificate of Eligibility for the student, if it is on the current MOJ list or is a MEXT-certified school with a student course. The Immigration Services Agency says so on its page for prospective students (日本語教育機関への入学をお考えのみなさまへ): a student visa for language study needs a 告示 school or a 認定日本語教育機関.

| Rule | Schools | Sponsors? |
| --- | --- | --- |
| On MOJ Table 1 (current designated schools) | 822 | Yes. Those not MEXT certified by 31 March 2029 lose this. |
| Not on Table 1, MEXT certified with a student course | 116 (76 new schools, 40 that moved from Table 1 to Table 3 when certified) | Yes |
| On MOJ Table 3 and not MEXT certified | 508 | No |
| MEXT certified for a course for workers only | 4 | No |
| **Total that can sponsor** | **938 of 1,450** | |

Table 3 lists schools that are no longer designated. Two checks support this: the agency's reporting page addresses only Table 1 schools, and every MEXT-certified school in Table 3 was certified before the 20 Oct 2026 list, while every certified school still in Table 1 was certified after it. The `Student visa sponsor` and `Visa basis` columns in `schools.csv` hold the result. Short courses on a tourist visa or visa waiver (up to 90 days) need no sponsorship; whether a school offers them isn't collected yet.

## Project structure

```
docs/                     The website (served as static files)
  index.html              The whole app, with the school list embedded
  i18n.js                 Interface text for all 6 languages
  costs.js                Fees, dorm and rent data (built by tools/build_costs.py)
  outcomes.js             JLPT results, graduate destinations and ratings (built by tools/build_outcomes.py)
  contacts.js             School emails and contact pages for the Inquire button
  data/
    schools.csv           One row per school (also as japanese-language-schools.xlsx)
    geo.json              Map coordinates (built by tools/geocode.py)
    tokyo-school-costs-nisshinkyo.xlsx   Source for costs.js and outcomes.js
  vendor/leaflet/         Leaflet 1.9.4 and Leaflet.markercluster 1.5.3
src/worker.js             Cloudflare Worker: serves docs/ and handles /api/* requests
migrations/               D1 database schema (optional; the worker creates the table itself)
tools/                    Python scripts that rebuild the data files
wrangler.jsonc            Cloudflare Workers configuration
```

## Updating the data

- **Map coordinates:** `python3 tools/geocode.py` geocodes the MEXT addresses offline from Geolonia's data. Schools already placed are kept, so re-run it after adding addresses.
- **Costs:** edit `docs/data/tokyo-school-costs-nisshinkyo.xlsx`, then run `python3 tools/build_costs.py`.
- **Results and ratings:** edit the same spreadsheet, then run `python3 tools/build_outcomes.py`. Living costs, minimum wages and fees are constants at the top of that script.
- **Translations:** edit `docs/i18n.js`. To review them side by side, run `python3 tools/build_review.py review.xlsx` (needs `pip install openpyxl`). It writes a spreadsheet with English next to each language and a column to mark OK or Fix.

The page picks the visitor's browser language. Add `?lang=ja` (or `ne`, `zh`, `vi`, `my`) to the address to force one. School names are not translated.

## Inquiries

**Student to school (what the site uses now).** The Inquire form calls `POST /api/prepare`. That machine-translates the message into Japanese with Workers AI and counts the click in the D1 table `inquiry_clicks` (school, time, language and route only; no name, email or message). The page then builds a Japanese email and:

- opens the student's email app addressed to the school, if `docs/contacts.js` has the school's email;
- otherwise shows the message to copy, with a link to the school's contact page or website, or a web search.

To add a school's email or contact page, add a line to `docs/contacts.js`. To count leads, open D1 > `schoolfinder-inquiries` > Console and run:

```sql
SELECT school_id, COUNT(*) FROM inquiry_clicks GROUP BY school_id ORDER BY 2 DESC;
```

**Through School Finder (kept for later, switched off).** `POST /api/inquiry` answers 410 unless the variable `INQUIRY_ENABLED` is `true`. When on, it checks the consent box, a hidden anti-bot field and a limit of 5 inquiries per hour per sender. It translates the message into Japanese and English, saves it in the D1 table `inquiries`, and emails it through Resend with reply-to set to the student. A daily cron deletes inquiries older than 12 months, as the privacy notice says. It needs the Resend secrets below and a domain verified in Resend.

## Reviews

- `POST /api/reviews` saves a review as `pending`. It needs a same-origin request, 30+ characters, the three confirmation boxes, the Turnstile check when keys are set, and allows 3 reviews per day per sender.
- `GET /api/reviews?school=ID` and `GET /api/reviews/summary` return approved reviews only.
- `POST /api/reviews/report` lets a reader or the school report a review (optional contact for the school's reply).
- `/admin.html` is the moderation page: approve, decline, edit, delete, write the school's reply, and close reports. It calls `/api/admin/reviews` with the `ADMIN_TOKEN` secret, and is off until that secret is set.

Tables `reviews` and `review_reports` live in the same D1 database and are created on first use. The daily cron removes the IP hash from reviews and reports after 30 days.

## Setup and deploy

The site runs on Cloudflare Workers. The worker is named `www`, so it's served at `www.<your-subdomain>.workers.dev`.

**Cloudflare build settings** (Workers & Pages > `www` > Settings > Build):

- Build command: leave empty
- Deploy command: `npx wrangler deploy`

Every push to `main` deploys. Pull requests get a preview build.

**Security settings** (Workers & Pages > `www` > Settings > Variables and Secrets). See [SECURITY.md](SECURITY.md) for what each one protects and the dashboard steps.

| Name | Type | What it is |
| --- | --- | --- |
| `IP_SALT` | Secret | Long random text mixed into IP hashes. Set it once and leave it. |
| `TURNSTILE_SITE_KEY` | Text | Optional. Site key of a Cloudflare Turnstile widget. |
| `TURNSTILE_SECRET` | Secret | Optional. Secret key of the same widget. The bot check turns on once both are set. |
| `ADMIN_TOKEN` | Secret | Password for `/admin.html` (review moderation), at least 16 characters. Without it, moderation is off and no review can be published. |
| `MAX_TRANSLATIONS_PER_DAY` | Text | Optional. Site-wide cap on AI translations per day (default 1500). |

**Secrets for `/api/inquiry`** (only if you switch it back on with `INQUIRY_ENABLED` = `true`; type **Secret**):

| Name | What it is |
| --- | --- |
| `RESEND_API_KEY` | From resend.com > API Keys |
| `INQUIRY_TO` | The inbox that receives inquiries. Until a domain is verified in Resend, this must be the email you signed up to Resend with. |
| `MAIL_FROM` (optional) | For example `School Finder <hello@yourdomain.com>`, once a domain is verified in Resend |

`keep_vars` is on in `wrangler.jsonc`, so these stay in place when a new version deploys.

**D1 database:** `schoolfinder-inquiries` is already linked in `wrangler.jsonc`, for production and previews. It holds `inquiry_clicks` (Inquire button counts) and `inquiries` (messages sent through `/api/inquiry`).

**Workers AI** is bound as `AI` and translates inquiry messages, within the free daily allowance.

## Run it locally

```
npx wrangler dev
```

This runs the site and the API at http://localhost:8787. Put local secrets in a `.dev.vars` file (it's git-ignored). Opening `docs/index.html` directly also works for browsing, but inquiries can't be sent that way.

## Notes

Map tiles come from the OpenStreetMap Foundation's free tile server. That's fine for a prototype, but if traffic grows, switch the tile URL in `ensureMap()` in `docs/index.html` to a hosted provider such as MapTiler or Stadia Maps (both have free tiers).
