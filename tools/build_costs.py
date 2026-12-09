"""Build docs/costs.js, the data behind the cost calculator.

Usage: python3 tools/build_costs.py   (needs: pip install openpyxl)

School fees come from docs/data/tokyo-school-costs-nisshinkyo.xlsx (sheet "Schools"):
37 Tokyo schools, read from each school's Nisshinkyo page. Schools are matched to the
site's IDs by Japanese name. Living costs, wages and fees are constants below, each with
its source, so they can be updated in one place when new figures come out.
"""
import csv, json, os, re, statistics, unicodedata
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, 'docs', 'data', 'tokyo-school-costs-nisshinkyo.xlsx')
CSV = os.path.join(ROOT, 'docs', 'data', 'schools.csv')
OUT = os.path.join(ROOT, 'docs', 'costs.js')

# JASSO, FY2023 survey of privately financed international students (published Oct 2024),
# average monthly spending among students who spend on each item (Table 7-5) and
# average rent by region (Table 10-4).
LIVING = {'food': 34000, 'util': 9000, 'trans': 8000, 'ins': 4000, 'other': 14000}
RENT = {'Tokyo': 57000, 'Hokkaido': 34000, 'Tohoku': 26000, 'Kanto': 51000, 'Chubu': 30000,
        'Kansai': 40000, 'Chugoku': 26000, 'Shikoku': 27000, 'Kyushu': 29000, 'national': 41000}
# MHLW regional minimum wages for FY2026 (effective 1 Oct to 2 Dec 2026), yen per hour.
WAGE = {'北海道': 1131, '青森県': 1090, '岩手県': 1090, '宮城県': 1098, '秋田県': 1090, '山形県': 1092, '福島県': 1094,
        '茨城県': 1136, '栃木県': 1125, '群馬県': 1120, '埼玉県': 1196, '千葉県': 1195, '東京都': 1280, '神奈川県': 1279,
        '新潟県': 1108, '富山県': 1119, '石川県': 1113, '福井県': 1112, '山梨県': 1113, '長野県': 1117, '岐阜県': 1121,
        '静岡県': 1154, '愛知県': 1195, '三重県': 1143, '滋賀県': 1136, '京都府': 1180, '大阪府': 1231, '兵庫県': 1172,
        '奈良県': 1107, '和歌山県': 1101, '鳥取県': 1090, '島根県': 1092, '岡山県': 1104, '広島県': 1141, '山口県': 1101,
        '徳島県': 1103, '香川県': 1092, '愛媛県': 1093, '高知県': 1086, '福岡県': 1114, '佐賀県': 1095, '長崎県': 1087,
        '熊本県': 1092, '大分県': 1096, '宮崎県': 1085, '鹿児島県': 1090, '沖縄県': 1086}
FEES = {
    'app': 20000,          # typical application/screening fee (選考料), not in the Nisshinkyo data
    'visa_ext': 25000,     # ISA fee from 1 Oct 2026 for an extension of over 6 months and under 1 year (counter)
    'dorm_in': 30000,      # typical one-time dorm entry fee (estimate)
    'apt_months': 4,       # deposit, key money, agent fee and first rent: about 4 months of rent (estimate)
    'setup': 50000,        # furniture, bedding, kitchen basics (estimate)
    'max_hours': 28,       # legal limit per week during term (Immigration Services Agency)
}

# at home (athome.co.jp) rent averages by ward, from listings of the last 3 months, read 9 Dec 2026.
# Yen a month for a ワンルーム and a 1K. Page: https://www.athome.co.jp/chintai/souba/tokyo/<slug>/
WARD_RENT = {
    '新宿区': ('shinjuku-city', 99600, 117300), '豊島区': ('toshima-city', 88200, 97800),
    '港区': ('minato-city', 142000, 134600), '墨田区': ('sumida-city', 113100, 118200),
    '中野区': ('nakano-city', 77200, 91400), '文京区': ('bunkyo-city', 102900, 110500),
    '千代田区': ('chiyoda-city', 138800, 139600), '中央区': ('chuo-city', 136000, 133100),
    '台東区': ('taito-city', 123900, 128900), '江東区': ('koto-city', 112800, 121400),
    '目黒区': ('meguro-city', 99300, 109800), '世田谷区': ('setagaya-city', 80700, 91700),
    '杉並区': ('suginami-city', 73200, 83500),
}
RENT_READ = '2026年12月'

N = lambda s: re.sub(r'\s', '', unicodedata.normalize('NFKC', s or ''))


def yen_range(s):
    """'42,000～82,000円' -> [42000, 82000]; '30,000円～' -> [30000, 30000]; 'not listed' -> None.
    Anything in brackets (e.g. a pricier option) is left out."""
    nums = [int(x.replace(',', '')) for x in re.findall(r'\d[\d,]*', (s or '').split('(')[0])]
    nums = [n for n in nums if n >= 10000]
    return [min(nums), max(nums)] if nums else None


def main():
    ids = {}
    for r in csv.DictReader(open(CSV, encoding='utf-8-sig')):
        if r['Prefecture (Japanese)'] == '東京都': ids[N(r['School name (Japanese)'])] = r['ID']
    ws = openpyxl.load_workbook(XLSX, data_only=True)['Schools']
    rows = list(ws.iter_rows(values_only=True))
    h = {k: i for i, k in enumerate(rows[0])}
    g = lambda x, k: x[h[k]]
    schools, c2s, t2s, c15s, entries = {}, [], [], [], []
    for x in rows[1:]:
        if not x[0]: continue
        sid = ids.get(N(g(x, 'School (JA)')))
        if not sid:
            raise SystemExit('No match for ' + g(x, 'School (JA)'))
        stale = bool(g(x, 'Notes / data flags') and 'Stale' in g(x, 'Notes / data flags'))
        e, t2, c2, c15 = (g(x, '2-yr course: entry fee (¥)'), g(x, '2-yr course: tuition (¥)'),
                         g(x, '2-yr course: total 1st payment incl. other fees (¥)'), g(x, '1.5-yr course total (¥)'))
        ward = g(x, 'Ward')
        if ward not in WARD_RENT: raise SystemExit('No rent for ward ' + str(ward))
        schools[sid] = {'ward': ward, 'e': e, 't2': t2, 'c2': c2, 'c15': c15, 'dorm': yen_range(g(x, 'Dorm (monthly, per page)')),
                        'src': g(x, 'Source: Nisshinkyo page'), 'upd': g(x, 'Page last updated (per page)'), 'stale': stale}
        schools[sid] = {k: v for k, v in schools[sid].items() if v not in (None, False)}
        if not stale:
            if c2: c2s.append(c2); t2s.append(t2); entries.append(e)
            if c15: c15s.append(c15)
    med = {'c2': statistics.median(c2s), 't2': statistics.median(t2s), 'c15': statistics.median(c15s),
           'e': statistics.median(entries), 'n': len(c2s)}
    data = {'schools': dict(sorted(schools.items())), 'median': med, 'living': LIVING, 'rent': RENT,
            'wage': WAGE, 'fees': FEES,
            'wards': {k: {'one': v[1], 'k1': v[2], 'src': 'https://www.athome.co.jp/chintai/souba/tokyo/' + v[0] + '/'}
                      for k, v in WARD_RENT.items()}, 'rent_read': RENT_READ}
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('/* Cost calculator data. Built by tools/build_costs.py; edit that script, not this file. */\n')
        f.write('window.COSTS=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(len(schools), 'schools with fees; median', med)


if __name__ == '__main__':
    main()
