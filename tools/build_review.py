"""Build a side-by-side spreadsheet of every interface string, for checking translations.

Usage: python3 tools/build_review.py [output.xlsx]
Reads docs/i18n.js. Needs openpyxl (pip install openpyxl).
"""
import json, re, sys, pathlib
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

root = pathlib.Path(__file__).resolve().parent.parent
src = (root / 'docs' / 'i18n.js').read_text(encoding='utf-8')
body = src[src.index('window.I18N'):]
I = json.loads(body[body.index('{'):body.rindex('}') + 1])
out = sys.argv[1] if len(sys.argv) > 1 else str(root / 'translation-review.xlsx')

LANGS = ['ja', 'ne', 'zh', 'vi', 'my']
CONF = {
    'ja': ('High', 'Official terms used (法務省告示校, 認定日本語教育機関). Check tone: polite but not stiff.'),
    'zh': ('High', 'Simplified Chinese (mainland). Taiwan and Hong Kong readers use Traditional characters, which is not included yet.'),
    'vi': ('Good', 'Natural Vietnamese. "Tỉnh" is used for prefecture; MOJ and MEXT are kept as acronyms, as Vietnamese agencies usually do.'),
    'ne': ('Medium', 'Grammar should be fine but some terms are transliterated (प्रिफेक्चर for prefecture). A Nepali student should read it once.'),
    'my': ('Lowest', 'Least certain. Burmese wording may sound unnatural, "စီရင်စု" for prefecture is a guess, and region names are left in English. '
                     'Also: the site uses standard Unicode Burmese; older phones set to the Zawgyi font show it garbled. Please have a Burmese speaker check.'),
}
# Strings worth a closer look, per language.
FLAGS = {
    ('my', 'prefecture'): 'Is စီရင်စု understood as a Japanese prefecture?',
    ('my', 'q_ph'): 'Uses စီရင်စု for prefecture.',
    ('my', 'f_moj'): 'Check the term for "designated".',
    ('my', 'consent'): 'Consent wording matters legally; check it reads as clear agreement.',
    ('my', 'pv_3'): 'Privacy wording; check carefully.',
    ('ne', 'prefecture'): 'Transliteration of "prefecture". Alternative: प्रान्त (province)?',
    ('ne', 'consent'): 'Consent wording matters legally; check it reads as clear agreement.',
    ('ne', 'f_moj'): '"तोकिएको" for designated; check it sounds official.',
    ('vi', 'prefecture'): '"Tỉnh" (province) is the usual word for a Japanese prefecture.',
    ('vi', 'send_inq'): '"Gửi câu hỏi" (send question). Alternative: "Gửi yêu cầu tư vấn".',
    ('zh', 'reg_Chugoku'): 'Written 中国地方 to avoid confusion with China.',
    ('zh', 'consent'): 'Consent wording matters legally; check it reads as clear agreement.',
    ('ja', 'consent'): 'Consent wording matters legally (APPI third-party sharing).',
    ('ja', 'reg_Chugoku'): '中国 here means the Chugoku region, shown as 中国地方 in the prefecture panel.',
}
WHERE = [
    (r'^(brand|proto|lang_label|h1|lede)$', 'Top of page'),
    (r'^(q_|sort|view|list$|map$|filters)', 'Search bar'),
    (r'^(close_filters|region|prefecture|trust|f_moj|f_mext|explain_link|more_filters|soon|c_|reset|show_|all|reg_)', 'Filters panel'),
    (r'^(summary|showing|remove|empty|clear_all|show_more|sources)', 'Results list'),
    (r'^(b_|courses|capacity|students|course_type|certified|website|open_site|total_cost|starts|dorm|class_size|nc|compare|in_compare|send_inq|inq_sent_tag|fld_)', 'School card'),
    (r'^(map_h|tap_filter|tile_aria|fewer|more_schools|region_of|stn_|rent_|show_all_prefs|where|tap_pref)', 'Map panel'),
    (r'^(cmp_|close$|r_|designated_t|not_listed|yes_d|not_yet|ready|needs_cert|inquire)', 'Compare table'),
    (r'^ex_', 'Badge explanation popup'),
    (r'^(inq_|f_|not_sure|msg_default|consent|privacy_link|err_|sending|ok_)', 'Inquiry form'),
    (r'^pv_', 'Privacy notice (inside inquiry form)'),
]
def where(k):
    for pat, w in WHERE:
        if re.search(pat, k):
            return w
    return ''

