# Japanese Language Finder

To find the best school you want from tons of options. A neutral search and comparison site for Japanese language schools in Japan.

**Status:** clickable prototype with the real government school lists: 1,450 schools (1,370 designated by the Immigration Services Agency as of 20 Oct 2026, 174 certified by MEXT as of 8 Dec 2026). Costs, intakes, dorms, class sizes, stations and contacts are not collected yet and show as "Not yet collected".

## What the prototype does

- Search and filters: region, prefecture, MOJ designated, MEXT certified (cost, start month, course length, dorm, class size and goal switch on once collected)
- Trust badges: MOJ designated, MEXT certified, and readiness for the March 2029 certification deadline
- Tile map of Japan's 47 prefectures shaded by number of schools (station and rent data still to collect)
- Side-by-side comparison of up to 3 schools
- Inquiry form for each school (demo only, nothing is sent)
- Mobile-first layout

## Data

- `data/schools.csv` and `data/japanese-language-schools.xlsx`: one row per school, with MOJ and MEXT status, prefecture, and (for certified schools) city, address, capacity and website. Empty cells are not yet collected. The workbook's About sheet lists sources and how the lists were matched.
- The same data is embedded in `index.html`.

## Run it

It's one static file. Open `index.html` in a browser, or turn on GitHub Pages (Settings > Pages > Deploy from branch > `main` / root) to share a link.
