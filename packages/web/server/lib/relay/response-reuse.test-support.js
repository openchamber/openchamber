export const wrapWithoutCompact = (url) => {
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  const wire = {
    get readyState() { return socket.readyState; },
    get bufferedAmount() { return socket.bufferedAmount; },
    send(data) {
      if (typeof data !== 'string') return socket.send(data);
      const { compact: _compact, ...hello } = JSON.parse(data);
      return socket.send(JSON.stringify(hello));
    },
    close: (code, reason) => socket.close(code, reason),
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  socket.onopen = () => wire.onopen?.();
  socket.onmessage = ({ data }) => wire.onmessage?.({ data });
  socket.onclose = ({ code, reason }) => wire.onclose?.({ code, reason });
  socket.onerror = () => wire.onerror?.();
  return wire;
};
