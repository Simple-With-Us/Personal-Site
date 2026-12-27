#!/usr/bin/env python3
"""Checks a canopy height picture before it is put on the server beside the map's photos.

    python3 farm/tools/canopy_heights.py check PICTURE.png [--date ID] [--tol ACRES]
    python3 farm/tools/canopy_heights.py --selftest

A picture is 2016 by 1880 pixels, one for each meter of the map's frame (x east, y south).  Every pixel is a gray whose value is 25 times its range number.  The map reads each pixel and refuses the whole picture when one is off.

    0  no tested height     1  under 3 ft      2  3 to 8 ft      3  8 to 15 ft     4  15 to 30 ft
    5  30 to 45 ft          6  45 to 60 ft     7  60 to 75 ft    8  over 75 ft

check says what is wrong with a picture, or prints the acres of each range in each tract the way the picture itself reads.  A tract the date lists in `unfigured` has heights in the picture but no figures on the page, so only that is checked.  With --date it also compares those acres with the ranges in farm/data/canopy.json for that date, and exits 1 when one is off by more than --tol acres (1.0), because then the picture and the page would tell different stories.

Needs Pillow and numpy.  Nothing here writes to the repository or to the server.
"""
import argparse, json, pathlib, sys

try:
    import numpy as np
    from PIL import Image
except ImportError:
    raise SystemExit('canopy_heights.py needs Pillow and numpy:  pip install pillow numpy')

DATA = pathlib.Path(__file__).resolve().parent.parent / 'data'
W, H, STEP, TOPS = 2016, 1880, 25, 8               # the frame, the gray step and the top range number
M2ACRE = 0.000247105                                # square meters in an acre, inverted
LABEL = ['no tested height', 'under 3 ft', '3 to 8 ft', '8 to 15 ft', '15 to 30 ft', '30 to 45 ft', '45 to 60 ft', '60 to 75 ft', 'over 75 ft']


def classes(path):
    """The range number of every pixel, or None and a list of what is wrong with the picture."""
    try:
        with Image.open(path) as im:
            if im.size != (W, H):
                return None, [f'{im.size[0]} by {im.size[1]} pixels, not {W} by {H}']
            a = np.asarray(im.convert('RGBA'))
    except Exception as e:                                     # a missing file or one that is not a picture
        return None, [f'not a picture that can be read ({type(e).__name__})']
    r = a[..., 0].astype(np.int16)
    bad = []
    if np.any(a[..., 3] != 255):
        bad.append('some pixels are not fully opaque')
    off = np.flatnonzero((r != a[..., 1]) | (r != a[..., 2]))
    if off.size:
        k = int(off[0])
        bad.append(f'{off.size} pixels are not gray, the first at x {k % W}, y {k // W}')
    n = np.rint(r / STEP).astype(np.int16)
    wrong = np.flatnonzero((np.abs(r - n * STEP) > 3) | (n > TOPS))
    if wrong.size:
        k = int(wrong[0])
        bad.append(f'{wrong.size} pixels are not a gray of 25 times a number from 0 to {TOPS}, the first at x {k % W}, y {k // W} with value {int(r[k // W, k % W])}')
    return (None, bad) if bad else (n, [])


def tract_mask(ring):
    """Which pixels have their center inside one outline of the frame, in meters."""
    m = np.zeros((H, W), dtype=bool)
    for y in range(H):
        yc, xs = y + .5, []
        for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
            if (y0 <= yc < y1) or (y1 <= yc < y0):
                xs.append(x0 + (yc - y0) * (x1 - x0) / (y1 - y0))
        xs.sort()
        for a, b in zip(xs[0::2], xs[1::2]):
            if b > a:
                m[y, max(0, int(a - .5) + 1):min(W, int(b - .5) + 1)] = True
    return m


def acres(cls, ring):
    """The acres of each range inside one outline, as the picture reads them."""
    k = cls[tract_mask(ring)]
    return [round(float(c) * M2ACRE, 1) for c in np.bincount(k, minlength=TOPS + 1)]


def compare(found, row, tol):
    """How the picture's ranges differ from one tract's row in canopy.json.  The ground with no tested height counts too:  the page takes it as the acres the row leaves unmeasured."""
    none = row['acres'] * (1 - row['covered'])
    out = [f'{LABEL[0]}: picture {found[0]} acres, page {none:.1f} acres'] if abs(found[0] - none) > tol else []
    return out + [f'{LABEL[c + 1]}: picture {a} acres, page {b} acres' for c, (a, b) in enumerate(zip(found[1:], row['ranges'])) if abs(a - b) > tol]


def check(path, date=None, tol=1.0):
    cls, bad = classes(path)
    if bad:
        print(f'{path.name}: refused')
        for b in bad:
            print(f'  {b}')
        return 1
    used = np.bincount(cls.ravel(), minlength=TOPS + 1)
    print(f'{path.name}: {W} by {H}, range numbers {int(np.flatnonzero(used)[0])} to {int(np.flatnonzero(used)[-1])}, fine')
    wrong = 0
    # Check the stored acreages against the same sampling footprints used
    # to produce them.  The county display lines have a different alignment.
    for i, t in enumerate(json.loads((DATA / 'canopy-footprints.json').read_text(encoding='utf-8'))):
        a = acres(cls, t['outline'][0])
        measured = sum(a[1:])
        print(f'  tract {i + 1}: {measured:.1f} measured acres, {a[0]:.1f} with no tested height')
        if date is None:
            continue
        row = date['tracts'].get(str(i + 1))
        if not row:
            # a tract the date lists as unfigured has heights in its picture but no figures on the page
            if str(i + 1) in date.get('unfigured', []) and measured >= .5:
                print(f'    canopy.json gives no figures for tract {i + 1} on this date, as it says')
            elif str(i + 1) in date.get('unfigured', []):
                print(f'    but the picture has no heights in tract {i + 1}, and canopy.json lists it as unfigured'); wrong += 1
            elif measured >= .5:
                print(f'    but canopy.json has no heights for tract {i + 1} on this date'); wrong += 1
            continue
        for line in compare(a, row, tol):
            print(f'    differs from canopy.json: {line}'); wrong += 1
    return 1 if wrong else 0


