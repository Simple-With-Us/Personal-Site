"""Pack data/ into farm-data.js, the one file the page loads, and copy the older areas to areas/ and the older tree dots to dots/, and the survival dots beside it (survival.json and survival-2019.json), the canopy height around each dot (tree-heights.json), and the pine rings to carried/.

    python3 pack.py OUT_FOLDER [PHOTOS.json]

OUT_FOLDER also gains exports/, the download tables of this same packed data with a manifest that names the build of the page's data.  pack.py writes the build into the data;  farm/tools/exports.py writes the tables.
    python3 pack.py --selftest

The photos are kept outside this repository.  Without PHOTOS.json the map still works, with no December 2026, February 2026 or January 2022 photo behind it.   The canopy height pictures (heights/) and the land around the map's edge (photos/wide/) stay on the server beside the photos too, so nothing copies them.  --selftest checks the cluster check on made-up dots and reads no data.
"""
import base64, csv, hashlib, json, math, pathlib, re, shutil, struct, sys, zlib

HERE = pathlib.Path(__file__).resolve().parent / 'data'
KIND = ['dead red', 'live', 'bare', 'hardwood', 'red maybe not pine', 'dead bare', 'lost since 2022', 'live outside', 'dead outside', 'dead']
JAN = ['', 'not green', 'green', 'unclear']
FEB = ['', 'green', 'bare', 'brown', 'unclear', 'no photo']
READ = {'group': ['lp'], 'likely': ['le'], 'likely, green in feb': ['le', 'lf'], 'not settled': ['pe'], 'moved to hardwood': ['mv'], '': []}
FILES = [f'tract-{i}' for i in range(1, 7)] + ['outside', 'lost-since-2022']
PAD, CORNERS = 4.0, 8                                 # meters grown from the hull of a cluster, and points per quarter circle at each corner
ACRE = 4046.856                                       # original grouping precision in square meters


def b8(v): return base64.b64encode(bytes(v)).decode()
def b16(v): return base64.b64encode(struct.pack(f'<{len(v)}H', *v)).decode()
def tenth(v): return round(float(v) * 10)
def load(name): return json.loads((HERE / name).read_text(encoding='utf-8'))
def rows(name):
    with open(HERE / name, encoding='utf-8', newline='') as f: return list(csv.DictReader(f))


def inside(ring, x, y):
    """Whether a point lies inside a closed ring, by the even-odd rule the cluster counts were made with."""
    k = False
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a: k = not k
    return k


