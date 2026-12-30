#!/usr/bin/env python3
"""Writes the download tables from the same packed data the page loads, in the same run that writes it, so a download cannot drift from the page.

    python3 farm/tools/exports.py OUT_FOLDER
    python3 farm/tools/exports.py --selftest
    python3 farm/tools/exports.py --check OUT_FOLDER

pack.py writes the page's data and then calls write() with that same packed object, so OUT_FOLDER/exports/ always holds the tables of the page beside it.  Nothing of it is kept in the repository.
OUT_FOLDER/exports/ gains four tables, a README and index.json.  `marks-by-tract.csv` and `estimates-by-tract.csv` hold the figures of the Tracts tab for the newest photo, a row a tract and one for all tracts together, with the marks on the map kept apart from the readers' estimates.  `canopy-heights.csv` holds a tract on each date with heights.  `clusters.csv` holds the clusters table.
index.json carries the build of the page's data and, for every file, its name, a plain title, a line about it, its rows and its sha256.  The page lists the files only while index.json names its own build, and saves a file only after its bytes match that sha256.
Every column is one kind of cell read from one field of the packed data: a whole count, a share, acres, feet, a date or name the page serves, a label of this tool, or a public note of the page.  The write stops when a cell is not its kind.  A note is made safe for spreadsheets.
No file holds a position, and the write stops when a written file reads like one.  No date here comes from the point clouds: every date is the page's own word for a photo or a set of heights.
"""
import csv, hashlib, io, json, pathlib, re, sys

FARM = pathlib.Path(__file__).resolve().parent.parent
G = '\u00a0 '
MANIFEST = 'index.json'
NEWEST = 'December 2026'  # the photo the dots, the ranges and the clusters belong to, as the page names it
# where the packed data keeps positions: the dots, their conversion, the tract outlines and a cluster's outline
POSITIONS = ('x', 'y', 'la', 'lo', 'r', 'aff')
NOT_A_NAME = {'x', 'y', 'lat', 'lon', 'la', 'lo', 'latitude', 'longitude', 'outline', 'ring', 'position', 'aff'}
# the plain title and the line the page shows for a file
TITLE = {
    'marks-by-tract.csv': ('Marks by Tract', f'The {NEWEST} dots, a row a tract.'),
    'estimates-by-tract.csv': ('Estimates by Tract', f"The readers' ranges for {NEWEST}, a row a tract."),
    'canopy-heights.csv': ('Canopy Heights', 'A tract on each date with heights.'),
    'clusters.csv': ('Dead Pine Clusters', f'The {NEWEST} clusters, a row a cluster.'),
    'README.txt': ('About These Tables', 'What each table holds and what was not checked.'),
}
MARKS, ESTIMATES, CANOPY, CLUSTERS = 'marks-by-tract.csv', 'estimates-by-tract.csv', 'canopy-heights.csv', 'clusters.csv'
# the kinds of cell.  A value is served by the page, or made by this tool from served counts and acres.
TRACT, DATE, PHOTO, WHEN, HOW, FLAG, LABEL, COUNT, SHARE, ACRES, FEET, NOTE = 'tract', 'date', 'photo', 'when', 'how', 'flag', 'label', 'count', 'share', 'acres', 'feet', 'note'
ESTIMATED, NOT_ESTIMATED, THIS_TRACT = 'estimated', 'not estimated', 'this tract'
COVERS = 'December 2026 live pine ranges are rough and cover which squares were checked and differences between photo readers; standing dead ranges allow only for which squares happened to be picked'
TESTED, PICTURE_ONLY, NO_HEIGHTS = 'tested summary', 'heights on the picture only', 'no heights on this date'
LABELS = {ESTIMATED, NOT_ESTIMATED, THIS_TRACT, COVERS, TESTED, PICTURE_ONLY, NO_HEIGHTS}
# a number with four or more decimals, or one with three that is not a share between 0 and 1.  The page's positions are degrees to five or meters with a decimal;  of the figures it serves outside them, only the shares have three decimals.
# A meter-frame position with one decimal cannot be told from an acreage by its shape, so the kinds of cell are what keep those out.
FINE = re.compile(r'(?<![\w.])-?\d+\.(\d{3,})(?![\w])')
PLACE = re.compile(r'\b(latitude|longitude|lat|lon|lng|easting|northing|utm|epsg)\b', re.I)
# what a public note or the README has no business holding:  two numbers side by side as a map writes a place, degrees, a web or mail address, a folder of a computer
UNFIT = [(re.compile(r'(?<![\w.])-?\d{1,3}\.\d{2,}\s*[,;/ ]\s*-?\d{1,3}\.\d{2,}(?!\w)'), 'two numbers that read like a place'), (re.compile(r'\d\s*°'), 'degrees'),
         (re.compile(r'https?://|\bwww\.', re.I), 'a web address'), (re.compile(r'[\w.+-]+@[\w-]+\.\w'), 'a mail address'),
         (re.compile(r'(?<![\w/])~?/(users|home|mnt|var|tmp|opt|volumes|private)\b|\b[a-z]:\\', re.I), 'a folder of a computer')]
# what a spreadsheet may read as the start of a formula
FORMULA = ('=', '+', '-', '@', '\t', '\r')
HEX = re.compile(r'^[0-9a-f]{64}$')


