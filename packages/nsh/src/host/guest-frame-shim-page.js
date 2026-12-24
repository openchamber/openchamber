export function installGuestShim(window, EventTarget, btoa, atob, channelKey, url, framed) {
  "use strict";
  channelKey = channelKey || "";
  url = url || "";
  const outer = framed ? window.parent : null;
  if ((window.top !== window) !== Boolean(framed) || window.__openchamberGuestFrame || (url && window.location.href !== url))
    return;
  const CTORS = new Map([
    ["Int8Array", Int8Array],
    ["Uint8Array", Uint8Array],
    ["Uint8ClampedArray", Uint8ClampedArray],
    ["Int16Array", Int16Array],
    ["Uint16Array", Uint16Array],
    ["Int32Array", Int32Array],
    ["Uint32Array", Uint32Array],
    ["Float32Array", Float32Array],
    ["Float64Array", Float64Array]
  ]);
  const NativeMessageEvent = window.MessageEvent;
  const NativePort = window.MessagePort || null;
  const bridge = window.nsh;
  const post = bridge?.postMessage.bind(bridge);
  const addListener = EventTarget.prototype.addEventListener;
  const dispatch = EventTarget.prototype.dispatchEvent;
  const ours = new WeakSet();
  const proxies = new WeakMap();
  const ports = Object.create(null);
  let nextPort = 0;
  const portPrefix = "g" + Math.random().toString(36).slice(2, 10) + "-";
  const isText = function(value) {
    return value === String(value);
  };
  const isObject = function(value) {
    return value !== null && value !== undefined && Object(value) === value && !Array.isArray(value);
  };
  const send = function(envelope) {
    if (post)
      post(channelKey + JSON.stringify(envelope));
  };
  const toBase64 = function(bytes) {
    let text = "";
    for (let at = 0; at < bytes.length; at += 32768)
      text += String.fromCharCode.apply(null, Array.from(bytes.subarray(at, at + 32768)));
    return btoa(text);
  };
  const fromBase64 = function(text) {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at++)
      bytes[at] = binary.charCodeAt(at);
    return bytes;
  };
  const encode = function(value) {
    if (value instanceof ArrayBuffer)
      return { $oc: "bytes", type: "ArrayBuffer", base64: toBase64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) {
      const name = value.constructor && value.constructor.name;
      if (!CTORS.has(name))
        return null;
      return { $oc: "bytes", type: name, base64: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    }
    if (Array.isArray(value))
      return value.map(encode);
    if (!isObject(value))
      return value;
    const record = value;
    const out = {};
    Object.keys(record).forEach(function(key) {
      out[key] = encode(record[key]);
    });
    return Object.prototype.hasOwnProperty.call(out, "$oc") ? { $oc: "object", value: out } : out;
  };
  const decode = function(value) {
    if (Array.isArray(value))
      return value.map(decode);
    if (!isObject(value))
      return value;
    if (value.$oc === "bytes") {
      const base64 = value.base64;
      if (!isText(base64))
        return null;
      const bytes = fromBase64(base64);
      if (value.type === "ArrayBuffer")
        return bytes.buffer;
      const type = value.type;
      const Ctor = isText(type) ? CTORS.get(type) : undefined;
      if (!Ctor)
        return null;
      return bytes.byteLength % Ctor.BYTES_PER_ELEMENT ? null : new Ctor(bytes.buffer);
    }
    const wrapped = value.value;
    const source = value.$oc === "object" && isObject(wrapped) ? wrapped : value;
    const out = {};
    Object.keys(source).forEach(function(key) {
      out[key] = decode(source[key]);
    });
    return out;
  };
  const proxyPort = function(id) {
    const listeners = [];
    let queue = [];
    let started = false;
    let closed = false;
    let handler = null;
    const deliver = function(data) {
      const event = new NativeMessageEvent("message", { data });
      if (handler)
        handler.call(proxy, event);
      listeners.slice().forEach(function(listener) {
        if (listener instanceof Function)
          listener.call(proxy, event);
        else if (listener && listener.handleEvent instanceof Function)
          listener.handleEvent(event);
      });
    };
    const flush = function() {
      if (!started)
        return;
      const pending = queue;
      queue = [];
      pending.forEach(deliver);
    };
    const proxy = {
      postMessage: function(message) {
        if (!closed)
          send({ kind: "port", id, data: encode(message) });
      },
      close: function() {
        if (closed)
          return;
        closed = true;
        delete ports[id];
        send({ kind: "port-close", id });
      },
      start: function() {
        started = true;
        flush();
      },
      addEventListener: function(type, listener) {
        if (type === "message" && listener && listeners.indexOf(listener) < 0)
          listeners.push(listener);
      },
      removeEventListener: function(type, listener) {
        const at = listeners.indexOf(listener);
        if (type === "message" && at >= 0)
          listeners.splice(at, 1);
      },
      get onmessage() {
        return handler;
      },
      set onmessage(next) {
        handler = next instanceof Function ? next : null;
        if (handler) {
          started = true;
          flush();
        }
      }
    };
    proxies.set(proxy, id);
    ports[id] = {
      receive: function(data) {
        if (closed)
          return;
        queue.push(data);
        flush();
      },
      close: function() {
        closed = true;
        queue = [];
        delete ports[id];
      }
    };
    return proxy;
  };
  const transferPort = function(port) {
    const known = proxies.get(port);
    if (known)
      return known;
    if (!NativePort || !(port instanceof NativePort))
      return null;
    const native = port;
    nextPort += 1;
    const id = portPrefix + nextPort;
    native.onmessage = function(event) {
      send({ kind: "port", id, data: encode(event.data) });
    };
    ports[id] = {
      receive: function(data) {
        native.postMessage(data);
      },
      close: function() {
        delete ports[id];
        native.close();
      }
    };
    return id;
  };
  const parent = Object.freeze({
    postMessage: function(message, targetOrigin, transfer) {
      const list = Array.isArray(transfer) ? transfer : Array.isArray(targetOrigin) ? targetOrigin : targetOrigin !== undefined && !isText(targetOrigin) && Array.isArray(targetOrigin.transfer) ? targetOrigin.transfer : [];
      const ids = [];
      list.forEach(function(item) {
        const id = transferPort(item);
        if (id)
          ids.push(id);
      });
      send({ kind: "message", data: encode(message), ports: ids });
    }
  });
  try {
    Object.defineProperty(window, "parent", { configurable: false, enumerable: true, get: function() {
      return framed && window.event && window.event.source === outer ? outer : parent;
    } });
  } catch {
    return;
  }
  const parentProperty = Object.getOwnPropertyDescriptor(window, "parent");
  if (!parentProperty || parentProperty.configurable || window.parent !== parent)
    return;
  Object.defineProperty(window, "__openchamberGuestFrame", { value: true });
  window.open = function() {
    return null;
  };
  addListener.call(window, "message", function(event) {
    const text = event.data;
    if (ours.has(event) || !isText(text) || event.source !== outer)
      return;
    if (!framed)
      event.stopImmediatePropagation();
    let envelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObject(envelope))
      return;
    if (framed)
      event.stopImmediatePropagation();
    const id = envelope.id;
    if (envelope.kind === "port" && isText(id)) {
      if (ports[id])
        ports[id].receive(decode(envelope.data));
      return;
    }
    if (envelope.kind === "port-close" && isText(id)) {
      if (ports[id])
        ports[id].close();
      return;
    }
    const listed = envelope.ports;
    if (envelope.kind !== "message" || !Array.isArray(listed))
      return;
    const transferred = listed.filter(function(entry) {
      return isText(entry) && !ports[entry];
    }).map(proxyPort);
    const message = new NativeMessageEvent("message", { data: decode(envelope.data) });
    Object.defineProperty(message, "source", { value: parent });
    Object.defineProperty(message, "ports", { value: Object.freeze(transferred) });
    ours.add(message);
    dispatch.call(window, message);
  }, true);
}
