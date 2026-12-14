import { createServer } from "node:http";

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
if (!port || !token) throw new Error("The host did not start the surface fixture");

const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAGAAAAA8CAIAAAAWtijjAAAAdElEQVR4nO3QMQ0AIADAMPRhCZNIwgEfYUeTCVg65tq6NL4fxAMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQE874guajmxkBBkAAAAASUVORK5CYII=",
  "base64",
);

createServer((request, response) => {
  if (request.headers.authorization !== `Bearer ${token}`) {
    response.writeHead(401).end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/health") {
    response.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    return;
  }
  if (url.pathname === "/surface/frame") {
    if (Number(url.searchParams.get("after")) < 1) {
      response.writeHead(200, {
        "content-type": "image/png",
        "x-surface-seq": "1",
        "x-surface-width": "96",
        "x-surface-height": "60",
        "x-surface-title": "Proof frame from guest service",
      }).end(image);
    } else {
      const timer = setTimeout(() => response.writeHead(204).end(), 1000);
      response.on("close", () => clearTimeout(timer));
    }
    return;
  }
  if (url.pathname === "/surface/resize") {
    response.writeHead(200, { "content-type": "application/json" }).end('{"width":96,"height":60}');
    return;
  }
  response.writeHead(204).end();
}).listen(port, "127.0.0.1");