def build(p):
    """The build of the page's data: the sha256 of the packed object as the page loads it, without the build itself.  The same data gives the same build, and one changed figure gives another."""
    q = {k: v for k, v in p.items() if k != 'build'}
    return hashlib.sha256(json.dumps(q, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()


def same_build(list_, b):
    """Whether a manifest is whole and names the build b of the page that reads it."""
    if not isinstance(b, str) or not HEX.fullmatch(b) or not isinstance(list_, dict) or list_.get('build') != b: return False
    files = list_.get('files')
    if not isinstance(files, list) or not files: return False
    seen = set()
    for x in files:
        if not isinstance(x, dict) or set(x) != {'name', 'title', 'about', 'sha256', 'bytes', 'rows'}: return False
        if not isinstance(x['name'], str) or not re.fullmatch(r'[A-Za-z0-9-]+\.(csv|txt)', x['name']) or x['name'] in seen: return False
        if not isinstance(x['title'], str) or not isinstance(x['about'], str) or len(x['title']) > 80 or len(x['about']) > 160: return False
        if not isinstance(x['sha256'], str) or not HEX.fullmatch(x['sha256']): return False
        if not isinstance(x['bytes'], int) or isinstance(x['bytes'], bool) or x['bytes'] < 0: return False
        if not (x['rows'] is None or isinstance(x['rows'], int) and not isinstance(x['rows'], bool) and x['rows'] >= 0): return False
        seen.add(x['name'])
    return True


class Less:
    """A count that is one served count less another, as a cluster's possible count is its inside count less its likely one."""
    def __init__(self, a, b): self.a, self.b = a, b


class Sum:
    """A count that is the sum of served counts, as a tract's likely dead pines in clusters are those of its clusters."""
    def __init__(self, parts): self.parts = parts


class Fault(Exception):
    """A cell that is not its kind.  The text names the file, the column, the row and the rule, never the value."""


def number(v, low, high):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and low <= v <= high


def hold(v, kind, p):
    """Why a cell is not of its kind for the packed data p, or None."""
    if kind == COUNT:
        if isinstance(v, Less): return None if isinstance(v.a, int) and isinstance(v.b, int) and v.a - v.b >= 0 else 'is a difference that is not a whole count of 0 or more'
        if isinstance(v, Sum): return None if all(isinstance(x, int) for x in v.parts) and sum(v.parts) >= 0 else 'is a sum that is not a whole count of 0 or more'
        return None if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else 'is not a whole count of 0 or more'
    if kind in (SHARE, ACRES, FEET):
        top = 1 if kind == SHARE else 1e9
        return None if number(v, 0, top) else f'is not a number of {"0 to 1" if kind == SHARE else "0 or more"}'
    if kind == TRACT: return None if isinstance(v, str) and v in TRACTS else 'is not a name the page gives a tract'
    if kind == DATE: return None if v == p['updated'] else 'is not the date the page gives its data'
    if kind == PHOTO: return None if v == NEWEST else 'is not the photo the dots belong to'
    if kind == WHEN: return None if isinstance(v, str) and v in WHENS else 'is not a name the page gives a date of heights'
    if kind == HOW: return None if v in ('photos', 'laser') else 'is not photos or laser'
    if kind == FLAG: return None if v in ('yes', 'no') else 'is not yes or no'
    # the scope of the standing dead estimate is made of the names of the tracts that have one
    if kind == LABEL: return None if isinstance(v, str) and (v in LABELS or v in SCOPES) else 'is not a label of this tool'
    if kind == NOTE:
        return None if v is None or isinstance(v, str) and len(v) <= 2000 else 'is not a short note'
    return 'is of a kind this tool does not have'


def plain(v, kind):
    """A cell as it is written."""
    if v is None or v == '': return ''
    if kind == COUNT: return str(v.a - v.b) if isinstance(v, Less) else str(sum(v.parts)) if isinstance(v, Sum) else str(v)
    if kind == NOTE:
        s = re.sub(r'\s*[\r\n]+\s*', ' ', v).strip()
        return "'" + s if s.startswith(FORMULA) else s
    if kind == SHARE: return '' if v is None else f'{v:.3f}'
    return v if isinstance(v, str) else json.dumps(v)


def scopes(tracts):
    """The tracts a standing dead estimate covers, as one line: 'Tracts 2 to 4'."""
    have = [t['n'] for t in tracts if t.get('est_dead')]
    nums = [int(n.split()[-1]) for n in have]
    if len(nums) > 1 and nums == list(range(nums[0], nums[-1] + 1)): return f'Tracts {nums[0]} to {nums[-1]}'
    return ', '.join(have[:-1]) + ' and ' + have[-1] if len(have) > 1 else have[0] if have else ''


TRACTS, WHENS, SCOPES = [], [], set()


def tables(p):
    """The tables as (file name, column names, kinds, rows).  Every cell is read from one field of the packed data p, or is a sum or a difference of served counts."""
    global TRACTS, WHENS, SCOPES
    f, names, out = p['facts'], p['tn'], []
    tracts = f['tracts'] + [f['all']]
    TRACTS = [t['n'] for t in tracts]
    SCOPES = {'', THIS_TRACT, scopes(f['tracts'])}
    three = lambda v, kind, make=lambda x: x: ['' if v is None else make(x) for x in v] if v else ['', '', '']
    rows_ = []
    for i, t in enumerate(tracts):
        inside = [s['k'] for s in p['spots'] if i == len(f['tracts']) or s['t'] == str(i + 1)]
        rows_.append([t['n'], p['updated'], t['ac'], round(t['pine_ac'], 1), t['live'], t['live_stand'], t['likely'], Less(t['dead'], t['likely']), t['dead'], t['spots'], Sum(inside), NEWEST])
    out.append((MARKS, ['tract', 'map_updated', 'whole_tract_acres', 'pine_acres', 'live_pine_dots', 'live_pine_dots_on_pine_acres', 'likely_dead_pine_dots', 'possible_dead_pine_dots',
                        'standing_dead_pine_dots_likely_and_possible', 'dead_pine_clusters', 'likely_dead_pine_dots_in_clusters', 'photo'],
                [TRACT, DATE, ACRES, ACRES, COUNT, COUNT, COUNT, COUNT, COUNT, COUNT, COUNT, PHOTO], rows_))
    whole = lambda e, ac: round(e / ac, 1) if ac else None
    # the page's own sentence on a tract's standing dead figure that may be too low.  The row of all tracts holds that figure too
    low = p['txt']['dead_low']
    rows_ = [[t['n'], p['updated'], *three(t['est'], COUNT), round(t['live_stand'] / t['live'], 3) if t['live'] else '', *three(t.get('est_acre'), COUNT),
              *three(t.get('est'), ACRES, lambda e: whole(e, t['ac'])),
              ESTIMATED if t.get('est_dead') else NOT_ESTIMATED,
              scopes(f['tracts']) if i == len(f['tracts']) and t.get('est_dead') else THIS_TRACT if i < len(f['tracts']) and t.get('est_dead') else '',
              *three(t.get('est_dead'), COUNT), low.get(str(i + 1), '') if i < len(f['tracts']) else G.join(low.values()), COVERS, NEWEST] for i, t in enumerate(tracts)]
    out.append((ESTIMATES, ['tract', 'map_updated', 'live_pines_estimated', 'live_pines_low', 'live_pines_high', 'share_of_live_pine_dots_on_pine_acres',
                            'live_pines_per_pine_acre', 'live_pines_per_pine_acre_low', 'live_pines_per_pine_acre_high',
                            'live_pines_per_acre_of_whole_tract', 'live_pines_per_acre_of_whole_tract_low', 'live_pines_per_acre_of_whole_tract_high',
                            'standing_dead_pines_status', 'standing_dead_pines_scope', 'standing_dead_pines_estimated', 'standing_dead_pines_low', 'standing_dead_pines_high', 'standing_dead_pines_note', 'what_the_ranges_cover', 'photo'],
                [TRACT, DATE, COUNT, COUNT, COUNT, SHARE, COUNT, COUNT, COUNT, ACRES, ACRES, ACRES, LABEL, LABEL, COUNT, COUNT, COUNT, NOTE, LABEL, PHOTO], rows_))
    out.append((CLUSTERS, ['number', 'tract', 'likely_dead_pines', 'possible_dead_pines_inside', 'live_pine_dots_within_50_ft', 'acres', 'read_in_january_2022', 'not_green_then', 'may_hold_hardwoods'],
                [COUNT, TRACT, COUNT, COUNT, COUNT, ACRES, COUNT, COUNT, FLAG],
                [[s['n'], names[int(s['t']) - 1], s['k'], Less(s['d'], s['k']), s['l'], s['a'], s['j'], s['w'], 'yes' if s['q'] else 'no'] for s in p['spots']]))
    c = p.get('canopy')
    if c:
        e = c['e']
        WHENS = [d['w'] for d in c['d'].values()]
        head = ['heights_of', 'height_source', 'tract', 'heights_status', 'acres_in_tract', 'acres_with_tested_heights', 'share_of_tract_with_tested_heights', 'median_ft_of_measured_canopy_surface',
                'p95_ft_of_measured_canopy_surface', 'median_ft_of_measured_cells_over_15_ft', f'acres_under_{e[0]}_ft', *[f'acres_{a}_to_{b}_ft' for a, b in zip(e, e[1:])], f'acres_over_{e[-1]}_ft', 'note']
        kinds = [WHEN, HOW, TRACT, LABEL, ACRES, ACRES, SHARE, FEET, FEET, FEET, *([ACRES] * (len(e) + 1)), NOTE]
        rows_ = []
        for d in c['d'].values():
            for k in range(1, 7):
                v = d['t'].get(str(k))
                state = TESTED if v else PICTURE_ONLY if str(k) in d['u'] else NO_HEIGHTS
                # the acres with a tested height are the tract's acres times its share, to one decimal;  the eight figures after the share are the page's ranges
                rows_.append([d['w'], d['h'], names[k - 1], state, *([v[0], round(v[0] * v[1], 1), v[1], *v[2:5], *v[5]] if v else [''] * 14), v[6] if v else ''])
        out.append((CANOPY, head, kinds, rows_))
    return out


def fault(t, p):
    """Why the tables carry a cell that is not its kind for the packed data p, or a row that does not add up, or None."""
    for name, head, kinds, rows in t:
        if len(set(head)) != len(head): return f'{name}: a column name is used twice'
        if len(head) != len(kinds): return f'{name}: {len(head)} columns for {len(kinds)} kinds'
        for col in head:
            if col.strip('_').lower() in NOT_A_NAME: return f'{name}: column {col} is named like a position'
        for i, r in enumerate(rows):
            if len(r) != len(head): return f'{name}: row {i + 1} has {len(r)} cells for {len(head)} columns'
            for col, kind, v in zip(head, kinds, r):
                if v is None or v == '': continue
                why = hold(v, kind, p)
                if why: return f'{name}: {col} of row {i + 1} {why}'
        why = adds_up(name, head, rows)
        if why: return why
    return None


RANGE = re.compile(r'acres_(under_\d+|over_\d+|\d+_to_\d+)_ft')


def adds_up(name, head, rows):
    """Why a row of the heights table does not add up, or None.  A tested row gives the tract's acres times its share as the acres with a tested height, and its height ranges add up to them within half an acre, each figure being to one decimal.  A row without a tested summary has blank figures."""
    if name != CANOPY: return None
    at = {c: i for i, c in enumerate(head)}
    ranges = [at[c] for c in head if RANGE.fullmatch(c)]
    for i, r in enumerate(rows):
        acres, tested, share = (r[at[c]] for c in ('acres_in_tract', 'acres_with_tested_heights', 'share_of_tract_with_tested_heights'))
        if r[at['heights_status']] == TESTED:
            if '' in (acres, tested, share, *(r[x] for x in ranges)): return f'{name}: row {i + 1} is a tested summary with a blank figure'
            if round(acres * share, 1) != tested: return f"{name}: acres_with_tested_heights of row {i + 1} is not the tract's acres times its share"
            if abs(sum(r[x] for x in ranges) - tested) > 0.5: return f'{name}: the height ranges of row {i + 1} do not add up to the acres with tested heights'
        elif any(x != '' for x in r[4:-1]): return f'{name}: row {i + 1} has no tested summary but has a figure'
    return None


def position_fault(s):
    """Why a written file reads like it holds a position, or None.  The text names the line and the rule, never the number."""
    for n, line in enumerate(s.split('\n'), 1):
        m = next((m for m in FINE.finditer(line) if len(m.group(1)) >= 4 or abs(float(m.group(0))) >= 2), None)
        if m: return f'line {n}: a number with {len(m.group(1))} decimals that is not a share'
        m = PLACE.search(line)
        if m: return f'line {n}: the word {m.group(1)}'
        for rule, words in UNFIT:
            if rule.search(line): return f'line {n}: {words}'
    return None


def said(x):
    """A sentence group of the page as it reads without its tables:  a line that only leads into a table goes with it, and another table's place holder becomes the gap between sentences."""
    return re.sub(r'\{\{.*?\}\}', G, re.sub(r'[A-Z][^.!?]*:\s*\{\{.*?\}\}\s*', '', x)).strip()


def readme(p, t):
    """The README a visitor gets: a short note to a landowner on what each table is, what its numbers are, and what was not checked.  How the files are made, their digests and the finer rules are in the repository's README for the tools."""
    names = [name for name, _, _, _ in t]
    pine_acres = G.join(p['txt']['pine_acres'].values())
    return re.sub(r'(?<=[.!?])  (?=[A-Z0-9"“(])', G, '\n'.join([
        'Tree Farm Analysis: The Tables Behind the Map', '',
        f"The numbers of the farm map as of {p['updated']}.  Files: " + ', '.join(names) + '.', '',
        f'{MARKS}:  the marks on the map for the newest photo, {NEWEST}, a row a tract and one for all tracts together.  A dots column counts marks drawn on the photo, not trees on the ground.  {pine_acres}  Likely and possible dead pine dots are the dead pines marked, by how sure the reader was.',
        '', f'{ESTIMATES}:  what readers estimated from random squares of that photo, a row a tract and one for all tracts.  Ranges, not counts.  The live pine columns are one range: estimated, low and high, then the same range per pine acre and per acre of the whole tract.  The standing dead columns are blank, and standing_dead_pines_status says "not estimated", where too few marks were checked.  On the row for all tracts, standing_dead_pines_scope names the tracts the estimate covers.  standing_dead_pines_note says where a figure may be too low.',
        *(['', f'{CANOPY}:  a row for each tract on each date with heights, read from photos or measured by laser.  A tract with heights on its picture only has blank figures.  The first acres columns and the share say how much was measured, the median is the middle height and only 5% is above the p95, in feet, and the last acres columns give the acres in each height range.'] if CANOPY in names else []),
        '', f'{CLUSTERS}:  the Clusters table of the map, a row for each group of likely dead pines.  Counts overlap between clusters and must never be added up.',
        '', 'What Was Not Checked',
        '- What the page says about its numbers:  ' + G.join(said(x) for x in p['txt']['trust']),
        '- Heights are in ranges.  Positions are good to ~10 ft against other surveys.  Tract lines are not a survey.',
        '', 'No file holds a position.  A note a spreadsheet might read as a formula starts with an apostrophe.',
    ])) + '\n'


def texts(p, t):
    """Every file of the folder but the manifest as (name, text), made the way it is written."""
    made = []
    for name, head, kinds, rows in t:
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator='\n')
        w.writerow(head)
        for r in rows: w.writerow([plain(v, kind) for kind, v in zip(kinds, r)])
        made.append((name, buf.getvalue()))
    return made + [('README.txt', readme(p, t))]


def rows_of(t):
    return {name: len(rows) for name, _, _, rows in t}


def manifest(p, t):
    """index.json: the build, the date of the map, and every file with its name, a plain title, a line about it, its rows, its size and its sha256."""
    made = texts(p, t)
    files = [{'name': name, 'title': TITLE[name][0], 'about': TITLE[name][1], 'sha256': hashlib.sha256(body.encode('utf-8')).hexdigest(), 'bytes': len(body.encode('utf-8')),
              'rows': rows_of(t).get(name)} for name, body in made]
    return json.dumps({'build': p['build'], 'map_updated': p['updated'], 'files': files}, indent=1) + '\n'


def files(p=None):
    """The packed data with its build, the tables and every file of the folder, the manifest last."""
    if p is None:
        sys.path.insert(0, str(FARM))
        import pack
        p = pack.pack()
    p = {**p, 'build': p.get('build') or build(p)}
    t = tables(p)
    why = fault(t, p)
    if why: raise SystemExit('the download tables do not match the page:\n  ' + why)
    made = texts(p, t) + [(MANIFEST, manifest(p, t))]
    for name, body in made:
        why = position_fault(body)
        if why: raise SystemExit(f'the download tables would hold a position:\n  {name}: {why}')
    return p, t, made


def write(out, p=None):
    """Writes the tables, the README and the manifest into out/exports after the checks.  Returns (file name, rows) for each table."""
    p, t, made = files(p)
    out = pathlib.Path(out) / 'exports'
    out.mkdir(parents=True, exist_ok=True)
    for name, body in made: (out / name).write_bytes(body.encode('utf-8'))
    return [(name, len(rows)) for name, _, _, rows in t]


def check(out, p=None):
    """Why the files in out/exports are not the ones the packed data gives now:  a list, empty when they match, byte for byte."""
    try:
        p, t, made = files(p)
    except SystemExit as e:
        return [str(e).splitlines()[-1].strip()]
    out = pathlib.Path(out) / 'exports'
    bad = []
    for name, body in made:
        if not (out / name).is_file(): bad.append(f'{name}: missing'); continue
        got = (out / name).read_bytes()
        if got != body.encode('utf-8'): bad.append(f'{name}: not what the packed data gives now')
        why = position_fault(got.decode('utf-8', 'replace'))
        if why: bad.append(f'{name} reads like a position: {why}')
    bad += [f'{x.name}: a file the tool did not write' for x in sorted(out.iterdir()) if x.name not in {name for name, _ in made}] if out.is_dir() else []
    return bad


def stage_and_check():
    """pack.py, run the way a release runs it, writes the page's data with its build and the exports of that same build beside it."""
    import tempfile
    sys.path.insert(0, str(FARM))
    import pack
    out, n, bad = [], 0, []
    with tempfile.TemporaryDirectory() as tmp:
        p = pack.stage(tmp, [])
        folder = pathlib.Path(tmp) / 'exports'
        data = json.loads((pathlib.Path(tmp) / 'farm-data.js').read_text(encoding='utf-8').split('=', 1)[1].rstrip().rstrip(';'))
        mf = json.loads((folder / MANIFEST).read_bytes())
        out.append(('pack.py writes the build into the page\'s data, and the manifest beside it names that build', data['build'] == p['build'] == mf['build'] and build(data) == data['build']))
        out.append(('every file the manifest lists is there, with the size and the sha256 of its bytes',
                    sorted([x['name'] for x in mf['files']] + [MANIFEST]) == sorted(x.name for x in folder.iterdir())
                    and all((folder / x['name']).stat().st_size == x['bytes'] and hashlib.sha256((folder / x['name']).read_bytes()).hexdigest() == x['sha256'] for x in mf['files'])))
        out.append(('the check passes on the folder pack.py just wrote', check(tmp, p) == []))
        mine = {x['name']: x['sha256'] for x in mf['files']}
        one = json.loads(json.dumps(data))
        one['facts']['tracts'][1]['est'][0] += 100
        other = files(one)[2]
        omf = json.loads(dict(other)[MANIFEST])
        out.append(('one changed estimate, with the same date and the same row counts, gives another build, so the old manifest is refused for it',
                    build(one) != data['build'] and not same_build(mf, build(one)) and omf['map_updated'] == mf['map_updated'] and [x['rows'] for x in omf['files']] == [x['rows'] for x in mf['files']]))
        out.append(('and a table of that build differs from the one beside the page', any(x['sha256'] != mine[x['name']] for x in omf['files'])))
        out.append(('the same data gives the same build twice', build(json.loads(json.dumps(data))) == data['build']))
    return out


def selftest():
    """Checks the tables of the real data, what the checks refuse, a write into a fresh folder, and the run pack.py makes."""
    import tempfile
    p, t, _ = files()
    n, bad = 0, []
    def ok(name, cond):
        nonlocal n
        n += 1
        if not cond: bad.append(name)
    ok('the tables of the real data carry nothing outside its kind', fault(t, p) is None)
    mk, es, cl = t[0], t[1], t[2]
    col = lambda table, name: table[1].index(name)
    ok('marks-by-tract.csv has a row a tract and one for all tracts, each with the date of the map', len(mk[3]) == len(p['facts']['tracts']) + 1 and mk[3][-1][0] == p['facts']['all']['n'] and all(r[1] == p['updated'] for r in mk[3]))
    ok('the live dots of the tracts add up to the row of all tracts', sum(r[col(mk, 'live_pine_dots')] for r in mk[3][:-1]) == mk[3][-1][col(mk, 'live_pine_dots')])
    ok('the clusters of the tracts add up to those of all tracts and to the cluster table', sum(r[col(mk, 'dead_pine_clusters')] for r in mk[3][:-1]) == mk[3][-1][col(mk, 'dead_pine_clusters')] == len(cl[3]))
    ok('the likely dead pines of the clusters add up to the page\'s own figure of those in clusters, and so do the tracts\' rows together',
       sum(r[2] for r in cl[3]) == p['facts']['in_spots'] == sum(mk[3][-1][col(mk, 'likely_dead_pine_dots_in_clusters')].parts) == sum(int(plain(r[col(mk, 'likely_dead_pine_dots_in_clusters')], COUNT)) for r in mk[3][:-1]))
    ok('every marks column is filled from one field of the packed figures of that tract, in order, with the date of the map',
       all(r == [x['n'], p['updated'], x['ac'], round(x['pine_ac'], 1), x['live'], x['live_stand'], x['likely'], r[7], x['dead'], x['spots'], r[10], NEWEST] for r, x in zip(mk[3], p['facts']['tracts'] + [p['facts']['all']])))
    ok('the likely dead dots of the tracts add up to those of all tracts', sum(r[col(mk, 'likely_dead_pine_dots')] for r in mk[3][:-1]) == mk[3][-1][col(mk, 'likely_dead_pine_dots')] == p['facts']['all']['likely'])
    ok('the standing dead dots are the likely ones and the possible ones together, never fewer', all(r[col(mk, 'likely_dead_pine_dots')] + r[col(mk, 'possible_dead_pine_dots')].a - r[col(mk, 'possible_dead_pine_dots')].b == r[col(mk, 'standing_dead_pine_dots_likely_and_possible')] for r in mk[3]))
    ok('possible ones inside are the inside count less the likely one, never negative', all(r[3].a - r[3].b >= 0 for r in cl[3]))
    ok('no column of the marks names an estimate, and no column of the estimates names a mark', not any('estimated' in c or '_low' in c or '_high' in c for c in mk[1]) and not any(c.endswith('_dots') for c in es[1]))
    ok('every range runs from its low to its high around its estimate', all(x[3] <= x[2] <= x[4] and (x[14] == '' or x[15] <= x[14] <= x[16]) for x in es[3]))
    ok('every row of the estimates says what its ranges cover', all(r[col(es, 'what_the_ranges_cover')] == COVERS for r in es[3]))
    tracts = p['facts']['tracts'] + [p['facts']['all']]
    ok('a tract with no per-acre figure has blank cells there', all(r[6:9] == ['', '', ''] for r, x in zip(es[3], tracts) if x['est_acre'] is None) and any(x['est_acre'] is None for x in tracts))
    ok('the per pine acre figure is the estimate scaled by the share of the live dots on pine acres, over the pine acres, to the nearest five, as its README says',
       all(e == 5 * round(x['est'][j] * x['live_stand'] / x['live'] / x['pine_ac'] / 5) for x in tracts if x['est_acre'] for j, e in enumerate(x['est_acre'])))
    ok('the whole tract and its pine acres have a name each, and no table has a column called acres of a tract without saying which', mk[1][2:4] == ['whole_tract_acres', 'pine_acres'] and not any('stand_' in c or c.endswith('_stands') for _, h, _, _ in t for c in h))
    ok('the note on the standing dead figure is the page\'s own sentence, for Tract 3 and for the total that holds it, and no other row has one',
       [r[col(es, 'standing_dead_pines_note')] for r in es[3]] == ['', '', p['txt']['dead_low']['3'], '', '', '', p['txt']['dead_low']['3']] and 'const DEAD3=D.txt.dead_low[3]' in (FARM / 'farm.js').read_text(encoding='utf-8'))
    ok('the whole tract figure is the estimate over the whole tract, to one decimal', all(r[9] == round(x['est'][0] / x['ac'], 1) for r, x in zip(es[3], tracts)))
    ok('a tract without a standing dead estimate says so and has blank cells', all(r[12] == NOT_ESTIMATED and r[13:17] == ['', '', '', ''] for r, x in zip(es[3], tracts) if not x['est_dead']))
    ok('the row of all tracts names the tracts its standing dead estimate covers, and they are not every tract', es[3][-1][12] == ESTIMATED and es[3][-1][13] == scopes(p['facts']['tracts']) and 0 < len([x for x in p['facts']['tracts'] if x['est_dead']]) < len(p['facts']['tracts']))
    def changed(f):
        t2 = [(name, list(head), list(kinds), [list(r) for r in rows]) for name, head, kinds, rows in t]
        f(t2)
        return fault(t2, p) or ''
    can = [x for x in t if x[0] == CANOPY]
    ok('canopy-heights.csv has a row a tract on each date with heights', bool(can) and len(can[0][3]) == 6 * len(p['canopy']['d']))
    if can:
        i = col(can[0], 'acres_with_tested_heights')
        ok('a tested row gives the tract\'s acres, the acres with a tested height and the share, in that order', can[0][1][4:7] == ['acres_in_tract', 'acres_with_tested_heights', 'share_of_tract_with_tested_heights'])
        ok('the acres with a tested height are the tract\'s acres times its share, to one decimal', all(r[i] == round(r[i - 1] * r[i + 1], 1) for r in can[0][3] if r[3] == TESTED))
        ok('where a tract is not all tested, the acres with a tested height are fewer than the whole tract, not the whole tract', any(r[i] < r[i - 1] - 1 for r in can[0][3] if r[3] == TESTED))
        ok('the acres in the eight ranges add up to the acres with a tested height of each tested row', len([c for c in can[0][1] if RANGE.fullmatch(c)]) == 8 and all(abs(sum(r[i + 5:i + 13]) - r[i]) <= .5 for r in can[0][3] if r[3] == TESTED))
        ok('a row without a tested summary says so and has blank figures', all(all(x == '' for x in r[4:]) and r[3] != TESTED for r in can[0][3] if r[3] != TESTED))
        part = next(n for n, r in enumerate(can[0][3]) if r[3] == TESTED and r[i] < r[i - 1] - 1)
        ok('the whole tract acres in the column of the tested acres is refused, with the file, the column and the row',
           changed(lambda t2: t2[3][3][part].__setitem__(i, t2[3][3][part][i - 1])) == f'{CANOPY}: acres_with_tested_heights of row {part + 1} is not the tract\'s acres times its share')
        ok('a height range acre moved by three is refused, with the file and the row', changed(lambda t2: t2[3][3][part].__setitem__(i + 5, t2[3][3][part][i + 5] + 3)) == f'{CANOPY}: the height ranges of row {part + 1} do not add up to the acres with tested heights')
        ok('a tested row with a blank figure is refused, and a row without a tested summary that carries a figure',
           changed(lambda t2: t2[3][3][part].__setitem__(i, '')) == f'{CANOPY}: row {part + 1} is a tested summary with a blank figure'
           and changed(lambda t2: t2[3][3][part].__setitem__(3, PICTURE_ONLY)).startswith(f'{CANOPY}: row {part + 1} has no tested summary but has a figure'))
        ok('the tested rows are the summaries the page serves, and the picture-only ones are the tracts it leaves unfigured',
           sum(r[3] == TESTED for r in can[0][3]) == sum(len(d['t']) for d in p['canopy']['d'].values()) and all(r[3] == PICTURE_ONLY for d in p['canopy']['d'].values() for k in d['u'] for r in can[0][3] if r[0] == d['w'] and r[2] == p['tn'][int(k) - 1]))
        ok('the first and last range columns are named as the page words them', can[0][1][10] == f"acres_under_{p['canopy']['e'][0]}_ft" and can[0][1][17] == f"acres_over_{p['canopy']['e'][-1]}_ft")
        ok('the medians are named for the cells they come from, and the source is named for each date', 'median_ft_of_measured_canopy_surface' in can[0][1] and 'p95_ft_of_measured_canopy_surface' in can[0][1] and 'median_ft_of_measured_cells_over_15_ft' in can[0][1]
           and {r[1] for r in can[0][3]} <= {'photos', 'laser'} and all(r[1] == d['h'] for d in p['canopy']['d'].values() for r in can[0][3] if r[0] == d['w']))
    ok('the tables of the newest photo name it on every row, as the page names it', all(r[col(x, 'photo')] == NEWEST for x in (mk, es) for r in x[3]) and f"const YEARS={{dec:{{name:'{NEWEST}'" in (FARM / 'farm.js').read_text(encoding='utf-8') and p['order'][0] == 'dec')
    ok('another photo in that column is refused', changed(lambda t2: t2[0][3][0].__setitem__(-1, 'January 2022')) == 'marks-by-tract.csv: photo of row 1 is not the photo the dots belong to')
    ok('no column is named like a position', not any(c.strip('_').lower() in NOT_A_NAME for _, h, _, _ in t for c in h))
    ok('the rules that the README of the tools holds are the ones a visitor is not given', all(w in (FARM / 'tools' / 'README.md').read_text(encoding='utf-8') for w in ('share_of_live_pine_dots_on_pine_acres', 'index.json', 'acres_with_tested_heights')))
    ok('with no tested heights there is no canopy table and the checks still pass', fault(tables({**p, 'canopy': None}), p) is None and len(tables({**p, 'canopy': None})) == 3)
    free = [s['x'] for s in p['spots']][:1]
    ok('a cell holding a position of the page in a count column is refused, with its file, column, row and rule and without the value',
       changed(lambda t2: t2[2][3][0].__setitem__(2, free[0])) == 'clusters.csv: likely_dead_pines of row 1 is not a whole count of 0 or more')
    ok('a negative count is refused with its cell and not its value', changed(lambda t2: t2[0][3][0].__setitem__(4, -1)) == 'marks-by-tract.csv: live_pine_dots of row 1 is not a whole count of 0 or more')
    ok('a position with one decimal, as a meter frame gives, is refused in a count column without its value', 'is not a whole count of 0 or more' in changed(lambda t2: t2[0][3][0].__setitem__(4, 12345.6)) and '12345.6' not in changed(lambda t2: t2[0][3][0].__setitem__(4, 12345.6)))
    ok('a share outside 0 to 1 is refused with its cell and not its value', changed(lambda t2: t2[3][3][0].__setitem__(6, 12.3)) == 'canopy-heights.csv: share_of_tract_with_tested_heights of row 1 is not a number of 0 to 1')
    ok('a name the page does not give a tract is refused in a tract column', changed(lambda t2: t2[2][3][0].__setitem__(1, 'elsewhere')) == 'clusters.csv: tract of row 1 is not a name the page gives a tract')
    ok('a word that is not a label of the tool is refused in a status column', changed(lambda t2: t2[1][3][0].__setitem__(12, 'counted')) == 'estimates-by-tract.csv: standing_dead_pines_status of row 1 is not a label of this tool')
    ok('a column named like a position is refused', 'column lat is named like a position' in changed(lambda t2: t2[2][1].__setitem__(2, 'lat')))
    ok('a row with a missing cell is refused', 'row 1 has 8 cells for 9 columns' in changed(lambda t2: t2[2][3][0].pop()))
    ok('a difference that would be negative is refused', 'is a difference that is not a whole count' in changed(lambda t2: t2[2][3][0].__setitem__(3, Less(1, 2))))
    ok('a sum of a value the page does not serve is refused', 'is a sum that is not a whole count' in changed(lambda t2: t2[0][3][0].__setitem__(10, Sum([1234567890.5]))))
    ok('a date that is not the page\'s is refused', changed(lambda t2: t2[0][3][0].__setitem__(1, 'January 1, 2000')) == 'marks-by-tract.csv: map_updated of row 1 is not the date the page gives its data')
    with tempfile.TemporaryDirectory() as tmp:
        got = write(tmp, p)
        folder = pathlib.Path(tmp) / 'exports'
        ok('the write makes four tables, a README and the manifest, and nothing else', sorted(x.name for x in folder.iterdir()) == sorted(['README.txt', MANIFEST] + [g[0] for g in got]) and [g[1] for g in got] == [len(x[3]) for x in t])
        with open(folder / MARKS, encoding='utf-8', newline='') as f: back = list(csv.reader(f))
        with open(folder / ESTIMATES, encoding='utf-8', newline='') as f: back2 = list(csv.reader(f))
        ok('a table reads back as it was written', back == [mk[1]] + [[plain(v, kind) for kind, v in zip(mk[2], r)] for r in mk[3]])
        ok('a figure is plain digits, and a blank cell stays empty', not any(',' in c for r in back + back2 for c in r[2:]) and '' in back2[1] and '' not in back[1])
        ok('a share has three decimals and is not a whole number with a decimal point', re.fullmatch(r'0\.\d{3}', back2[2][5]) is not None)
        ok('a label column reads as its words', back2[1][12] in (ESTIMATED, NOT_ESTIMATED) and back2[-1][12] == ESTIMATED and back2[-1][13] == scopes(p['facts']['tracts']))
        rd = (folder / 'README.txt').read_bytes().decode('utf-8')
        ok('the README is a note to a landowner:  the date of the map, what each table is, what was not checked in the page\'s own words, the rule about positions and the rule about adding up clusters',
           p['updated'] in rd and all(n in rd for n in [x[0] for x in t]) and 'What Was Not Checked' in rd and 'No file holds a position' in rd and 'must never be added up' in rd and p['txt']['trust'][0] in rd and '{{' not in rd and scopes(p['facts']['tracts']) in rd)
        ok('the README says what pine acres are and which figure may be too low, as the page does', G.join(p['txt']['pine_acres'].values()) in rd and 'standing_dead_pines_note' in rd)
        ok('the README leaves the script, the digests, the manifest and the numerator to the README of the repository, and stays short',
           not any(w in rd for w in ('exports.py', p['build'], 'sha256', 'index.json', 'numerator')) and len(rd) <= 3400)
        ok('the README has a real no-break space and a space between its sentences, and no marker', G in rd and '@@G@@' not in rd and not re.search(r'[a-z.,]  [A-Z]', rd))
        ok('the README does not say the files cannot drift', 'cannot drift' not in rd)
        mf = json.loads((folder / MANIFEST).read_bytes())
        ok('the manifest is whole and names the build of the page\'s data, the date of the map, and every table and the README with a name, a title, a line, its rows, its size and its sha256',
           same_build(mf, p['build']) and mf['map_updated'] == p['updated'] and [x['name'] for x in mf['files']] == [x[0] for x in t] + ['README.txt'] and [x['rows'] for x in mf['files'][:-1]] == [len(x[3]) for x in t] and mf['files'][-1]['rows'] is None)
        ok('the sha256 and the size in the manifest are those of the written bytes', all(hashlib.sha256((folder / x['name']).read_bytes()).hexdigest() == x['sha256'] and (folder / x['name']).stat().st_size == x['bytes'] for x in mf['files']))
        ok('the manifest lists no flight or point cloud file', {x['name'] for x in mf['files']} == {MARKS, ESTIMATES, CANOPY, CLUSTERS, 'README.txt'})
        ok('the write makes exactly the files the manifest lists and the manifest', sorted(x.name for x in folder.iterdir()) == sorted([x['name'] for x in mf['files']] + [MANIFEST]))
        ok('no written file reads like a position', not any(position_fault(body) for _, body in texts(p, t)))
        ok('a number with four or more decimals reads like a position, so does one with three that is not a share, and so does a word that names one, and the text does not repeat the number',
           position_fault('x,y\n12.3456,40.71289\n') == 'line 2: a number with 4 decimals that is not a share' and '12.3456' not in position_fault('x,y\n12.3456,40.71289\n') and position_fault('Latitude\n') == 'line 1: the word Latitude')
        ok('a pair of short numbers, degrees, a web or mail address and a folder are refused by their rule and not repeated', all(position_fault('a\n' + x) == 'line 2: ' + why for x, why in [('near 12.34, -56.78', 'two numbers that read like a place'), ('12.34,56.78', 'two numbers that read like a place'), ('12° 34', 'degrees'), ('see https://example.com/x', 'a web address'), ('see www.example.com', 'a web address'), ('ask someone@example.com', 'a mail address'), ('in /home/someone/x', 'a folder of a computer'), ('in ~/tmp', 'a folder of a computer'), ('in C:\\maps', 'a folder of a computer')]))
        ok('a date, a share to three decimals and a height to one decimal do not read like a position', not any(position_fault(x) for x in ['December 24, 2026', '26.6,26.2,0.986,0.0,63.7', '1.03,51,0', 'live/dead', 'photos and/or laser', '0.99', '0.986', '1.0', '57.6', '82% (74-89)', 'over 75 ft', '123.8']))
        ok('a fresh write passes the check, byte for byte', check(tmp, p) == [])
        (folder / CLUSTERS).write_bytes((folder / CLUSTERS).read_bytes().replace(b'Tract 3', b'Tract 2', 1))
        ok('the check names a file that differs from the packed data', any(x.startswith('clusters.csv: not what') for x in check(tmp, p)))
        (folder / 'README.txt').unlink()
        ok('the check names a missing file', 'README.txt: missing' in check(tmp, p))
        (folder / 'notes.txt').write_bytes(b'x')
        ok('the check names a file the tool did not write', 'notes.txt: a file the tool did not write' in check(tmp, p))
        (folder / MARKS).write_bytes((folder / MARKS).read_bytes() + b'12.345,678.901\n')
        ok('the check names a file that reads like a position', any('reads like a position' in x for x in check(tmp, p)))
    for name, cond in stage_and_check(): ok(name, cond)
    note = {**p, 'canopy': {**p['canopy'], 'd': {**p['canopy']['d']}}}
    first = next(iter(note['canopy']['d']))
    row = next(iter(note['canopy']['d'][first]['t'].values()))
    note['canopy']['d'] = {**note['canopy']['d'], first: {**note['canopy']['d'][first], 't': {**note['canopy']['d'][first]['t'], next(iter(note['canopy']['d'][first]['t'])): row[:6] + ['=SUM(A1:A2)\r\nand a new line']}}}
    try:
        pn, tn, maden = files(note)
        cell_ = [r for r in dict(maden)[CANOPY].split('\n') if "'=SUM(A1:A2) and a new line" in r]
        with tempfile.TemporaryDirectory() as tmp:
            write(tmp, pn)
            ok('a note that a spreadsheet could read as a formula is written with a leading apostrophe, on one line', bool(cell_) and '\r' not in dict(maden)[CANOPY] and all('\n' not in c for r in csv.reader(io.StringIO(dict(maden)[CANOPY])) for c in r))
            ok('a note with a return and a new line reads back whole, so a fresh write passes the check', check(tmp, pn) == [])
    except SystemExit as e:
        ok('a note with a return and a formula lead is written safe', False)
    stale = json.loads(json.dumps(p))
    stale['facts']['tracts'][1]['est'][0] += 100
    stale['build'] = ''
    try:
        ps, ts, mades = files(stale)
        ms = json.loads(dict(mades)[MANIFEST])
        ok('one changed estimate, with the same date and the same row counts, changes the build and a file\'s sha256, so a stale same-day export is refused',
           ps['build'] != p['build'] and ms['map_updated'] == json.loads(dict(files(p)[2])[MANIFEST])['map_updated'] and [x['rows'] for x in ms['files']] == [x['rows'] for x in json.loads(dict(files(p)[2])[MANIFEST])['files']]
           and any(a['sha256'] != b['sha256'] for a, b in zip(ms['files'], json.loads(dict(files(p)[2])[MANIFEST])['files'])) and not same_build(ms, p['build']))
    except SystemExit:
        ok('a changed estimate still writes', False)
    ok('a manifest from another build, one without a build, one without files, and one with a file whose sha256 is short are all refused',
       not same_build(json.loads(dict(files(p)[2])[MANIFEST]), '0' * 64) and not same_build({'map_updated': p['updated']}, p['build']) and not same_build({'build': p['build'], 'files': []}, p['build'])
       and not same_build({'build': p['build'], 'files': [{**x, 'sha256': 'abc'} for x in json.loads(dict(files(p)[2])[MANIFEST])['files']]}, p['build']))
    print(f'exports.py selftest: {n} checks, {len(bad)} failed')
    for b in bad: print(f'  failed: {b}')
    return 1 if bad else 0


if __name__ == '__main__':
    if sys.argv[1:] == ['--selftest']: sys.exit(selftest())
    if len(sys.argv) == 3 and sys.argv[1] == '--check':
        bad = check(sys.argv[2])
        for b in bad: print(f'  {b}')
        print(f'exports.py check: {len(bad)} faults' if bad else 'exports.py check: the files match the packed data')
        sys.exit(1 if bad else 0)
    if len(sys.argv) != 2: raise SystemExit('give one output folder, --selftest, or --check and an output folder')
    for name, rows in write(sys.argv[1]): print(f'{name}: {rows} rows')
