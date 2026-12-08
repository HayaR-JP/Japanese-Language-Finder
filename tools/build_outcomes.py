"""Build docs/outcomes.js: exam results, graduate destinations and Google ratings shown on school cards.

Usage: python3 tools/build_outcomes.py   (needs: pip install openpyxl)

Source: docs/data/tokyo-school-costs-nisshinkyo.xlsx (sheet "Schools"), the same file behind costs.js.
JLPT, enrolment and graduate destinations are each school's own figures on its Nisshinkyo page.
Google Maps ratings were read on the date in the "Google data retrieved" column.
Schools are matched to the site's IDs by Japanese name, as in build_costs.py.
"""
import csv, json, os, re, unicodedata
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, 'docs', 'data', 'tokyo-school-costs-nisshinkyo.xlsx')
CSV = os.path.join(ROOT, 'docs', 'data', 'schools.csv')
OUT = os.path.join(ROOT, 'docs', 'outcomes.js')
N = lambda s: re.sub(r'\s', '', unicodedata.normalize('NFKC', s or ''))
MIN_REVIEWS = 5     # fewer Google reviews than this: not shown
MIN_GRADS = 10      # fewer graduates than this: destination shares not shown


def year(s):
    """'2024年度' or '2024' -> 2024."""
    m = re.search(r'(20\d\d)', str(s or ''))
    return int(m.group(1)) if m else None


def main():
    ids = {}
    for r in csv.DictReader(open(CSV, encoding='utf-8-sig')):
        if r['Prefecture (Japanese)'] == '東京都': ids[N(r['School name (Japanese)'])] = r['ID']
    ws = openpyxl.load_workbook(XLSX, data_only=True)['Schools']
    rows = list(ws.iter_rows(values_only=True))
    h = {k: i for i, k in enumerate(rows[0])}
    out = {}
    for x in rows[1:]:
        if not x[0]: continue
        g = lambda k: x[h[k]]
        sid = ids.get(N(g('School (JA)')))
        if not sid:
            raise SystemExit('No match for ' + g('School (JA)'))
        notes = g('Notes / data flags') or ''
        o = {'src': g('Source: Nisshinkyo page'), 'upd': g('Page last updated (per page)'),
             'stale': 'Stale' in notes, 'st': g('Students enrolled'), 'sta': g('Students as of')}
        if g('N1 takers') is not None:
            o['jy'] = year(g('JLPT data year'))
            o['n1'] = [g('N1 takers'), g('N1 passed')]
            o['n2'] = [g('N2 takers'), g('N2 passed')]
        gr = g('Graduates')
        if gr and gr >= MIN_GRADS:
            o['dy'] = year(g('Destinations year'))
            o['gr'] = gr
            o['up'] = (g('→ Grad school') or 0) + (g('→ University') or 0)
            o['voc'] = g('→ Vocational (senmon)') or 0
        if g('Google Maps reviews') and g('Google Maps reviews') >= MIN_REVIEWS:
            o['gm'] = [g('Google Maps rating'), g('Google Maps reviews'), g('Google data retrieved')]
        out[sid] = {k: v for k, v in o.items() if v not in (None, False, '')}
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('/* School results, destinations and ratings. Built by tools/build_outcomes.py; edit that script, not this file. */\n')
        f.write('window.OUTCOMES=' + json.dumps(dict(sorted(out.items())), ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(len(out), 'schools;', sum('gm' in o for o in out.values()), 'with ratings;', sum(o.get('stale', False) for o in out.values()), 'stale')


if __name__ == '__main__':
    main()
