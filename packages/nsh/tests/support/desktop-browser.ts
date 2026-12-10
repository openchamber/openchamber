import "../../src/host/install";

Reflect.deleteProperty(globalThis, "Capacitor");
Object.defineProperty(window, "__OPENCHAMBER_SURFACE__", {
  value: "desktop",
  configurable: true,
  writable: true,
});