def hull(points):
    """The convex hull of points, without a point repeated.  Points on one line are given back as they are."""
    p = sorted(set(points))
    if len(p) < 3: return p
    def half(q):
        h = []
        for c in q:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (c[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (c[0] - h[-2][0]) <= 0: h.pop()
            h.append(c)
        return h[:-1]
    return half(p) + half(p[::-1])


def grow(h, d):
    """Convex hull h grown by d meters, with its corners rounded."""
    return hull([(x + d * math.cos(math.pi * 2 * i / (4 * CORNERS)), y + d * math.sin(math.pi * 2 * i / (4 * CORNERS))) for x, y in h for i in range(4 * CORNERS)])


def cluster_geometry(dots, number):
    """Return the closed display ring and the acreage recorded before rounding its vertices."""
    if not dots: raise SystemExit(f'cluster {number}: no dot carries its number, so there is no outline to draw')
    ring = grow(hull([(float(t['x']), float(t['y'])) for t in dots]), PAD)
    area = abs(sum(x * yy - y * xx for (x, y), (xx, yy) in zip(ring, ring[1:] + ring[:1]))) / 2
    display = [[round(x, 2), round(y, 2)] for x, y in ring]
    return display + [display[0]], round(area / ACRE, 2)


def whole(dots, number):
    """The same closed two-decimal outline the map draws."""
    return cluster_geometry(dots, number)[0]


def outline_fault(n, ring, new):
    """Why a stored outline is not the whole outline of its dots:  the first point that differs, or the number of points."""
    if len(ring) != len(new): return f'cluster {n}: the outline is not the whole outline of its dots at two decimals ({len(ring)} points against {len(new)})'
    for i, (p, q) in enumerate(zip(ring, new)):
        # Both outlines already use the public two-decimal grid.
        if p != q:
            g = lambda v: format(v, '.12g')
            return f'cluster {n}: the outline is not the whole outline of its dots at two decimals (point {i} is {g(p[0])}, {g(p[1])}, where its dots give {g(q[0])}, {g(q[1])})'


def cluster_faults(trees, clusters):
    """Check each cluster against its marked pines, returning one message per fault.

    All members must be likely dead pines in one tract.  Rebuild the boundary,
    acreage and counts independently of the stored row.
    """
    poss, members, others, faults, seen, carried = [r for r in trees if r['tract'] < 6 and r['mark'] == 'possible'], {}, {}, [], set(), set()
    for r in trees:
        if not r['cluster']: continue
        n = str(r['cluster'])
        carried.add(n)
        if r['tract'] < 6 and r['mark'] == 'likely': members.setdefault(n, []).append(r)
        else: others.setdefault(n, []).append(r)
    for c in clusters:
        n, ring, own = str(c['number']), c['outline'], members.get(str(c['number']), [])
        if n in seen: faults.append(f'cluster {n} appears twice'); continue
        seen.add(n)
        for r in others.get(n, []):
            faults.append(f"cluster {n}: dot {r.get('id', '?')} carries its number but is marked {r['mark']}" if r['tract'] < 6 else f"cluster {n}: dot {r.get('id', '?')} in {FILES[r['tract']]} carries its number, but clusters hold dots inside Tracts 1 to 6")
        if not (isinstance(ring, list) and len(ring) >= 4 and ring[0] == ring[-1] and all(isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in p) for p in ring)):
            faults.append(f'cluster {n}: outline must be a closed ring of at least three x, y points, with the first one repeated at the end'); continue
        if len(own) != c['likely']: faults.append(f'cluster {n}: likely is {c["likely"]}, but {len(own)} dots carry its number')
        if not own: faults.append(f'cluster {n}: no dot carries its number, so there is no outline to draw'); continue
        # a row names one tract, and every dot that carries its number lies in it
        lands = sorted({r['tract'] + 1 for r in own})
        if len(lands) > 1: faults.append(f"cluster {n}: its dots lie in Tracts {' and '.join(str(x) for x in lands)}, but a cluster is inside one tract")
        elif 'tract' in c and not isinstance(c['tract'], str): faults.append(f"cluster {n}: tract must be quoted text for the map filter, got {c['tract']!r}")
        elif c.get('tract') != str(lands[0]): faults.append(f"cluster {n}: tract is {c.get('tract')!r}, but its dots lie in Tract {lands[0]}")
        new, covers = cluster_geometry(own, n)
        why = outline_fault(n, ring, new)
        if why: faults.append(why)
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        # a dot outside the ring's box is outside the ring, so only the others need the line test
        got = sum(inside(ring, float(r['x']), float(r['y'])) for r in poss if min(xs) <= float(r['x']) <= max(xs) and min(ys) <= float(r['y']) <= max(ys))
        if got != c['possible_inside']: faults.append(f'cluster {n}: possible_inside is {c["possible_inside"]}, but the outline holds {got} possible dead pines')
        # Rounding vertices first can move the acreage across a rounding boundary.
        acres = c.get('acres')
        if not (isinstance(acres, (int, float)) and not isinstance(acres, bool) and math.isfinite(acres)) or acres != covers:
            faults.append(f"cluster {n}: acres is {acres!r}, but its outline covers {covers:.2f} acres")
    # a number a dot carries with no row would reach the page as a spot with no outline
    for n in sorted(carried - seen, key=lambda v: (len(v), v)): faults.append(f'cluster {n}: dots carry its number, but it has no row')
    return faults


def range_faults(figures):
    """Why the estimates of map.json do not hang together, or nothing.  Each is [best, low, high] with low <= best <= high.  The pines on pine acres are the estimate times the share of the live dots on them, to the nearest hundred.  Per pine acre that is divided by the pine acres, and per acre of all land the estimate is divided by all the acres, each to the nearest five.  The whole farm has all three, because the page shows them."""
    faults = []
    for t in figures['tracts'] + [figures['all']]:
        for key in ('est', 'est_stand', 'est_acre', 'est_land', 'est_dead'):
            v = t.get(key)
            if v and not (len(v) == 3 and v[1] <= v[0] <= v[2]): faults.append(f"{t['n']}: {key} {v} is not best, low, high with low <= best <= high")
        for key, step, needs, scale in (('est_stand', 100, ('est', 'live_stand', 'live'), lambda: t['live_stand'] / t['live']), ('est_acre', 5, ('est', 'live_stand', 'live', 'pine_ac'), lambda: t['live_stand'] / t['live'] / t['pine_ac']), ('est_land', 5, ('est', 'ac'), lambda: 1 / t['ac'])):
            if not t.get(key):
                if t is figures['all']: faults.append(f"{t['n']}: {key} is missing")
                continue
            # no live dot on pine acres is a true zero, but nothing can be divided by the others
            gone = [k for k in needs if t.get(k) is None or not t[k] and k != 'live_stand']
            if gone: faults.append(f"{t['n']}: {key} cannot be checked without {' and '.join(gone)}"); continue
            want = [step * round(n * scale() / step) for n in t['est']]
            if t[key] != want: faults.append(f"{t['n']}: {key} is {t[key]}, but its estimate gives {want}")
    return faults


def gray_rows(data):
    """The rows of an 8-bit gray PNG, as bytes.  The build has no library outside Python's own, so the picture is read here."""
    at, head, packed = 8, None, b''
    while at < len(data):
        n, kind = struct.unpack('>I4s', data[at:at + 8])
        part, at = data[at + 8:at + 8 + n], at + 12 + n
        if kind == b'IHDR': head = struct.unpack('>IIBBBBB', part)
        elif kind == b'IDAT': packed += part
    if data[:8] != b'\x89PNG\r\n\x1a\n' or not head or head[2:] != (8, 0, 0, 0, 0): raise SystemExit('an area map must be an 8-bit gray PNG')
    w, h, raw = head[0], head[1], zlib.decompress(packed)
    out, up = [], bytes(w)
    for y in range(h):
        how, line = raw[y * (w + 1)], bytearray(raw[y * (w + 1) + 1:(y + 1) * (w + 1)])
        # each row is stored as what is left after a guess from the pixel to the left (a), the one above (b) and the one above that (c)
        if how == 2: line = bytearray((v + b) & 255 for v, b in zip(line, up))
        elif how:
            a = c = 0
            for x, b in enumerate(up):
                if how == 1: guess = a
                elif how == 3: guess = (a + b) >> 1
                else:
                    da, db, dc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                    guess = a if da <= db and da <= dc else b if db <= dc else c
                a = line[x] = (line[x] + guess) & 255
                c = b
        up = bytes(line)
        out.append(up)
    return out


def pine_ground(rows, tract, dots):
    """The acres an older area map marks as pine in one tract, to a tenth, and how many of the dots lie on them.  A pixel is a square meter and holds 5 x (tract x 8 + class), with the tract counted from 0 and 1 for pine."""
    mark = 5 * (tract * 8 + 1)
    return round(sum(r.count(mark) for r in rows) / ACRE, 1), sum(y < len(rows) and x < len(rows[0]) and rows[int(y)][int(x)] == mark for x, y in dots)


def pine_acre_faults(figures, words, live, read):
    """Why the pine acres of map.json (pine_ac) and the live dots on them (live_stand) do not hold, or nothing.  A tract with pine_from takes both from the ground that older area map marks as pine:  Tract 5 was cut and pine grew back mixed with hardwoods, so the squares that are mostly pine today leave out most of its pine.  Such a tract needs its own sentence in the words, and no other tract has one.  The farm's dots are those of its tracts together, and its acres are theirs within what rounding allows."""
    tracts, farm, faults = figures['tracts'], figures['all'], []
    older, said = [str(i) for i, t in enumerate(tracts, 1) if t.get('pine_from')], sorted(k for k in words if k != 'all')
    if older != said: faults.append(f"pine_from is on tracts {older}, but the page says where pine acres come from for {said}")
    for i, t in enumerate(tracts):
        if not t.get('pine_from'): continue
        for key, want in zip(('pine_ac', 'live_stand'), pine_ground(read(t['pine_from']), i, live[i])):
            if t[key] != want: faults.append(f"{t['n']}: {key} is {t[key]}, but the pine ground of {t['pine_from']} gives {want}")
    dots, acres = sum(t['live_stand'] for t in tracts), sum(t['pine_ac'] for t in tracts)
    if farm['live_stand'] != dots: faults.append(f"{farm['n']}: live_stand is {farm['live_stand']}, but its tracts add up to {dots}")
    if abs(farm['pine_ac'] - acres) > .05 * (len(tracts) + 1) + 1e-6: faults.append(f"{farm['n']}: pine_ac is {farm['pine_ac']}, but its tracts add up to {acres:.1f}")
    return faults


def example():
    """Made-up dots for the selftests, here and in tools/cluster_outlines.py.  A square of likely dots 40 m on a side with one in its middle, all of cluster 7, and three possible dots:  one in the middle, one just inside a rounded corner, and one far away.  Gives the dots, the whole outline of the cluster and the three possible spots."""
    square, mid = [(100, 100), (140, 100), (140, 140), (100, 140)], (120, 120)
    ring = grow(hull(square), PAD)
    cx, cy = sum(x for x, _ in ring) / len(ring), sum(y for _, y in ring) / len(ring)
    v, d = ring[2], math.hypot(cx - ring[2][0], cy - ring[2][1])
    near = (v[0] + .03 * (cx - v[0]) / d, v[1] + .03 * (cy - v[1]) / d)
    far = (300, 300)
    dot = lambda p, mark, cluster='', tract=0, id='': {'x': str(p[0]), 'y': str(p[1]), 'mark': mark, 'cluster': cluster, 'tract': tract, 'id': id}
    t = [dot(p, 'likely', '7', id=str(i)) for i, p in enumerate(square + [mid])] + [dot(p, 'possible', id=str(5 + i)) for i, p in enumerate((mid, near, far))]
    return t, whole([r for r in t if r['cluster'] == '7'], 7), mid, near, far


def selftest():
    """Checks the cluster check and the acres limit on the dots of example().  Nothing here reads farm/data.  Prints the checks that fail and returns how many did."""
    t, full, mid, near, far = example()
    dot = lambda p, mark, cluster, tract, id: {'x': str(p[0]), 'y': str(p[1]), 'mark': mark, 'cluster': cluster, 'tract': tract, 'id': id}
    covers = lambda ring: round(abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(ring, ring[1:]))) / 2 / ACRE, 2)   # the acres of a closed outline at two decimals
    raw = grow(hull([(float(r['x']), float(r['y'])) for r in t if r['cluster'] == '7']), PAD)
    row = {'number': 7, 'tract': '1', 'acres': covers(raw + raw[:1]), 'likely': 5, 'possible_inside': 2}
    # a rectangle of likely dots 61.85 m by 40 m, moved 5 mm, whose outline covers 0.825021 acres before it is written and 0.824925 acres read back from its written points
    edge = [dot(p, 'likely', '7', 0, id=str(20 + i)) for i, p in enumerate(((38.155, 100), (100.005, 100), (100.005, 140), (38.155, 140)))]
    edge_row = {'number': 7, 'tract': '1', 'likely': 4, 'possible_inside': 0, 'outline': whole(edge, 7)}
    hurt = [p[:] for p in full]
    hurt[5][0] += 30                                   # a closed ring with one point pushed 30 m out, which holds the same possible dots
    cut = [[round(x, 1), round(y, 1)] for x, y in full[:-1][::4]]
    cut = cut + [cut[0]]                               # the outline as it used to be stored, every fourth point at one decimal
    whole7 = {'outline': full}
    def tall(feet=(0, 8, 40), date='december-2026'):
        try: return tree_heights({'date': date, 'feet5': base64.b64encode(bytes(feet)).decode()}, 3, {'december-2026': 1, 'april-2021': 1})
        except SystemExit as e: return e
    # one tract, and a farm that is that tract with the two figures only the farm has.  80 of the 100 live dots are on pine acres
    land = {'n': 'Tract 9', 'ac': 20, 'pine_ac': 10, 'live': 100, 'live_stand': 80, 'est': [1000, 800, 1200], 'est_acre': [80, 65, 95]}
    figures = lambda tract={}, **farm: {'tracts': [{**land, **tract}], 'all': {**land, 'n': 'All tracts', 'est_stand': [800, 600, 1000], 'est_land': [50, 40, 60], **farm}}
    fine = [p[:] for p in full]
    fine[1][1] += .001
    checks = [
        ('a row with its whole outline and the right counts has no fault', cluster_faults(t, [{**row, **whole7}]) == []),
        ('off-grid edits cannot pass as a two-decimal outline', bool(outline_fault('7', fine, full))),
        ('a damaged closed outline is named while it still holds the same possible dead pines', inside(hurt, *mid) and inside(hurt, *near) and not inside(hurt, *far)
         and cluster_faults(t, [{**row, 'outline': hurt}]) == [f'cluster 7: the outline is not the whole outline of its dots at two decimals (point 5 is {full[5][0] + 30:g}, {full[5][1]:g}, where its dots give {full[5][0]:g}, {full[5][1]:g})']),
        ('a dot marked possible that carries a cluster number is named, with its id', cluster_faults(t + [dot((200, 200), 'possible', '7', 0, '9')], [{**row, **whole7}]) == ['cluster 7: dot 9 carries its number but is marked possible']),
        ('a cluster number with no row is named', cluster_faults(t + [dot((500, 500), 'likely', '9', 0, '10')], [{**row, **whole7}]) == ['cluster 9: dots carry its number, but it has no row']),
        ('a row whose tract is not the tract of its dots is named', cluster_faults(t, [{**row, 'tract': '2', **whole7}]) == ["cluster 7: tract is '2', but its dots lie in Tract 1"]),
        ('a row with no tract is named', cluster_faults(t, [{**{k: v for k, v in row.items() if k != 'tract'}, **whole7}]) == ['cluster 7: tract is None, but its dots lie in Tract 1']),
        ('a row whose dots lie in two tracts is named', cluster_faults(t + [dot((110, 110), 'likely', '7', 1, '12')], [{**row, 'likely': 6, **whole7}]) == ['cluster 7: its dots lie in Tracts 1 and 2, but a cluster is inside one tract']),
        ('a row with its acres doubled is named, with what its outline covers', cluster_faults(t, [{**row, 'acres': 2 * row['acres'], **whole7}]) == [f"cluster 7: acres is {2 * row['acres']}, but its outline covers {row['acres']:.2f} acres"]),
        ('a numeric tract cannot match a text filter', cluster_faults(t, [{**row, 'tract': 1, **whole7}]) == ['cluster 7: tract must be quoted text for the map filter, got 1']),
        ('a fractional tract cannot alias its containing tract', bool(cluster_faults(t, [{**row, 'tract': 1.5, **whole7}]))),
        ('a small change to stored acres cannot hide in the display rounding', bool(cluster_faults(t, [{**row, 'acres': row['acres'] + .001, **whole7}]))),
        ('a row with no acres is named', cluster_faults(t, [{**{k: v for k, v in row.items() if k != 'acres'}, **whole7}]) == [f"cluster 7: acres is None, but its outline covers {row['acres']:.2f} acres"]),
        # the real rows have two where the written points round to another hundredth (8 and 55);  this made-up one keeps the check honest without the real file
        ('where a written point would tip the rounding, the acres read before writing pass and the hundredth of the written points is named',
         cluster_geometry(edge, 7)[1] == .83 and covers(edge_row['outline']) == .82
         and cluster_faults(edge, [{**edge_row, 'acres': .83}]) == [] and cluster_faults(edge, [{**edge_row, 'acres': .82}]) == ['cluster 7: acres is 0.82, but its outline covers 0.83 acres']),
        ('a dot outside the six tracts that carries a cluster number is named', cluster_faults(t + [dot((60, 60), 'likely', '7', 6, '11')], [{**row, **whole7}]) == ['cluster 7: dot 11 in outside carries its number, but clusters hold dots inside Tracts 1 to 6']),
        ('a cut outline is named with its point counts and the possible count it holds', cluster_faults(t, [{**row, 'outline': cut}]) == ['cluster 7: the outline is not the whole outline of its dots at two decimals (10 points against 37)', 'cluster 7: possible_inside is 2, but the outline holds 1 possible dead pines']),
        ('a likely count that is off is named with the dots', cluster_faults(t, [{**row, 'likely': 4, **whole7}]) == ['cluster 7: likely is 4, but 5 dots carry its number']),
        ('a possible count that is off is named with what the outline holds', cluster_faults(t, [{**row, 'possible_inside': 3, **whole7}]) == ['cluster 7: possible_inside is 3, but the outline holds 2 possible dead pines']),
        ('a ring that is not closed is named', cluster_faults(t, [{**row, 'outline': full[:-1]}]) == ['cluster 7: outline must be a closed ring of at least three x, y points, with the first one repeated at the end']),
        ('a number that appears twice is named', cluster_faults(t, [{**row, **whole7}, {**row, **whole7}])[-1] == 'cluster 7 appears twice'),
        ('a row that no dot carries is named', cluster_faults(t, [{**row, **whole7}, {'number': 8, 'likely': 0, 'possible_inside': 0, 'outline': full}]) == ['cluster 8: no dot carries its number, so there is no outline to draw']),
        # the acres limit
        ('a tract a tenth of an acre from map.json passes, and the next tract\'s acres under a tract are named', acres_fault('december-2026', '5', 57.5, 57.6) is None
         and acres_fault('december-2026', '3', 90.6, 91.0) == 'canopy.json december-2026 tract 3: acres must be the ground of the tract in the picture, within a quarter acre of its 91.0 acres in map.json, not 90.6'),
        ('the limit is a quarter acre, on either side', acres_fault('x', '1', 10.25, 10) is None and acres_fault('x', '1', 9.75, 10) is None and acres_fault('x', '1', 9.74, 10) is not None),
        ('a tract with no acres in map.json is not checked', acres_fault('x', '6', 10.3, None) is None),
        # the canopy height around each dot
        ('tree heights of the newest date pass, with the digest of the heights themselves', tall() == hashlib.sha256(bytes([0, 8, 40])).hexdigest() and tall() != tall(feet=[0, 8, 39])),
        ('tree heights of an older date are named', 'newest date' in str(tall(date='april-2021'))),
        ('one height too few, and one over 200 ft, are named', 'for 3 dots' in str(tall(feet=[0, 8])) and 'over 200 ft' in str(tall(feet=[0, 8, 41]))),
        # the estimates
        ('ranges that hold their estimates, with per-acre ranges that follow, have no fault', range_faults(figures()) == []),
        ('a range that does not hold its estimate is named', range_faults(figures({'est': [1000, 1100, 1200], 'est_acre': [80, 90, 95]})) == ['Tract 9: est [1000, 1100, 1200] is not best, low, high with low <= best <= high', 'Tract 9: est_acre [80, 90, 95] is not best, low, high with low <= best <= high']),
        ('a per-acre range left behind by its tract range is named', range_faults(figures({'est': [1000, 700, 1200]})) == ['Tract 9: est_acre is [80, 65, 95], but its estimate gives [80, 55, 95]']),
        ('a pine acre range left behind by the farm range is named', range_faults(figures(est_stand=[800, 700, 1000])) == ['All tracts: est_stand is [800, 700, 1000], but its estimate gives [800, 600, 1000]']),
        ('a farm figure that has gone missing is named', range_faults(figures(est_land=None)) == ['All tracts: est_land is missing'] and range_faults(figures(est_stand=None)) == ['All tracts: est_stand is missing']),
        ('a figure with no live dots is named, not divided by', range_faults(figures({'live': 0})) == ['Tract 9: est_acre cannot be checked without live']),
        ('a figure with no acres is named, not divided by', range_faults(figures({'pine_ac': 0}, ac=0)) == ['Tract 9: est_acre cannot be checked without pine_ac', 'All tracts: est_land cannot be checked without ac']),
        ('a figure with no estimate is named', range_faults(figures({'est': None})) == ['Tract 9: est_acre cannot be checked without est']),
        ('no live dot on pine acres is a true zero', range_faults(figures({'live_stand': 0, 'est_acre': [0, 0, 0]})) == []),
    ]
    # the pine acres of a tract that an older area map gives.  A made-up map of 100 m by 100 m:  8100 cells of the second tract's pine, 900 of its mixed trees and 1000 of the first tract's pine
    old = [bytes([45] * 81 + [55] * 9 + [5] * 10)] * 100
    spots = [(0, 0), (80.9, 99.9), (40.5, 12.3), (81, 50), (95, 50)]
    first, second = {'n': 'Tract 1', 'pine_ac': 3.0, 'live_stand': 10}, {'n': 'Tract 2', 'pine_ac': 2.0, 'live_stand': 3, 'pine_from': 'p2009'}
    ground = lambda two={}, words={'all': 'All.', '2': 'Two.'}, **farm: pine_acre_faults({'tracts': [first, {**second, **two}], 'all': {'n': 'All tracts', 'pine_ac': 5.0, 'live_stand': 13, **farm}}, words, [[], spots], {'p2009': old}.get)
    def png(rows, head=(8, 0, 0, 0, 0)):
        """The rows as a PNG that stores them in all five ways in turn."""
        part, raw, up = lambda kind, v: struct.pack('>I', len(v)) + kind + v + struct.pack('>I', zlib.crc32(kind + v)), b'', bytes(len(rows[0]))
        for y, r in enumerate(rows):
            left, corner = b'\0' + r[:-1], b'\0' + up[:-1]
            near = [min((a, b, c), key=lambda v: abs(a + b - c - v)) for a, b, c in zip(left, up, corner)]
            guess = [bytes(len(r)), left, up, [(a + b) // 2 for a, b in zip(left, up)], near][y % 5]
            raw, up = raw + bytes([y % 5]) + bytes((v - g) & 255 for v, g in zip(r, guess)), r
        return b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', len(rows[0]), len(rows), *head)) + part(b'IDAT', zlib.compress(raw)) + part(b'IEND', b'')
    noise = [bytes((x * x * 7 + y * 31 + x * y * 13) % 256 for x in range(40)) for y in range(25)]
    def refused(data):
        try: return not gray_rows(data)
        except SystemExit as e: return str(e) == 'an area map must be an 8-bit gray PNG'
    checks += [
        ('a gray picture reads back pixel for pixel, whichever of the five ways a row is stored', gray_rows(png(noise)) == noise),
        ('a color picture, and a file that is no picture, are refused', refused(png(noise, (8, 2, 0, 0, 0))) and refused(b'no picture at all')),
        ('the pine ground of a tract is its own pine cells and the dots on them, not its mixed trees or another tract', pine_ground(old, 1, spots) == (2.0, 3)),
        ('pine acres and dots that the older area map gives have no fault', ground() == []),
        ('pine acres that drift from the older area map are named', ground({'pine_ac': 1.9}) == ['Tract 2: pine_ac is 1.9, but the pine ground of p2009 gives 2.0']),
        ('live dots that drift from the tree list are named', ground({'live_stand': 4}, live_stand=14) == ['Tract 2: live_stand is 4, but the pine ground of p2009 gives 3']),
        ('a tract that loses its older map, or its sentence, is named', ground({'pine_from': None}) == ["pine_from is on tracts [], but the page says where pine acres come from for ['2']"]
         and ground(words={'all': 'All.'}) == ["pine_from is on tracts ['2'], but the page says where pine acres come from for []"]),
        ('a farm row left behind by its tracts is named', ground(live_stand=12) == ['All tracts: live_stand is 12, but its tracts add up to 13'] and ground(pine_ac=5.2) == ['All tracts: pine_ac is 5.2, but its tracts add up to 5.0']),
        ('a farm row a tenth off through rounding passes', ground(pine_ac=5.1) == []),
    ]
    # the ground changes, on five made-up squares
    ring = [[10, 10], [20, 10], [20, 20], [10, 20], [10, 10]]
    place = {'tract': 1, 'title': 'Made Up', 'how': 'About 2 ft lower, over ~4500 sq ft', 'when': 'Between April 2021 and December 2026', 'r': ring}
    five = lambda **k: ground_faults([place] * 4 + [{**place, **k}])
    outline = ['change 5: outline must be a closed ring of at least four x, y points inside the map']
    checks += [
        ('five sound ground changes have no fault, with their years and sizes', five() == []),
        ('four ground changes are too few and six too many', ground_faults([place] * 4) == ground_faults([place] * 6) == ['there must be five changes']),
        ('a tract of 0 or 7 is named', five(tract=0) == five(tract=7) == ['change 5: tract must be a whole number, 1 to 6']),
        ('an open ring is named', five(r=ring[:-1] + [[10, 11]]) == outline),
        ('three corners are too few', five(r=ring[:3] + ring[:1]) == outline),
        ('a point off the map or not finite is named', all(five(r=[[x, 10]] + ring[1:-1] + [[x, 10]]) == outline for x in (-1, 2017, float('nan'), float('inf'), True))),
        ('words shaped like a position are named', all(five(how=t) == ['change 5: how holds digits that read like a position'] for t in ('at 12.3456', 'at 123.4 east', '5\u00b0 up', 'at 40, 90', 'at 123456'))),
        ('markup in the words is named', all(five(**{k: t}) == [f'change 5: {k} holds <, > or &'] for k in ('title', 'how', 'when') for t in ('<b>Pit', 'a > b', 'Dug &amp; filled'))),
        ('a key that is not for the page is named', five(sure=1) == ['change 5: needs tract, title, how, when and r, and nothing else']),
    ]
    bad = [name for name, good in checks if not good]
    print(f'pack.py selftest: {len(checks)} checks, {len(bad)} failed')
    for b in bad: print(f'  failed: {b}')
    return len(bad)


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


# canopy.json gives the ground of the tract in each picture, a square meter at a time and written to one decimal, so it differs a little from the tract's acres in map.json:  every cell so far is within 0.1 acre.  A quarter acre is midway between that and the closest two tracts, 3 and 4 (91.0 and 90.6 acres, 0.4 apart), so a row under the wrong tract number stops the build.  Half an acre, the old limit, let that one through.
ACRES_OFF = .25


def acres_fault(on, k, acres, own):
    """Why a tract's acres in canopy.json are too far from its acres in map.json, or None when they are close.  A tract with no acres in map.json is not checked."""
    if not isinstance(own, (int, float)) or abs(acres - own) <= ACRES_OFF: return None
    return f'canopy.json {on} tract {k}: acres must be the ground of the tract in the picture, within a quarter acre of its {own} acres in map.json, not {acres}'


def canopy(order, tract_acres):
    """The canopy height ranges and the dates with tested heights, or None while there are none.  It is small, so it is packed whole.  The pictures stay on the server.  `tract_acres` are the acres `map.json` gives each tract."""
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
            own = tract_acres[int(k) - 1]
            bad = acres_fault(on, k, acres, own)
            if bad: raise SystemExit(bad)
            # The eight rounded bins contribute up to 8 * 0.05 acre of error.
            # Rounding the area and fraction adds 0.05 * cov + 0.0005 * acres.
            # Together that stays below half an acre even on the largest tract.
            if not (isinstance(rng, list) and len(rng) == 8 and all(num(a) and a >= 0 for a in rng)) or abs(sum(rng) - acres * cov) > .5:
                raise SystemExit(f'canopy.json {on} tract {k}: "ranges" must be the acres in each of the 8 ranges, adding up to the measured ground')
            t[k] = [acres, cov, med, p95, over, rng, note.strip()]
        out[on] = {'w': when.strip(), 'h': how, 'a': about.strip(), 'n': dnote.strip(), 't': t, 'u': loose}
    return {'e': edges, 'c': cols, 'd': out}


# The map frame in meters, and the latest year the words may name.
FRAME = (2016, 1880)


def ground_faults(items):
    """Check the places where the ground changed, returning one message per fault.  There are five, each in a tract of 1 to 6, with a closed outline inside the map and short words that hold nothing shaped like a position."""
    if not isinstance(items, list) or len(items) != 5: return ['there must be five changes']
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    faults = []
    for n, c in enumerate(items, 1):
        if not isinstance(c, dict) or set(c) != {'tract', 'title', 'how', 'when', 'r'}: faults.append(f'change {n}: needs tract, title, how, when and r, and nothing else'); continue
        if type(c['tract']) is not int or not 1 <= c['tract'] <= 6: faults.append(f'change {n}: tract must be a whole number, 1 to 6')
        for k in ('title', 'how', 'when'):
            t = c[k]
            # a position has a long decimal, a degree sign, a pair of numbers or a long number that is not a year or a size
            if not isinstance(t, str) or not t.strip() or len(t) > 90: faults.append(f'change {n}: {k} must be words, 90 characters at most')
            elif re.search(r'\d\.\d{2}|\d{3}\.\d|\u00b0|\d\s*,\s*-?\d', t) or any(not (re.fullmatch(r'20\d\d', m[0]) or t[m.end():].startswith(' sq ft') and len(m[0]) == 4) for m in re.finditer(r'\d{4,}', t)):
                faults.append(f'change {n}: {k} holds digits that read like a position')
            # the page puts these words straight into its card
            elif re.search('[<>&]', t): faults.append(f'change {n}: {k} holds <, > or &')
        r = c['r']
        if not (isinstance(r, list) and len(r) >= 5 and r[0] == r[-1] and all(isinstance(p, list) and len(p) == 2 and all(num(v) for v in p) and 0 <= p[0] <= FRAME[0] and 0 <= p[1] <= FRAME[1] for p in r)):
            faults.append(f'change {n}: outline must be a closed ring of at least four x, y points inside the map')
    return faults


def ground_changes():
    """The places where the ground changed.  Small, so it is packed whole."""
    g = load('ground-changes.json')
    faults = ground_faults(g)
    if faults: raise SystemExit('ground-changes.json:\n  ' + '\n  '.join(faults))
    return g


def wider(order):
    """The land around the map's edge:  how far each photo of its own reaches past it (meters west, east, north, south), and which photo a date borrows where it has none.  The pictures stay on the server."""
    w = load('wider-photos.json')
    own, near = w.get('own'), w.get('near')
    if not isinstance(own, dict) or not isinstance(near, dict): raise SystemExit('wider-photos.json: "own" and "near" must be lists by date')
    for k, m in own.items():
        if k not in order or not isinstance(m, list) or len(m) != 4 or any(not isinstance(v, int) or isinstance(v, bool) or not 0 < v <= 1000 for v in m):
            raise SystemExit(f'wider-photos.json own {k}: a photo date needs four whole numbers of meters, 1 to 1000')
    for k, v in near.items():
        if k not in order or v not in own or k == v: raise SystemExit(f'wider-photos.json near {k}: must name another date that has its own')
    return {'own': own, 'near': near}


def tree_heights(h, count, dates):
    """The canopy height around each dot, one byte per dot in id order:  feet divided by 5, 0 where there is no reading.  The file is copied as it is.  Returns the SHA-256 of its heights, so the page can refuse any other file."""
    feet = base64.b64decode(h.get('feet5', ''), validate=True)
    if len(feet) != count: raise SystemExit(f'tree-heights.json: {len(feet)} heights for {count} dots')
    if max(feet) > 40: raise SystemExit('tree-heights.json: a height over 200 ft')
    if h.get('date') != next(iter(dates), None): raise SystemExit('tree-heights.json: "date" must be the newest date of canopy.json, because the card gives it beside the December 2026 dots')
    return hashlib.sha256(feet).hexdigest()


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
    live = [[(float(r['x']), float(r['y'])) for r in trees if r['tract'] == i and r['kind'] == 'live'] for i in range(6)]
    wrong = pine_acre_faults(m['figures'], m['text']['pine_acres'], live, lambda k: gray_rows((HERE / 'older' / f'{k}.png').read_bytes())) + range_faults(m['figures'])
    if wrong: raise SystemExit('map.json estimates do not hang together:\n  ' + '\n  '.join(wrong))
    cl = load('clusters.json')
    faults = cluster_faults(trees, cl)
    if faults: raise SystemExit('clusters.json does not match the dots:\n  ' + '\n  '.join(faults[:12]) + (f'\n  and {len(faults) - 12} more' if len(faults) > 12 else ''))
    spots = [{'n': c['number'], 'd': c['likely'] + c['possible_inside'], 'j': c['read_jan2022'], 'l': c['live_within_50ft'], 'a': c['acres'], 't': c['tract'], 'x': c['x'], 'y': c['y'],
              'la': round(a[0] + a[1] * c['x'] + a[2] * c['y'], 6), 'lo': round(a[3] + a[4] * c['x'] + a[5] * c['y'], 6),
              'r': c['outline'], 'w': c['not_green_jan2022'], 'q': c['may_hold_hardwoods'], 'k': c['likely']} for c in cl]
    high = canopy(m['order'], [t.get('ac') for t in m['figures']['tracts']])
    tall = tree_heights(load('tree-heights.json'), len(trees), high['d'] if high else ())
    return {
        'x': b16([tenth(r['x']) for r in trees]), 'y': b16([tenth(r['y']) for r in trees]), 'r': b8([tenth(r['radius']) for r in trees]),
        'k': b8([KIND.index(r['kind']) for r in trees]), 't': b8([r['tract'] for r in trees]), 's': b16([int(r['cluster'] or 0) for r in trees]),
        'g': b8([JAN.index(r['jan2022']) for r in trees]), 'f': b8([FEB.index(r['feb2026']) for r in trees]), 'j': '', **marks,
        'photos': list(photos), 'aff': a, 'tn': m['tract_names'], 'updated': m['updated'], 'order': m['order'], 'facts': m['figures'], 'txt': m['text'],
        'tracts': [{'n': t['name'], 'x': t['x'], 'y': t['y'], 'r': t['outline']} for t in load('tracts.json')], 'spots': spots,
        'cells': {'x': b16([int(r['x']) for r in sq]), 'y': b16([int(r['y']) for r in sq]), 'l': b8([int(r['live']) for r in sq]), 'size': m['frame']['square']},
        'hw': {**m['hardwood'], 'd': base64.b64encode((HERE / 'hardwood.png').read_bytes()).decode()},
        'old': m['older_photos'], 'sharp': m['sharper_photos'], 'areas': m['older_areas'], 'singles': m['single_trees'], 'surv': m['survival'], 'sv2': m['survival_2019'], 'car': rings(), 'fb': load('feb-blur-green.json'), 'canopy': high, 'tall': tall, 'wide': wider(m['order']), 'changes': ground_changes(),
    }


def stage(out, photos=()):
    """Writes a release folder:  the page's data with its build, the download tables of that same packed object in exports/, and the older areas, dots and rings."""
    out = pathlib.Path(out)
    p = pack(photos)
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / 'tools'))
    import exports
    # The page shows the download tables only while exports/index.json names this build, and the exports tool writes them from this same object.
    p['build'] = exports.build(p)
    (out / 'areas').mkdir(parents=True, exist_ok=True)
    (out / 'farm-data.js').write_text('window.FARM_DATA=' + json.dumps(p, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    exports.write(out, p)
    for p_ in (HERE / 'older').glob('*.png'): shutil.copy(p_, out / 'areas' / p_.name)
    for n in ('survival.json', 'survival-2019.json', 'tree-heights.json'): shutil.copy(HERE / n, out / n)
    (out / 'dots').mkdir(exist_ok=True)
    for p_ in (HERE / 'dots').glob('*.json'): shutil.copy(p_, out / 'dots' / p_.name)
    (out / 'carried').mkdir(exist_ok=True)
    for p_ in (HERE / 'carried').glob('*.json'): shutil.copy(p_, out / 'carried' / p_.name)
    return p


if __name__ == '__main__':
    if sys.argv[1:] == ['--selftest']: sys.exit(selftest())
    photos = json.loads(pathlib.Path(sys.argv[2]).read_text(encoding='utf-8')) if len(sys.argv) > 2 else []
    stage(sys.argv[1], photos)
