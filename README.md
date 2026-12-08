# Japanese Language Finder

To find the best school you want from tons of options. A neutral search and comparison site for Japanese language schools in Japan.

**Status:** clickable prototype with the real government school lists: 1,450 schools (1,370 designated by the Immigration Services Agency as of 20 Oct 2026, 174 certified by MEXT as of 8 Dec 2026). Costs, intakes, dorms, class sizes, stations and contacts are not collected yet and show as "Not yet collected".

## What the prototype does

- Search and filters: region, prefecture, MOJ designated, MEXT certified (cost, start month, course length, dorm, class size and goal switch on once collected)
- Trust badges: MOJ designated, MEXT certified, and readiness for the March 2029 certification deadline
- Interactive map (Leaflet + OpenStreetMap): every prefecture shows its full name and school count; zoom in to see a pin for each school with a known address (169 at street-block level, 5 at city level). Schools that only have a prefecture so far are counted in the prefecture bubble and listed below the map
- Total cost calculator: school fees (real figures for 37 Tokyo schools, typical price otherwise), rent by region, living costs, visa extension and part-time income, as a course total, a monthly breakdown and the amount to have ready at the start. Every figure says where it comes from
- Side-by-side comparison of up to 3 schools
- Inquire button for each school: translates the student's message into Japanese and opens the student's own email app addressed to the school (or the school's contact page when no email is known)
- Language menu: English, 日本語, नेपाली, 中文（简体）, Tiếng Việt, မြန်မာ
- Mobile-first layout

## Data

- `docs/data/schools.csv` and `docs/data/japanese-language-schools.xlsx`: one row per school, with MOJ and MEXT status, prefecture, and (for certified schools) city, address, capacity and website. Empty cells are not yet collected. The workbook's About sheet lists sources and how the lists were matched.
- The same data is embedded in `docs/index.html`.
- `docs/data/geo.json`: map coordinates. Built by `python3 tools/geocode.py` from the MEXT addresses, using Geolonia's open address data (CC BY 4.0); no geocoding API is called. Re-run after adding addresses: schools already placed are kept.
- `docs/costs.js`: cost calculator data. Built by `python3 tools/build_costs.py` from `docs/data/tokyo-school-costs-nisshinkyo.xlsx` (37 Tokyo schools' Nisshinkyo pages). Living costs (JASSO FY2023 survey), minimum wages (October 2026) and fees (immigration fees from 1 October 2026) are constants at the top of that script.
- `docs/vendor/leaflet/`: Leaflet 1.9.4 and Leaflet.markercluster 1.5.3, served from the site so the map doesn't depend on a CDN. They load only when the map is on screen (on phones, when you tap Map).

Map tiles come from the OpenStreetMap Foundation's free tile server, which is fine for a prototype but asks heavy users to move elsewhere. If traffic grows, switch the tile URL in `ensureMap()` in `docs/index.html` to a hosted provider (for example MapTiler or Stadia Maps, both with free tiers).

## Languages

All interface text lives in `docs/i18n.js`, one block per language. School names are not translated. The page picks the visitor's browser language, and `?lang=ja` (or `ne`, `zh`, `vi`, `my`) in the address forces one.

To review translations side by side, run `python3 tools/build_review.py review.xlsx` (needs `pip install openpyxl`). It writes a spreadsheet with English next to each language and a column to mark OK or Fix.

## Inquiries

**Student to school (current).** The Inquire form calls `POST /api/prepare`, which machine-translates the message into Japanese (Workers AI) and counts the click in D1 table `inquiry_clicks` (school, time, language, route; no name, email or message). The page then builds a Japanese email and:

- opens the student's email app addressed to the school, if `docs/contacts.js` has the school's email;
- otherwise shows the message to copy, with a link to the school's contact page or website, or a web search.

To add a school's email or contact page, add a line to `docs/contacts.js`. To count leads: D1 > Console, `SELECT school_id, COUNT(*) FROM inquiry_clicks GROUP BY school_id ORDER BY 2 DESC;`

**Through School Finder (not used by the page now).** `POST /api/inquiry` below is kept for when a domain is verified in Resend.

`src/worker.js` handles `POST /api/inquiry`. For each inquiry it:

1. checks the consent box, a hidden anti-bot field and a limit of 5 inquiries per hour per sender;
2. translates the message into Japanese and English with Workers AI (`@cf/meta/m2m100-1.2b`);
3. saves it in the D1 database `schoolfinder-inquiries`, table `inquiries` (created automatically);
4. emails it through Resend to the address in `INQUIRY_TO`, with reply-to set to the student.

Old inquiries are deleted after 12 months by a daily cron, as the privacy notice says.

One-time setup in the Cloudflare dashboard (Workers & Pages > `www` > Settings > Variables and Secrets), as **Secret**:

- `RESEND_API_KEY`: from resend.com > API Keys
- `INQUIRY_TO`: the inbox that receives inquiries. Until a domain is verified in Resend, this must be the email you signed up to Resend with.
- `MAIL_FROM` (optional): e.g. `School Finder <hello@yourdomain.com>` once a domain is verified in Resend

D1: the database `schoolfinder-inquiries` is already linked in `wrangler.jsonc`. To read inquiries: D1 > `schoolfinder-inquiries` > Console, `SELECT * FROM inquiries ORDER BY id DESC;`

## Run it

`npx wrangler dev` runs the site and the inquiry endpoint at http://localhost:8787. Opening `docs/index.html` directly also works, but inquiries can't be sent that way.

## Deploy

- **Cloudflare Workers:** `wrangler.jsonc` serves `docs/` as static assets. Build command: leave empty. Deploy command: `npx wrangler deploy`. The worker is named `www`, so the site is at `www.<your-subdomain>.workers.dev`.
- **GitHub Pages:** Settings > Pages > Deploy from branch > `main`, folder `/docs`.
