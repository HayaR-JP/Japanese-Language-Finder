"""Geocode schools for the map and write docs/data/geo.json.

Usage: python3 tools/geocode.py

- Schools with a street address (MEXT portal) are placed at the centre of their
  town block (町丁目), or at the centre of their city/ward if the block can't be matched.
- Every prefecture gets a centre point (its capital), used for schools that only
  have a prefecture so far.

Coordinates come from Geolonia's open Japanese address data (CC BY 4.0,
https://github.com/geolonia/japanese-addresses), which is built from the
national land information (国土数値情報) and address-base registry data.
Downloaded city files are cached in tools/.geocache/ so re-runs don't fetch again,
and results already in geo.json are kept (delete the file to rebuild from scratch).
No third-party geocoding API is called, so there are no rate limits to respect.
"""
import csv, json, os, statistics, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV = os.path.join(ROOT, 'docs', 'data', 'schools.csv')
OUT = os.path.join(ROOT, 'docs', 'data', 'geo.json')
CACHE = os.path.join(ROOT, 'tools', '.geocache')
BASE = 'https://raw.githubusercontent.com/geolonia/japanese-addresses/master/api/ja'

CAPITAL = {'北海道': '札幌市', '青森県': '青森市', '岩手県': '盛岡市', '宮城県': '仙台市', '秋田県': '秋田市', '山形県': '山形市',
    '福島県': '福島市', '茨城県': '水戸市', '栃木県': '宇都宮市', '群馬県': '前橋市', '埼玉県': 'さいたま市', '千葉県': '千葉市',
    '東京都': '新宿区', '神奈川県': '横浜市', '新潟県': '新潟市', '富山県': '富山市', '石川県': '金沢市', '福井県': '福井市',
    '山梨県': '甲府市', '長野県': '長野市', '岐阜県': '岐阜市', '静岡県': '静岡市', '愛知県': '名古屋市', '三重県': '津市',
    '滋賀県': '大津市', '京都府': '京都市', '大阪府': '大阪市', '兵庫県': '神戸市', '奈良県': '奈良市', '和歌山県': '和歌山市',
    '鳥取県': '鳥取市', '島根県': '松江市', '岡山県': '岡山市', '広島県': '広島市', '山口県': '山口市', '徳島県': '徳島市',
    '香川県': '高松市', '愛媛県': '松山市', '高知県': '高知市', '福岡県': '福岡市', '佐賀県': '佐賀市', '長崎県': '長崎市',
    '熊本県': '熊本市', '大分県': '大分市', '宮崎県': '宮崎市', '鹿児島県': '鹿児島市', '沖縄県': '那覇市'}

KAN = '〇一二三四五六七八九'


def kanji_num(n):
    n = int(n)
    if n < 10: return KAN[n]
    t, o = divmod(n, 10)
    return ('' if t == 1 else KAN[t]) + '十' + (KAN[o] if o else '')


def norm(s):
    s = s.translate(str.maketrans('０１２３４５６７８９－ー―‐', '0123456789----')).replace(' ', '').replace('　', '')
    out, i = '', 0
    while i < len(s):  # 2丁目 -> 二丁目 (Geolonia spells town blocks in kanji)
        j = i
        while j < len(s) and s[j].isdigit(): j += 1
        if j > i and s[j:j + 2] == '丁目':
            out += kanji_num(s[i:j]); i = j
        elif j > i:
            out += s[i:j]; i = j
        else:
            out += s[i]; i += 1
    return out


def match_town(ts, tail):
    """Find the town block an address tail starts with. Handles 西新宿7-18-16 (7 = 七丁目),
    大字 prefixes, and Kyoto-style addresses where the block name follows the street (烏丸通二条上ル蒔絵屋町)."""
    best, blen = None, 0
    for t in ts:
        if not t.get('lat'): continue
        name = norm(t['town']).replace('大字', '')
        cands = [name]
        if name.endswith('丁目'):
            k = name[:-2]
            i = len(k)
            while i and k[i - 1] in KAN + '十': i -= 1
            cands = [name]
            m = tail[len(k[:i]):]
            j = 0
            while j < len(m) and m[j].isdigit(): j += 1
            if tail.startswith(k[:i]) and j and m[j:j + 1] in ('-', '丁', '番', '') and kanji_num(m[:j]) == k[i:]:
                if len(name) > blen: best, blen = t, len(name)
                continue
        if tail.startswith(name) and len(name) > blen:
            best, blen = t, len(name)
        elif len(name) >= 3 and ('通' in tail[:12]) and name in tail and len(name) > blen:
            best, blen = t, len(name)
    return best


def get(url_path, cache_name):
    p = os.path.join(CACHE, cache_name)
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    url = BASE + url_path
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'school-finder-geocode/1.0'})
            data = json.load(urllib.request.urlopen(req, timeout=30))
            break
        except Exception as e:
            if attempt == 3: raise
            time.sleep(2 ** attempt)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(data, open(p, 'w', encoding='utf-8'), ensure_ascii=False)
    time.sleep(0.2)
    return data


def towns(pref, city):
    return get('/' + urllib.parse.quote(pref) + '/' + urllib.parse.quote(city) + '.json', pref + '_' + city + '.json')


def centre(ts):
    ts = [t for t in ts if t.get('lat')]
    return [round(statistics.median(t['lat'] for t in ts), 5), round(statistics.median(t['lng'] for t in ts), 5)]


def main():
    cities = get('.json', '_ja.json')
    geo = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
    schools, prefs = geo.get('schools', {}), geo.get('prefs', {})
    for pref, cap in CAPITAL.items():
        if pref in prefs: continue
        ts = [t for c in cities[pref] if c.startswith(cap) for t in towns(pref, c)]
        prefs[pref] = centre(ts)
    stats = {'town': 0, 'city': 0, 'none': 0}
    for r in csv.DictReader(open(CSV, encoding='utf-8-sig')):
        sid, pref, addr = r['ID'], r['Prefecture (Japanese)'], norm(r['Address (MEXT portal)'])
        if not addr or sid in schools:
            if sid in schools: stats[schools[sid][2]] += 1
            continue
        rest = addr[len(pref):] if addr.startswith(pref) else addr
        city = max((c for c in cities.get(pref, []) if rest.startswith(c)), key=len, default=None)
        if city:
            ts, tail = towns(pref, city), rest[len(city):]
        else:  # ward missing from the address, or wards renamed since the data was built (e.g. Hamamatsu 2024)
            base = rest[:rest.find('市') + 1] if '市' in rest else ''
            group = [c for c in cities.get(pref, []) if base and c.startswith(base)]
            if not group:
                stats['none'] += 1; print('no city:', sid, addr, file=sys.stderr); continue
            ts = [t for c in group for t in towns(pref, c)]
            tail = rest[len(base):]
            tail = tail[tail.find('区') + 1:] if '区' in tail[:4] else tail
        hit = match_town(ts, tail)
        if hit:
            schools[sid] = [round(hit['lat'], 5), round(hit['lng'], 5), 'town']
        else:
            schools[sid] = centre(ts) + ['city']
        stats[schools[sid][2]] += 1
    out = {'_about': 'School coordinates for the map. town = centre of the town block (町丁目) of the MEXT-listed address; '
                     'city = centre of the city or ward. prefs = prefecture capital, used for schools with no address yet. '
                     'Built by tools/geocode.py from Geolonia japanese-addresses (CC BY 4.0).',
           'schools': dict(sorted(schools.items())), 'prefs': prefs}
    json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('placed:', stats)


if __name__ == '__main__':
    main()
