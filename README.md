# Japanese Language Finder

To find the best school you want from tons of options. A neutral search and comparison site for Japanese language schools in Japan.

**Status:** clickable prototype with the real government school lists: 1,450 schools (1,370 designated by the Immigration Services Agency as of 20 Oct 2026, 174 certified by MEXT as of 8 Dec 2026). Costs, intakes, dorms, class sizes, stations and contacts are not collected yet and show as "Not yet collected".

## What the prototype does

- Search and filters: region, prefecture, MOJ designated, MEXT certified (cost, start month, course length, dorm, class size and goal switch on once collected)
- Trust badges: MOJ designated, MEXT certified, and readiness for the March 2029 certification deadline
- Tile map of Japan's 47 prefectures shaded by number of schools (station and rent data still to collect)
- Side-by-side comparison of up to 3 schools
- Inquiry form for each school: saved in a database and emailed to the site owner, with the message machine-translated into Japanese and English
- Language menu: English, 日本語, नेपाली, 中文（简体）, Tiếng Việt, မြန်မာ
- Mobile-first layout

## Data

- `docs/data/schools.csv` and `docs/data/japanese-language-schools.xlsx`: one row per school, with MOJ and MEXT status, prefecture, and (for certified schools) city, address, capacity and website. Empty cells are not yet collected. The workbook's About sheet lists sources and how the lists were matched.
- The same data is embedded in `docs/index.html`.

## Languages

All interface text lives in `docs/i18n.js`, one block per language. School names are not translated. The page picks the visitor's browser language, and `?lang=ja` (or `ne`, `zh`, `vi`, `my`) in the address forces one.

To review translations side by side, run `python3 tools/build_review.py review.xlsx` (needs `pip install openpyxl`). It writes a spreadsheet with English next to each language and a column to mark OK or Fix.

## Inquiries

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

D1: create a database named `schoolfinder-inquiries` (Storage & Databases > D1), then add its ID to `wrangler.jsonc` (see the comment there). To read inquiries: D1 > `schoolfinder-inquiries` > Console, `SELECT * FROM inquiries ORDER BY id DESC;`

## Run it

`npx wrangler dev` runs the site and the inquiry endpoint at http://localhost:8787. Opening `docs/index.html` directly also works, but inquiries can't be sent that way.

## Deploy

- **Cloudflare Workers:** `wrangler.jsonc` serves `docs/` as static assets. Build command: leave empty. Deploy command: `npx wrangler deploy`. The worker is named `www`, so the site is at `www.<your-subdomain>.workers.dev`.
- **GitHub Pages:** Settings > Pages > Deploy from branch > `main`, folder `/docs`.
