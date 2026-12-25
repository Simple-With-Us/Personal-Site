"""Pack data/ into farm-data.js, the one file the page loads, and copy the older areas to areas/ and the older tree dots to dots/, and the survival dots beside it (survival.json and survival-2019.json), and the pine rings to carried/.

    python3 pack.py OUT_FOLDER [PHOTOS.json]

The photos are kept outside this repository.  Without PHOTOS.json the map still works, with no December 2026, February 2026 or January 2022 photo behind it.   The canopy height pictures (heights/) stay on the server beside the photos too, so nothing copies them.
"""
import base64, csv, json, math, pathlib, re, shutil, struct, sys

HERE = pathlib.Path(__file__).resolve().parent / 'data'
KIND = ['dead red', 'live', 'bare', 'hardwood', 'red maybe not pine', 'dead bare', 'lost since 2022', 'live outside', 'dead outside', 'dead']
JAN = ['', 'not green', 'green', 'unclear']
FEB = ['', 'green', 'bare', 'brown', 'unclear', 'no photo']
READ = {'group': ['lp'], 'likely': ['le'], 'likely, green in feb': ['le', 'lf'], 'not settled': ['pe'], 'moved to hardwood': ['mv'], '': []}
FILES = [f'tract-{i}' for i in range(1, 7)] + ['outside', 'lost-since-2022']


def b8(v): return base64.b64encode(bytes(v)).decode()
def b16(v): return base64.b64encode(struct.pack(f'<{len(v)}H', *v)).decode()
def tenth(v): return round(float(v) * 10)
def load(name): return json.loads((HERE / name).read_text(encoding='utf-8'))
def rows(name):
    with open(HERE / name, encoding='utf-8', newline='') as f: return list(csv.DictReader(f))


