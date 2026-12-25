#!/usr/bin/env python3
"""Gives every cluster of likely dead pines its whole outline, and checks that the outline the page draws holds the counts the page shows.

    python3 farm/tools/cluster_outlines.py check
    python3 farm/tools/cluster_outlines.py rewrite
    python3 farm/tools/cluster_outlines.py --selftest

An outline is the convex hull of a cluster's likely dead pines grown by 4 m, with the corners rounded.  The counts of a row are made inside that whole outline.  Its points used to be cut to every fourth one at one decimal before the row was written to farm/data/clusters.json, so the page drew a smaller line:  11 of 165 clusters showed more possible dead pines than fell inside the drawn one, 285 against 273.

check names each fault pack.py stops a build for.  rewrite writes the whole outlines and changes no count and no id.  pack.py makes an outline in one place (whole) and makes the same checks at every build from it, so a cut, damaged or stale outline, a dot that should not carry a cluster number, or a number with no row cannot reach the page.

Nothing here needs a library outside Python's own.  Only rewrite writes, and only the clusters file.
"""
import argparse, json, math, pathlib, sys

FARM = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(FARM))
import pack


def trees():
    """Every dot with its tract:  0 to 5 inside Tracts 1 to 6, 6 just outside and 7 lost since 2022."""
    return [{**r, 'tract': i} for i, n in enumerate(pack.FILES) for r in pack.rows(f'trees/{n}.csv')]


def load(path=None):
    return json.loads(pathlib.Path(path or FARM / 'data/clusters.json').read_text(encoding='utf-8'))


def check(path=None, t=None):
    """The faults pack.py stops a build for:  each stored outline against the whole outline of its dots, and the counts against the dots."""
    return pack.cluster_faults(t or trees(), load(path))


def rewrite(path=None, t=None):
    """Writes the whole outlines into the file, each row on its own line as before, and nothing else in it."""
    path, t, out, before, after = pathlib.Path(path or FARM / 'data/clusters.json'), t or trees(), [], 0, 0
    rows = 0
    for line in path.read_text(encoding='utf-8').split('\n'):
        s = line.rstrip(',')
        if not s.startswith('{'): out.append(line); continue
        row = json.loads(s)
        # a row is written the way this tool writes, so every other field stays byte for byte
        if json.dumps(row, separators=(',', ':')) != s: raise SystemExit(f'{path.name}: cluster {row.get("number")} is not written the way this tool writes, so a rewrite would change more than its outline')
        rows += 1
        new = {**row, 'outline': pack.whole([r for r in t if r['tract'] < 6 and r['mark'] == 'likely' and r['cluster'] == str(row['number'])], row['number'])}
        before, after = before + len(row['outline']), after + len(new['outline'])
        out.append(json.dumps(new, separators=(',', ':')) + (',' if line.endswith(',') else ''))
    path.write_text('\n'.join(out), encoding='utf-8')
    return rows, before, after


def selftest():
    """Checks the tool on the dots of pack.example().  Prints the checks that fail and returns how many did."""
    import tempfile
    t, full, mid, near, far = pack.example()
    raw = pack.grow(pack.hull([(float(r['x']), float(r['y'])) for r in t if r['cluster'] == '7']), pack.PAD)
    covers = round(abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(raw, raw[1:] + raw[:1]))) / 2 / pack.ACRE, 2)
    row, n, bad = {'number': 7, 'tract': '1', 'acres': covers, 'likely': 5, 'possible_inside': 2}, 0, []
    def ok(name, cond):
        nonlocal n
        n += 1
        if not cond: bad.append(name)
    square = [(100, 100), (140, 100), (140, 140), (100, 140)]
    ring, side = pack.grow(pack.hull(square), pack.PAD), 40 + 2 * pack.PAD
    area = abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))) / 2
    ok('the grown hull is a square with rounded corners of the right size', abs(area - (side * side - (4 - math.pi) * pack.PAD ** 2)) < 2)
    ok('every point of it is 4 m from a corner of the square', all(abs(min(math.hypot(x - sx, y - sy) for sx, sy in square) - pack.PAD) < 1e-6 for x, y in ring))
    ok('the whole outline is closed, at two decimals, and keeps every corner point', full[0] == full[-1] and all(round(q, 2) == q for p in full for q in p) and len(full) == 37)
    ok('it holds the dot just inside a corner and not the far one', pack.inside(full, *near) and not pack.inside(full, *far))
    cut = [[round(x, 1), round(y, 1)] for x, y in ring[::4]]
    cut = cut + [cut[0]]
    ok('the old cut outline, every fourth point at one decimal, loses that dot', not pack.inside(cut, *near) and pack.inside(cut, *mid))
    with tempfile.TemporaryDirectory() as tmp:
        p = pathlib.Path(tmp) / 'clusters.json'
        old = {**row, 'outline': cut}
        p.write_text('[\n' + json.dumps(old, separators=(',', ':')) + '\n]\n', encoding='utf-8')
        got = check(p, t)
        ok('check names a cut outline as not the whole one, and the possible count it holds', len(got) == 2 and got[0] == 'cluster 7: the outline is not the whole outline of its dots at two decimals (10 points against 37)' and got[1].endswith('holds 1 possible dead pines'))
        k, before, after = rewrite(p, t)
        line = p.read_text(encoding='utf-8').split('\n')
        ok('rewrite writes the whole outline pack.py would draw and keeps every other field byte for byte', k == 1 and after > before and line[0] == '[' and line[2] == ']' and line[3] == '' and json.loads(line[1])['outline'] == full
           and json.dumps({**old, 'outline': full}, separators=(',', ':')) == line[1])
        ok('check is clean after a rewrite', check(p, t) == [])
        p.write_text('[\n{"number": 7, "likely": 5}\n]\n', encoding='utf-8')
        try:
            rewrite(p, t); refused = False
        except SystemExit:
            refused = True
        ok('rewrite refuses a row that is not written the way it writes', refused and p.read_text(encoding='utf-8') == '[\n{"number": 7, "likely": 5}\n]\n')
    print(f'selftest: {n} checks, {len(bad)} failed')
    for b in bad: print(f'  failed: {b}')
    return len(bad)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='Gives every cluster of likely dead pines its whole outline, and checks that the outline holds its counts.')
    ap.add_argument('command', choices=['check', 'rewrite'], nargs='?', help='check names what is wrong; rewrite writes the whole outlines')
    ap.add_argument('--selftest', action='store_true', help='check the tool and the build check on made-up dots and exit')
    ap.add_argument('--file', help='another clusters.json to check or rewrite (farm/data/clusters.json)')
    arg = ap.parse_args()
    if arg.selftest:
        pack_failures = pack.selftest()
        outline_failures = selftest()
        sys.exit(1 if pack_failures + outline_failures else 0)
    if not arg.command: ap.error('give check, rewrite or --selftest')
    if arg.command == 'check':
        faults = check(arg.file)
        for f in faults: print(f)
        print(f"{pathlib.Path(arg.file or FARM / 'data/clusters.json').name}: {len(faults)} faults" if faults else f"{pathlib.Path(arg.file or FARM / 'data/clusters.json').name}: every outline is the whole one and holds its counts")
        sys.exit(1 if faults else 0)
    k, before, after = rewrite(arg.file)
    print(f'wrote {k} whole outlines to {pathlib.Path(arg.file or FARM / "data/clusters.json").name}: {after} points against {before}')
