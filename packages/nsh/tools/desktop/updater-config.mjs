import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCTION_FEED = "https://downloads.openchamber.dev/desktop-nsh";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifestPath = path.join(packageDir, "nsh.json");

export function updaterBlock({ feed, publicKey, canary = true }) {
  const base = feed.replace(/\/+$/, "");
  const key = publicKey.trim();
  if (Buffer.from(key, "base64").length !== 32) throw new Error("the updater's public key is not a base64 Ed25519 key (nsh keygen's .pub)");
  const block = { url: `${base}/stable/latest.json`, publicKey: key };
  if (canary) block.channels = { canary: `${base}/canary/latest.json` };
  return block;
}

export function writeUpdaterConfig(options, file = manifestPath) {
  const original = readFileSync(file, "utf8");
  const manifest = JSON.parse(original);
  manifest.updater = updaterBlock(options);
  if (options.version) manifest.version = options.version;
  if (options.build) manifest.build = options.build;
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  return () => writeFileSync(file, original);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const publicKey = process.env.OPENCHAMBER_NSH_UPDATER_PUBLIC_KEY;
  if (!publicKey) {
    console.error("OPENCHAMBER_NSH_UPDATER_PUBLIC_KEY is required: the release key's .pub (nsh keygen)");
    process.exit(1);
  }
  const feed = process.env.OPENCHAMBER_NSH_UPDATER_FEED || PRODUCTION_FEED;
  writeUpdaterConfig({ feed, publicKey });
  console.log(`nsh.json updater: ${feed}/stable/latest.json, canary ${feed}/canary/latest.json`);
}
