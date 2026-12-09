import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePluginRegistrySpecs } from './pluginRegistrySpecs';

const specsOf = (query: string) => parsePluginRegistrySpecs(new URL(`http://localhost/api/config/plugins/registry${query}`));

describe('parsePluginRegistrySpecs', () => {
    test('keeps every repeated spec, so a path may contain a comma', () => {
        // The shared UI switched to one `spec` per value for this case: the
        // comma-joined form split a path like `/plugins/a, b` in two.
        assert.deepEqual(
            specsOf('?spec=%2Fplugins%2Fa%2C%20b&spec=..%2Fplugins%2Fmemory'),
            ['/plugins/a, b', '../plugins/memory'],
        );
    });

    test('reads the legacy comma-joined form when no spec is present', () => {
        // Other callers, and an older shared UI, still send this one.
        assert.deepEqual(specsOf('?specs=%40scope%2Fpkg%2C..%2Fplugins%2Fmemory'), ['@scope/pkg', '../plugins/memory']);
    });

    test('prefers spec over specs when a caller sends both', () => {
        assert.deepEqual(specsOf('?spec=%2Fplugins%2Fone&specs=%2Fplugins%2Ftwo'), ['/plugins/one']);
    });

    test('answers an empty list when the request names no plugin', () => {
        assert.deepEqual(specsOf(''), []);
        assert.deepEqual(specsOf('?specs='), []);
    });
});