keys = [k for k in I['en'] if not k.startswith('_')]
wb = Workbook()
head_font = Font(bold=True, color='FFFFFF'); head_fill = PatternFill('solid', fgColor='1B2F6E')
wrap = Alignment(wrap_text=True, vertical='top')
flag_fill = PatternFill('solid', fgColor='FDECC8')

def header(ws, cols, widths):
    ws.append(cols)
    for i, w in enumerate(widths, 1):
        c = ws.cell(row=1, column=i); c.font = head_font; c.fill = head_fill; c.alignment = wrap
        ws.column_dimensions[c.column_letter].width = w
    ws.freeze_panes = 'C2'

# About
ws = wb.active; ws.title = 'Start here'
ws.column_dimensions['A'].width = 22; ws.column_dimensions['B'].width = 14; ws.column_dimensions['C'].width = 110
rows = [
    ['How to review', '', 'Each language has its own sheet: English on the left, the translation next to it. Mark each row OK or Fix, and type a better wording in "Correction". Send the file back and the site will be updated.'],
    ['', '', 'Text in {braces} is filled in by the site (a number, a school name). Keep the braces as they are. Orange rows are the ones most worth checking.'],
    ['', '', 'You can also see each language live: add ?lang=ja, ?lang=ne, ?lang=zh, ?lang=vi or ?lang=my to the site address, or use the language menu at the top right.'],
    [], ['Language', 'Confidence', 'Notes'],
]
for r in rows: ws.append(r)
ws.cell(row=5, column=1).font = Font(bold=True); ws.cell(row=5, column=2).font = Font(bold=True); ws.cell(row=5, column=3).font = Font(bold=True)
for l in ['my', 'ne', 'vi', 'zh', 'ja']:
    ws.append([f"{I[l]['_name']} ({l})", CONF[l][0], CONF[l][1]])
ws.append([]); ws.append(['Not translated', '', 'School names stay as listed by the government (English or Japanese). Prefecture names stay in English, or Japanese for 日本語 and 中文. Region names are in English for Vietnamese and Burmese.'])
ws.append(['Strings', '', f'{len(keys)} pieces of text per language.'])
for row in ws.iter_rows():
    for c in row: c.alignment = wrap

# All languages
ws = wb.create_sheet('All side by side')
header(ws, ['Key', 'Where on the site', 'English'] + [f"{I[l]['_name']}" for l in LANGS], [14, 18, 44] + [44] * len(LANGS))
for k in keys:
    ws.append([k, where(k), I['en'][k]] + [I[l][k] for l in LANGS])
    for i, l in enumerate(LANGS):
        if (l, k) in FLAGS: ws.cell(row=ws.max_row, column=4 + i).fill = flag_fill
for row in ws.iter_rows(min_row=2):
    for c in row: c.alignment = wrap

# One sheet per language
for l in LANGS:
    ws = wb.create_sheet(I[l]['_name'][:28])
    header(ws, ['Key', 'Where on the site', 'English', I[l]['_name'], 'OK or Fix', 'Correction', 'Why we flagged it'], [14, 18, 50, 50, 11, 40, 36])
    dv = DataValidation(type='list', formula1='"OK,Fix"', allow_blank=True); ws.add_data_validation(dv)
    for k in keys:
        ws.append([k, where(k), I['en'][k], I[l][k], '', '', FLAGS.get((l, k), '')])
        dv.add(ws.cell(row=ws.max_row, column=5))
        if (l, k) in FLAGS:
            for c in ws[ws.max_row]: c.fill = flag_fill
    for row in ws.iter_rows(min_row=2):
        for c in row: c.alignment = wrap

wb.save(out)
print('wrote', out)
