'use strict';
const fs = require('node:fs');
const os = require('node:os');

function onlyLoopback(table) {
  const lines = table.split('\n');
  return lines.length === 4 && lines[3] === '' &&
    lines[0].replace(/[ \t]+/g, ' ') === 'Inter-| Receive | Transmit' &&
    lines[1].trim().replace(/[ \t]+/g, ' ') ===
      'face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed' &&
    /^[ \t]*lo:(?:[ \t]+\d+){16}$/.test(lines[2]);
}

function requireLoopback() {
  const outer = process.env.CAPTURE_OUTER_NET;
  const interfaces = os.networkInterfaces();
  if (process.platform !== 'linux' || !/^net:\[\d+\]$/.test(outer || '') ||
      fs.readlinkSync('/proc/self/ns/net') === outer ||
      // Node omits links without addresses, including DOWN tunnel interfaces.
      !onlyLoopback(fs.readFileSync('/proc/self/net/dev', 'utf8')) ||
      !interfaces.lo?.some(entry => entry.address === '127.0.0.1') ||
      Object.keys(interfaces).some(name => name !== 'lo') ||
      !/^CapEff:\s+0+$/m.test(fs.readFileSync('/proc/self/status', 'utf8'))) {
    throw Error('Start capture with ./lab in a private loopback network namespace');
  }
}

module.exports = {requireLoopback, onlyLoopback};
