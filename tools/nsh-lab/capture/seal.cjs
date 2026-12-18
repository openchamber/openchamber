'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function treeDigest(site = 'site-auto') {
  assert.ok(fs.lstatSync(site).isDirectory(), 'Invalid site root');
  const files = [];
  for (const file of fs.readdirSync(site, {recursive: true}).sort()) {
    const name = path.join(site, file);
    const info = fs.lstatSync(name);
    if (info.isDirectory()) continue;
    assert.ok(info.isFile(), 'Unexpected site entry');
    files.push([file, hash(fs.readFileSync(name))]);
  }
  return hash(JSON.stringify(files));
}

function verifySite(site, automatic) {
  if (automatic) {
    const digest = treeDigest(site);
    assert.equal(digest, '803d78a2eb51898895ff2e4a6e52835a090f6a3669755a923119c51833f5adbe', 'Unsealed automatic React site');
    return digest;
  }
  assert.ok(fs.lstatSync(site).isDirectory(), 'Invalid site root');
  const entry = path.join(site, 'index.html');
  assert.ok(fs.lstatSync(entry).isFile() && !fs.existsSync(path.join(site, 'fonts')), 'Unexpected link or fonts');
  const digest = hash(fs.readFileSync(entry));
  assert.equal(digest, '09be8d8158712860653de8c0009fd3244e4d836184d82cbef16f974118d60c51', 'Unsealed React entry');
  assert.equal(treeDigest(path.join(site, 'assets')), '301cb203365795d2a579a0ed5a435e69f5adbfa30968264dab1cf7bdc92cbf78', 'Unsealed React assets');
  return digest;
}

if (require.main === module) console.log(verifySite('site', process.env.CAPTURE_AUTO === '1'));
module.exports = {treeDigest, verifySite};
