import { connectHost, HostRequestError } from "@openchamber/sdk";

const status = document.getElementById("status");
const parent = window.parent;
const parentProperty = Object.getOwnPropertyDescriptor(window, "parent");
if (!window.__openchamberGuestFrame || parent === window || parentProperty?.configurable !== false) {
  status.textContent = "The native guest parent is not locked";
  throw new Error(status.textContent);
}

const host = connectHost({ requestTimeoutMs: 5000 });
let ready = false;
host.onReady(() => {
  if (ready) return;
  ready = true;
  status.textContent = "SDK ready";
  void checkTracker();
});

async function checkTracker() {
  try {
    await host.tracker.filters();
    status.textContent = "Unexpected tracker access";
  } catch (error) {
    if (!(error instanceof HostRequestError) || error.code !== "NOT_GRANTED") {
      status.textContent = "Tracker did not return the expected host reply";
      return;
    }
    status.textContent = "Tracker request returned NOT_GRANTED";
    await host.toast({ kind: "success", message: "NSH guest proof: SDK ready, tracker NOT_GRANTED", persistent: true });
  }
}