def selftest():
    import tempfile
    n, bad = 0, []

    def ok(name, cond):
        nonlocal n
        n += 1
        if not cond:
            bad.append(name)
    # a square outline in the middle of the frame, and a picture that is all one range inside it
    ring = [[800, 700], [1200, 700], [1200, 1000], [800, 1000]]
    area = 400 * 300 * M2ACRE
    cls = np.zeros((H, W), dtype=np.uint8)
    cls[700:1000, 800:1200] = 4
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        good = tmp / 'good.png'
        Image.fromarray(cls * STEP).save(good)                    # the picture holds the grays, not the numbers
        got, wrong = classes(good)
        ok('a gray picture of the frame is read', got is not None and not wrong and int(got[800, 900]) == 4 and int(got[0, 0]) == 0)
        a = acres(got, ring)
        ok('every pixel with its center inside an outline is counted', int(tract_mask(ring).sum()) == 120000)
        ok('acres inside an outline are counted', abs(a[4] - area) < .05 and a[0] == 0 and sum(a) == round(120000 * M2ACRE, 1), )
        rgb = tmp / 'rgb.png'
        Image.fromarray(np.stack([cls * STEP] * 3, axis=-1)).save(rgb)
        ok('a color picture of grays is read', classes(rgb)[0] is not None)
        pal = tmp / 'palette.png'
        im = Image.new('P', (W, H))
        im.putpalette([v for c in range(256) for v in (min(c * STEP, 255),) * 3])
        im.putdata(cls.ravel().tolist())
        im.save(pal)
        ok('a palette picture of grays is read', classes(pal)[0] is not None)
        near = tmp / 'near.png'
        Image.fromarray(np.where(cls == 4, 4 * STEP + 2, 0).astype(np.uint8)).save(near)
        ok('a gray within 3 of its step is read as that range', classes(near)[0] is not None and int(classes(near)[0][800, 900]) == 4)
        for name, arr, size in [('wrong size', np.zeros((H + 1, W), dtype=np.uint8), None), ('a value between steps', np.where(cls == 4, 12, 0).astype(np.uint8), None),
                                ('a range number over 8', np.where(cls == 4, 225, 0).astype(np.uint8), None), ('a color that is not gray', np.stack([cls * STEP, cls * STEP, np.zeros_like(cls)], axis=-1), None)]:
            p = tmp / (name.replace(' ', '-') + '.png')
            Image.fromarray(arr).save(p)
            ok(name + ' is refused', classes(p)[0] is None)
        p = tmp / 'small.png'
        Image.fromarray(np.zeros((100, 100), dtype=np.uint8)).save(p)
        ok('a picture of another size is refused', classes(p)[0] is None)
    row = {'acres': 12.0, 'covered': 1.0, 'ranges': [10.0, 0, 0, 0, 0, 0, 0, 0]}
    ok('ranges within the tolerance match', compare([0, 10.4, 0, 0, 0, 0, 0, 0, 0], row, 1.0) == [])
    ok('ground with no tested height is compared too', compare([2.0, 10.0, 0, 0, 0, 0, 0, 0, 0], row, 1.0) == ['no tested height: picture 2.0 acres, page 0.0 acres'])
    ok('a partly measured tract matches on its unmeasured ground', compare([9.6, 90.0, 0, 0, 0, 0, 0, 0, 0], {'acres': 100.0, 'covered': 0.9, 'ranges': [90.0, 0, 0, 0, 0, 0, 0, 0]}, 1.0) == [])
    ok('a range off by more than the tolerance is named', compare([0, 10.0, 12.4, 0, 0, 0, 0, 0, 0], row, 1.0) == ['3 to 8 ft: picture 12.4 acres, page 0 acres'])
    print(f'selftest: {n} checks, {len(bad)} failed')
    for b in bad:
        print(f'  failed: {b}')
    return 1 if bad else 0


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='Checks a canopy height picture before it is put on the server.')
    ap.add_argument('command', choices=['check'], nargs='?')
    ap.add_argument('pictures', nargs='*')
    ap.add_argument('--selftest', action='store_true', help='check the checker with made-up pictures and exit')
    ap.add_argument('--date', help='the date id in canopy.json to compare the picture with')
    ap.add_argument('--tol', type=float, default=1.0, help='acres a range may differ before that is an error (1.0)')
    arg = ap.parse_args()
    if arg.selftest:
        sys.exit(selftest())
    if not arg.command or not arg.pictures:
        ap.error('check needs at least one picture')
    date = None
    if arg.date:
        dates = [d for d in json.loads((DATA / 'canopy.json').read_text(encoding='utf-8'))['dates'] if d['id'] == arg.date]
        if not dates:
            raise SystemExit(f'canopy.json has no date {arg.date}')
        date = dates[0]
    sys.exit(max(check(pathlib.Path(p), date, arg.tol) for p in arg.pictures))
