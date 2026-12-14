import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const acceptKey = (key) => createHash('sha1').update(`${key}${GUID}`).digest('base64');

const frame = (opcode, payload) => {
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '');
  const length = bytes.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, bytes]);
};

const createConnection = (socket, request, onClosed) => {
  let buffer = Buffer.alloc(0);
  const messageListeners = new Set();
  const closeListeners = new Set();
  let closed = false;

  const notifyClose = () => {
    if (closed) return;
    closed = true;
    for (const listener of closeListeners) listener();
    onClosed?.();
  };

  const write = (opcode, payload) => {
    if (socket.destroyed) return;
    socket.write(frame(opcode, payload));
  };

  const parse = () => {
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLength = masked ? 4 : 0;
      if (buffer.length < offset + maskLength + length) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskLength;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      if (mask) {
        for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
      }
      buffer = buffer.subarray(offset + length);
      if (opcode === 0x8) {
        write(0x8, payload);
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        write(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x2) {
        for (const listener of messageListeners) listener({ data: payload, binary: opcode === 0x2 });
      }
    }
  };

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    parse();
  });
  socket.on('close', notifyClose);
  socket.on('error', notifyClose);

  return {
    request,
    send(data, binary = false) {
      write(binary ? 0x2 : 0x1, data);
    },
    onMessage(listener) {
      messageListeners.add(listener);
    },
    onClose(listener) {
      closeListeners.add(listener);
      if (closed) listener();
    },
    close(code = 1000, reason = '') {
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
      payload.writeUInt16BE(code, 0);
      payload.write(reason, 2);
      write(0x8, payload);
      socket.end();
    },
    terminate() {
      socket.destroy();
    },
  };
};

export const attachWebSocketFixture = (server, {
  authorize = () => true,
  redirect = () => null,
  onUpgrade = () => {},
  onConnection = () => {},
} = {}) => {
  const connections = new Set();
  const handler = (request, socket, head) => {
    onUpgrade(request);
    socket.on('error', () => {});
    if (!authorize(request)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const location = redirect(request);
    if (location) {
      socket.write(`HTTP/1.1 302 Found\r\nLocation: ${location}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
      return;
    }
    const key = request.headers['sec-websocket-key'];
    if (String(request.headers.upgrade || '').toLowerCase() !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const offered = String(request.headers['sec-websocket-protocol'] || '')
      .split(',').map((entry) => entry.trim()).filter(Boolean);
    const lines = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
    ];
    if (offered.length > 0) lines.push(`Sec-WebSocket-Protocol: ${offered[0]}`);
    socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    const connection = createConnection(socket, request, () => connections.delete(connection));
    connections.add(connection);
    onConnection(connection, request);
    if (head?.length) socket.emit('data', head);
  };
  server.on('upgrade', handler);
  return {
    connections,
    stop: () => {
      server.off('upgrade', handler);
      for (const connection of connections) connection.terminate();
      connections.clear();
    },
  };
};