def rings():
    files = {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in sorted((HERE / 'carried').glob('*.json'))}
    for d, f in files.items():
        for tr, v in f['pine'].items():
            if not isinstance(v, list) or len(v) % 2 or any(not isinstance(x, (int, float)) or isinstance(x, bool) or not math.isfinite(x) for x in v):
                raise SystemExit(f'carried/{d}.json tract {tr}: pine coordinates must be complete finite (x, y) pairs')
        if f['kind'] not in ('back', 'both', 'live'): raise SystemExit(f'carried/{d}.json: "kind" must be back, both or live')
        # the page words a 'both' date from these, so every tract with rings needs its two photos named, once
        seen, name = f.get('seen', []), lambda v: isinstance(v, str) and bool(v.strip())
        if f['kind'] == 'both' or seen:
            if not isinstance(seen, list) or any(not isinstance(q, dict) or not isinstance(q.get('tracts'), list) or not name(q.get('before')) or not name(q.get('after')) or not isinstance(q.get('crown', False), bool) for q in seen):
                raise SystemExit(f'carried/{d}.json: "seen" must list tracts, before, after and, where only a live crown was seen after, crown')
            if sorted(str(t) for q in seen for t in q['tracts']) != sorted(f['pine']):
                raise SystemExit(f'carried/{d}.json: "seen" must name each tract with rings once')
    return {d: {'k': f['kind'], 'n': [[int(t), len(v) // 2] for t, v in f['pine'].items()], **({'s': [{'t': [int(t) for t in q['tracts']], 'b': q['before'], 'a': q['after'], 'c': int(q.get('crown', False))} for q in f['seen']]} if f['kind'] == 'both' else {})} for d, f in files.items()}


def canopy(order):
    """The canopy height ranges and the dates with tested heights, or None while there are none.  It is small, so it is packed whole.  The pictures stay on the server."""
    if not (HERE / 'canopy.json').exists(): return None
    c = load('canopy.json')
    edges, cols, dates = c.get('edges') or [], c.get('colors') or [], c.get('dates') or []
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    word = lambda v: isinstance(v, str) and bool(v.strip())
    if len(edges) != 7 or any(not num(e) or e <= 0 for e in edges) or sorted(set(edges)) != edges:
        raise SystemExit('canopy.json: edges must be 7 rising numbers of feet')
    if len(cols) != 9 or any(not isinstance(x, str) or len(x) != 7 or x[0] != '#' or any(h not in '0123456789abcdef' for h in x[1:].lower()) for x in cols):
        raise SystemExit('canopy.json: colors must be 9 hex colors, for palette numbers 0 to 8')
    if not isinstance(dates, list): raise SystemExit('canopy.json: dates must be a list')
    out, last = {}, None
    for d in dates:
        on, when, how, rows_, day, loose = d.get('id'), d.get('when'), d.get('how'), d.get('tracts'), d.get('date'), d.get('unfigured', [])
        if not isinstance(on, str) or not re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', on) or on in order or on in out:
            raise SystemExit(f'canopy.json: "id" must be a lowercase name that is not a photo date of map.json order, once per date, not {on!r}')
        if how not in ('photos', 'laser') or not word(when): raise SystemExit(f'canopy.json {on}: "how" must be photos or laser, and "when" a name')
        # the page lists the dates as they are packed, newest first; a year alone comes before that year's months
        if not isinstance(day, str) or not re.fullmatch(r'\d{4}(-\d{2})?', day) or len(day) > 4 and not 1 <= int(day[5:]) <= 12:
            raise SystemExit(f'canopy.json {on}: "date" must be the year and month of the heights, as YYYY-MM, or the year alone')
        if last is not None and not day <= last:
            raise SystemExit(f'canopy.json: dates must be newest first by "date", and {on} ({day}) does not come before {last}')
        last = day
        about, dnote = d.get('about', ''), d.get('note', '')
        if not isinstance(dnote, str): raise SystemExit(f'canopy.json {on}: "note" must be one sentence')
        if not isinstance(about, str): raise SystemExit(f'canopy.json {on}: "about" must be one sentence')
        if not isinstance(rows_, dict) or not rows_ or any(k not in [str(i) for i in range(1, 7)] for k in rows_):
            raise SystemExit(f'canopy.json {on}: "tracts" must hold the tracts with tested heights, keyed "1" to "6"')
        if not isinstance(loose, list) or len(set(loose)) != len(loose) or any(k not in [str(i) for i in range(1, 7)] or k in rows_ for k in loose):
            raise SystemExit(f'canopy.json {on}: "unfigured" must list, once each, tracts of 1 to 6 that have no figures on this date')
        t = {}
        for k, r in rows_.items():
            acres, cov, med, p95, over, rng = (r.get(x) for x in ('acres', 'covered', 'median', 'p95', 'over15', 'ranges'))
            note = r.get('note', '')
            if not (num(acres) and acres > 0 and num(cov) and 0 < cov <= 1 and num(med) and med >= 0 and num(p95) and p95 >= med):
                raise SystemExit(f'canopy.json {on} tract {k}: acres, covered (0 to 1), median and p95 must be numbers')
            if not (over is None or num(over) and over >= edges[2]) or not isinstance(note, str):
                raise SystemExit(f'canopy.json {on} tract {k}: over15 must be a number of feet over {edges[2]}, or left out')
            if not (isinstance(rng, list) and len(rng) == 8 and all(num(a) and a >= 0 for a in rng)) or abs(sum(rng) - acres * cov) > .5:
                raise SystemExit(f'canopy.json {on} tract {k}: "ranges" must be the acres in each of the 8 ranges, adding up to the measured ground')
            t[k] = [acres, cov, med, p95, over, rng, note.strip()]
        out[on] = {'w': when.strip(), 'h': how, 'a': about.strip(), 'n': dnote.strip(), 't': t, 'u': loose}
    return {'e': edges, 'c': cols, 'd': out}


def pack(photos=()):
    m, a = load('map.json'), load('map.json')['frame']['latlon']
    trees = sorted(({**r, 'tract': i, 'id': int(r['id'])} for i, n in enumerate(FILES) for r in rows(f'trees/{n}.csv')), key=lambda r: r['id'])
    # The ids are the drawing order, so they run from 0 with none missing.
    if [r['id'] for r in trees] != list(range(len(trees))): raise SystemExit('tree ids must run from 0 with none missing or repeated')
    marks = {k: [] for k in ('lp', 'le', 'lf', 'pe', 'mv', 'lk')}
    for r in trees:
        for k in READ[r['read']]: marks[k].append(r['id'])
        if r['mark'] == 'likely': marks['lk'].append(r['id'])
    sq = rows('pine-squares.csv')
    spots = [{'n': c['number'], 'd': c['likely'] + c['possible_inside'], 'j': c['read_jan2022'], 'l': c['live_within_50ft'], 'a': c['acres'], 't': c['tract'], 'x': c['x'], 'y': c['y'],
              'la': round(a[0] + a[1] * c['x'] + a[2] * c['y'], 6), 'lo': round(a[3] + a[4] * c['x'] + a[5] * c['y'], 6),
              'r': c['outline'], 'w': c['not_green_jan2022'], 'q': c['may_hold_hardwoods'], 'k': c['likely']} for c in load('clusters.json')]
    return {
        'x': b16([tenth(r['x']) for r in trees]), 'y': b16([tenth(r['y']) for r in trees]), 'r': b8([tenth(r['radius']) for r in trees]),
        'k': b8([KIND.index(r['kind']) for r in trees]), 't': b8([r['tract'] for r in trees]), 's': b16([int(r['cluster'] or 0) for r in trees]),
        'g': b8([JAN.index(r['jan2022']) for r in trees]), 'f': b8([FEB.index(r['feb2026']) for r in trees]), 'j': '', **marks,
        'photos': list(photos), 'aff': a, 'tn': m['tract_names'], 'updated': m['updated'], 'order': m['order'], 'facts': m['figures'], 'txt': m['text'],
        'tracts': [{'n': t['name'], 'x': t['x'], 'y': t['y'], 'r': t['outline']} for t in load('tracts.json')], 'spots': spots,
        'cells': {'x': b16([int(r['x']) for r in sq]), 'y': b16([int(r['y']) for r in sq]), 'l': b8([int(r['live']) for r in sq]), 'size': m['frame']['square']},
        'hw': {**m['hardwood'], 'd': base64.b64encode((HERE / 'hardwood.png').read_bytes()).decode()},
        'old': m['older_photos'], 'sharp': m['sharper_photos'], 'areas': m['older_areas'], 'singles': m['single_trees'], 'surv': m['survival'], 'sv2': m['survival_2019'], 'car': rings(), 'fb': load('feb-blur-green.json'), 'canopy': canopy(m['order']),
    }


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1])
    photos = json.loads(pathlib.Path(sys.argv[2]).read_text(encoding='utf-8')) if len(sys.argv) > 2 else []
    (out / 'areas').mkdir(parents=True, exist_ok=True)
    (out / 'farm-data.js').write_text('window.FARM_DATA=' + json.dumps(pack(photos), ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    for p in (HERE / 'older').glob('*.png'): shutil.copy(p, out / 'areas' / p.name)
    for n in ('survival.json', 'survival-2019.json'): shutil.copy(HERE / n, out / n)
    (out / 'dots').mkdir(exist_ok=True)
    for p in (HERE / 'dots').glob('*.json'): shutil.copy(p, out / 'dots' / p.name)
    (out / 'carried').mkdir(exist_ok=True)
    for p in (HERE / 'carried').glob('*.json'): shutil.copy(p, out / 'carried' / p.name)
