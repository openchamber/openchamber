import { readJson, type Json } from './json.ts';

export const calm = (text: string) => text
  .replaceAll(/<!doctype html>[\s\S]*<pre>(.*)<\/pre>[\s\S]*/gi, 'error page: $1').replaceAll(/<!doctype html>[\s\S]*/gi, '<page>')
  .replaceAll(/(oc_ui_session_\d+|oc_ui_session|oc_tunnel_session)=[^;]{8,}/g, '$1=<session>').replaceAll(/(Expires|expires)=[^;]+GMT/g, 'Expires=<date>')
  .replaceAll(/oc_client_(?!desktop_local)[\w-]{20,}/g, '<device key>').replaceAll(/oc_url_[\w-]+/g, '<url token>').replaceAll(/connect\?t=[\w-]+/g, 'connect?t=<token>')
  .replaceAll(/"publicKey":"[\w-]{80,}"/g, '"publicKey":"<random>"').replaceAll(/sha256:[0-9a-f]{50,}/g, 'sha256:<hash>').replaceAll(/"signature":"[\w-]{80,}"/g, '"signature":"<random>"').replaceAll(/skills-scan-\w+/g, 'skills-scan-<random>').replaceAll(/("--port",")\d+"/g, '$1<port>"')
  .replaceAll("; if the root CA is installed locally, try running Node.js with --use-system-ca", "").replaceAll(/write EPROTO [0-9A-F]+:error:[^"]*:(wrong version number):[^"]*/g, "write EPROTO $1")
  .replaceAll(/Command failed: git (-C \S+ )?clone (--bare )?--depth 1 (--no-checkout )?(\S+) \S+openchamber-skills-scan-<random>(\/own)?/g, 'Command failed: git clone $4').replaceAll(/Cloning into (bare repository )?'[^']*openchamber-skills-scan-<random>(\/own)?'/g, 'Cloning into <folder>')
  .replaceAll(/"state":"(re)?connecting"/g, '"state":"connecting"')
  .replaceAll(/pair_(?!invented)[0-9a-f]{24}/g, 'pair_<id>')
  .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<iso>').replaceAll(/\b1[789]\d{11}\b/g, '0')
  .replaceAll(/"(id|clientId|pairingId|secret|fingerprint|requestId|challenge|tunnelId|sessionId|token|instanceId)":"(?!client-|pair_invented|ses_)[^"]{9,}"/g, '"$1":"<random>"')
  .replaceAll(/"replacedClientIds":\["[0-9a-f]{24}"\]/g, '"replacedClientIds":["<id>"]')
  .replaceAll(/"(cpuLoad|memoryAvailable|memoryTotal|diskFree|pid|openCodePort|uptime|uptimeMs|expiresInMs|remainingMs|port|startedAt|checkedAt|updatedAt|ms|at)":[\d.]+/g, '"$1":0');
const order = (value: Json): Json => (Array.isArray(value) ? value.map(order)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, order(item)])) : value);
export const sorted = (text: string): Json => { try { return order(readJson(text)); } catch { return text; } };
