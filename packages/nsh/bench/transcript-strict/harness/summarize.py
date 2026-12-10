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


output = {'series': str(root), 'valid': [], 'rejected': [], 'summary': {}}
for row in rows:
    label = {'kind': row['kind'], 'pair': row['pair'], 'loads': [row['loadBefore'], row.get('loadMax'), row['loadAfter']], 'freeGiB': round(row['freeKiB'] / 1048576, 1)}
    if row['reason']:
        output['rejected'].append({**label, 'reason': row['reason']})
        continue
    output['valid'].append({**label, 'distance': round(row['scroll']['distance']), 'scroll': round(app_cpu(row, 'scroll'), 2), 'stream': round(app_cpu(row, 'stream'), 2), 'scrollTotal': round(all_app_cpu(row, 'scroll'), 2), 'streamTotal': round(all_app_cpu(row, 'stream'), 2), 'memory': [physical(row, key) for key in ('idleMemory', 'scrollMemory', 'streamMemory')]})
for app in ('NSH', 'Electron'):
    valid = [r for r in output['valid'] if r['kind'] == app]
    output['summary'][app] = {'n': len(valid), **{key: interval([r[key] for r in valid]) for key in ('scroll', 'stream', 'scrollTotal', 'streamTotal', 'distance')}, 'memory': [interval([r['memory'][i] for r in valid]) for i in range(3)]}
print(json.dumps(output, ensure_ascii=False, indent=2))
