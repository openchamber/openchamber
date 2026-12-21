#!/bin/sh
exec node --input-type=module - "${1:-/home/openchamber/.openchamber-container-server}" <<'JS'
import { readFileSync } from 'node:fs';
import { get } from 'node:http';

try {
    const { address, port, instanceId } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    if (typeof address !== 'string' || !address || !Number.isInteger(port) || port < 1 || port > 65535
        || typeof instanceId !== 'string' || !instanceId) {
        process.exit(1);
    }

    const hostname = address === '0.0.0.0' ? '127.0.0.1' : address === '::' ? '::1' : address;
    const response = await new Promise((resolve, reject) => {
        get({
            hostname,
            port,
            path: '/api/system/info',
            agent: false,
            signal: AbortSignal.timeout(5000),
        }, resolve).on('error', reject);
    });
    if (response.statusCode !== 200) process.exit(1);

    const chunks = await response.setEncoding('utf8').toArray();
    const { runtime, containerInstanceId } = JSON.parse(chunks.join(''));
    process.exitCode = runtime === 'web' && containerInstanceId === instanceId ? 0 : 1;
} catch {
    process.exitCode = 1;
}
JS
