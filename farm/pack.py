"""Pack data/ into farm-data.js, the one file the page loads, and copy the older areas to areas/ and the older tree dots to dots/, and the survival dots beside it (survival.json and survival-2019.json), and the pine rings to carried/.

    python3 pack.py OUT_FOLDER [PHOTOS.json]

The photos are kept outside this repository.  Without PHOTOS.json the map still works, with no December 2026, February 2026 or January 2022 photo behind it.
"""
import base64, csv, json, math, pathlib, shutil, struct, sys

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
    return {d: {'k': f['kind'], 'n': [[int(t), len(v) // 2] for t, v in f['pine'].items()]} for d, f in files.items()}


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
        'old': m['older_photos'], 'sharp': m['sharper_photos'], 'areas': m['older_areas'], 'singles': m['single_trees'], 'surv': m['survival'], 'sv2': m['survival_2019'], 'car': rings(), 'fb': load('feb-blur-green.json'),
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
