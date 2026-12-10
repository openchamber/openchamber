import json
import pathlib
import re
import statistics
import sys

root = pathlib.Path(sys.argv[1])
rows = json.loads((root / 'results.json').read_text())


def footprint(m):
    n, unit = re.match(r'([\d.]+)\s*([A-Z]+)', m).groups()
    return float(n) * {'KB': 0.001, 'MB': 1, 'GB': 1000}[unit]


def app_cpu(row, stage):
    cpu = row[stage]['cpu']
    if row['kind'] == 'NSH':
        return cpu['main']
    return sum(value for key, value in cpu.items() if key.startswith('renderer:') and value is not None)


def all_app_cpu(row, stage):
    return sum(value for key, value in row[stage]['cpu'].items() if key not in ('windowServer', 'webServer') and value is not None)


def physical(row, key):
    return sum(footprint(value) for value in row[key].values() if value)


def interval(values):
    return [round(value, 2) for value in (statistics.median(values), min(values), max(values))] if values else None


output = {'series': str(root), 'valid': [], 'rejected': [], 'summary': {}, 'paired': []}
for row in rows:
    label = {'kind': row['kind'], 'pair': row['pair'], 'loads': [row['loadBefore'], row.get('loadMax'), row['loadAfter']], 'freeGiB': round(row['freeKiB'] / 1048576, 1)}
    if row['reason']:
        output['rejected'].append({**label, 'reason': row['reason']})
        continue
    output['valid'].append({
        **label,
        'distance': row['scroll']['distance'],
        'scroll': app_cpu(row, 'scroll'),
        'stream': app_cpu(row, 'stream'),
        'scrollTotal': all_app_cpu(row, 'scroll'),
        'streamTotal': all_app_cpu(row, 'stream'),
        'scrollWindowServer': row['scroll']['cpu']['windowServer'],
        'streamWindowServer': row['stream']['cpu']['windowServer'],
        'clientTextCharacters': row['stream']['clientTextCharacters'],
        'memory': [physical(row, key) for key in ('idleMemory', 'scrollMemory', 'streamMemory')],
    })
for pair in sorted({row['pair'] for row in output['valid']}):
    samples = [row for row in output['valid'] if row['pair'] == pair]
    expected_order = ['NSH', 'Electron'] if pair % 2 else ['Electron', 'NSH']
    if [row['kind'] for row in samples] != expected_order:
        raise ValueError(f'Pair {pair} has duplicate, incomplete, or out-of-order accepted samples')
    by_kind = {row['kind']: row for row in samples}
    native, electron = by_kind['NSH'], by_kind['Electron']
    output['paired'].append({
        'pair': pair,
        'distanceGap': abs(native['distance'] - electron['distance']),
        'scrollWindowServerDelta': native['scrollWindowServer'] - electron['scrollWindowServer'],
        'scrollFootprintDelta': native['memory'][1] - electron['memory'][1],
    })
for app in ('NSH', 'Electron'):
    valid = [r for r in output['valid'] if r['kind'] == app]
    metrics = ('scroll', 'stream', 'scrollTotal', 'streamTotal', 'scrollWindowServer', 'streamWindowServer', 'distance')
    output['summary'][app] = {
        'n': len(valid),
        **{key: interval([r[key] for r in valid]) for key in metrics},
        'memory': [interval([r['memory'][i] for r in valid]) for i in range(3)],
    }
output['pairedSummary'] = {
    key: interval([row[key] for row in output['paired']])
    for key in ('distanceGap', 'scrollWindowServerDelta', 'scrollFootprintDelta')
}
print(json.dumps(output, ensure_ascii=False, indent=2))
