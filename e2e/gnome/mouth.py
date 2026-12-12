"""Measure the tool surface in the isolated compositor's stage coordinates."""
import json
import math
import pathlib
import statistics
import sys

work, theme = pathlib.Path(sys.argv[1]), sys.argv[2]
target = [int(n) for n in sys.argv[3].split(',')]

def read(name):
    return json.loads((work / f'{theme}-{name}.json').read_text())

home = read('home')
shown = read('open-home')
assert home['theme'] == theme and not home['disabled']
assert abs(home['x'] - shown['x']) < 2 and abs(home['y'] - shown['y']) < 7
assert home['width'] == shown['width'] and shown['disabled'] and shown['theme'] == theme
origin_x, origin_y = read('origin')
mouth = (origin_x + shown['x'], origin_y + shown['y'])
for name in ['open', 'close']:
    frames = read(name)
    if name == 'close':
        expected = read('source')
        assert expected == target + [620, 390], expected
        assert max(abs(a-b) for a,b in zip(frames[0][1:],expected)) < 2, frames[0]
        frames = list(reversed(frames))
    x, y, full, height = frames[-1][1:]
    assert full > 0 and height > 0
    # For both the reveal and the contraction, each edge travels between the
    # fixed mouth and its final screen coordinate at the same rate.
    for _, left, top, w, h in frames:
        if not w:
            continue
        t = w / full
        edges = (left, top, left + w, top + h)
        for actual, origin, end in zip(edges, mouth * 2, (x, y, x + full, y + height)):
            assert abs(actual - (origin + (end - origin) * t)) < 2, (name, edges, t)
    assert all(a[3] <= b[3]+1 for a,b in zip(frames,frames[1:])), name
    moving = [f for f in frames if 0 < f[3] < full*.99]
    assert len(moving) >= 4, (name, moving)
    first = moving[0]
    assert math.dist((first[1]+first[3]/2,first[2]+first[4]/2),mouth) < 65, first
    gaps = [abs(b[0]-a[0]) for a,b in zip(moving,moving[1:])]
    print(f'{theme} {name}: {len(moving)} moving samples, median {statistics.median(gaps)} ms, max {max(gaps)} ms',file=sys.stderr)
