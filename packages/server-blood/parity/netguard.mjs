// Answers every DNS question with NXDOMAIN and writes the asked name to the log.
// Inside a stand's private network there is no other resolver; an address outside its world fails at once and is named.
import dgram from 'node:dgram';
import fs from 'node:fs';

const [log, address = '127.53.0.1'] = process.argv.slice(2);
if (!log) process.exit(2);
const server = dgram.createSocket('udp4');
server.on('message', (message, rinfo) => {
  try {
    let at = 12;
    const labels = [];
    while (at < message.length) {
      const len = message[at];
      if (!len) break;
      if (len & 0xc0) break;
      labels.push(message.subarray(at + 1, at + 1 + len).toString('latin1'));
      at += 1 + len;
    }
    const name = labels.join('.').toLowerCase() || '?';
    // Names under .invalid exist nowhere, and a scene that needs such a name asks for one.
    if (!name.endsWith('.invalid')) fs.appendFileSync(log, `${name}\n`);
    const end = message.indexOf(0, 12) + 5;
    if (end < 17 || end > message.length) return;
    const question = message.subarray(12, end);
    const reply = Buffer.alloc(12 + question.length);
    message.copy(reply, 0, 0, 12);
    reply[2] = 0x81;
    reply[3] = 0x83;
    reply.writeUInt16BE(1, 4);
    reply.writeUInt16BE(0, 6);
    reply.writeUInt16BE(0, 8);
    reply.writeUInt16BE(0, 10);
    question.copy(reply, 12);
    server.send(reply, rinfo.port, rinfo.address);
  } catch { /* malformed question: drop, the client times out briefly */ }
});
server.bind(53, address);
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
