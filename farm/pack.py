"""Pack data/ into farm-data.js, the one file the page loads, and copy the older areas to areas/ and the older tree dots to dots/, and the survival dots beside it, and the pine rings to carried/.

    python3 pack.py OUT_FOLDER [PHOTOS.json]

The photos are kept outside this repository.  Without PHOTOS.json the map still works, with no December 2026, February 2026 or January 2022 photo behind it.   The canopy height pictures (heights/) stay on the server beside the photos too, so nothing copies them.
"""
import base64, csv, json, math, pathlib, shutil, struct, sys

HERE = pathlib.Path(__file__).resolve().parent / 'data'
KIND = ['dead red', 'live', 'bare', 'hardwood', 'red maybe not pine', 'dead bare', 'lost since 2022', 'live outside', 'dead outside']
JAN = ['', 'green', 'not green', 'unclear']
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
    return {d: {'k': f['kind'], 'n': [[int(t), len(v) // 2] for t, v in f['pine'].items()]} for d, f in files.items()}


def canopy(order):
    """The canopy height ranges and the dates with tested heights, or None while there are none.   It is small, so it is packed whole.   The pictures stay on the server."""
    if not (HERE / 'canopy.json').exists(): return None
    c = load('canopy.json')
    edges, cols, dates = c.get('edges') or [], c.get('colors') or [], c.get('dates') or []
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    if len(edges) != 7 or any(not num(e) or e <= 0 for e in edges) or sorted(set(edges)) != edges:
        raise SystemExit('canopy.json: edges must be 7 rising numbers of feet')
    if len(cols) != 9 or any(not isinstance(x, str) or len(x) != 7 or x[0] != '#' for x in cols):
        raise SystemExit('canopy.json: colors must be 9 hex colors, for palette numbers 0 to 8')
    out = {}
    for d in dates:
        on, when, how, rows_ = d.get('on'), d.get('when'), d.get('how'), d.get('tracts')
        if on not in order or on in out: raise SystemExit(f'canopy.json: "on" must be one photo date of map.json order, once per date, not {on!r}')
        if how not in ('photos', 'laser') or not isinstance(when, str) or not when.strip(): raise SystemExit(f'canopy.json {on}: "how" must be photos or laser, and "when" a name')
        if not isinstance(d.get('about', ''), str): raise SystemExit(f'canopy.json {on}: "about" must be one sentence')
        good = lambda r: isinstance(r, list) and len(r) == 3 and num(r[0]) and num(r[1]) and r[1] >= r[0] >= 0 and isinstance(r[2], list) and len(r[2]) == 8 and all(num(a) and a >= 0 for a in r[2])
        if not (isinstance(rows_, list) and len(rows_) == 7 and all(good(r) for r in rows_)):
            raise SystemExit(f'canopy.json {on}: "tracts" must be 7 rows (Tract 1 to 6, then all) of median, tallest 5%, and acres in the 8 ranges')
        out[on] = {'w': when.strip(), 'h': how, 'a': d.get('about', '').strip(), 't': rows_}
    return {'e': edges, 'c': cols, 'd': out}


def pack(photos=()):
    m, a = load('map.json'), load('map.json')['frame']['latlon']
    trees = sorted(({**r, 'tract': i, 'id': int(r['id'])} for i, n in enumerate(FILES) for r in rows(f'trees/{n}.csv')), key=lambda r: r['id'])
    # The ids are the drawing order, so they run from 0 with none missing.
    if [r['id'] for r in trees] != list(range(len(trees))): raise SystemExit('tree ids must run from 0 with none missing or repeated')
    marks = {k: [] for k in ('lp', 'le', 'lf', 'pe', 'mv')}
    for r in trees:
        for k in READ[r['read']]: marks[k].append(r['id'])
    sq = rows('pine-squares.csv')
    spots = [{'n': c['number'], 'd': c['dead'], 'o': c['bare'], 'l': c['live_within_50ft'], 'a': c['acres'], 't': c['tract'], 'x': c['x'], 'y': c['y'],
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
        'old': m['older_photos'], 'areas': m['older_areas'], 'singles': m['single_trees'], 'surv': m['survival'], 'car': rings(), 'fb': load('feb-blur-green.json'), 'canopy': canopy(m['order']),
    }


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1])
    photos = json.loads(pathlib.Path(sys.argv[2]).read_text(encoding='utf-8')) if len(sys.argv) > 2 else []
    (out / 'areas').mkdir(parents=True, exist_ok=True)
    (out / 'farm-data.js').write_text('window.FARM_DATA=' + json.dumps(pack(photos), ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    for p in (HERE / 'older').glob('*.png'): shutil.copy(p, out / 'areas' / p.name)
    shutil.copy(HERE / 'survival.json', out / 'survival.json')
    (out / 'dots').mkdir(exist_ok=True)
    for p in (HERE / 'dots').glob('*.json'): shutil.copy(p, out / 'dots' / p.name)
    (out / 'carried').mkdir(exist_ok=True)
    for p in (HERE / 'carried').glob('*.json'): shutil.copy(p, out / 'carried' / p.name)
