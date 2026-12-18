/* This is loaded only by a group view. The endpoint belongs to its pinned origin. */
(() => {
  let edited = false;
  let offered = null;
  let navigating = false;
  let lastInteraction = -Infinity;
  const storageKey = "nsh-group-local-input";
  try {
    edited = sessionStorage.getItem(storageKey) === "yes";
  } catch {
    edited = true;
  }

  const markEdited = () => {
    edited = true;
    try {
      sessionStorage.setItem(storageKey, "yes");
    } catch {
      // The in-memory guard still protects this document.
    }
  };

  const activity = event => {
    if (event.isTrusted) lastInteraction = performance.now();
  };
  for (const kind of ["pointerdown", "keydown", "input", "wheel"]) {
    addEventListener(kind, activity, {capture: true, passive: true});
  }
  addEventListener("beforeinput", markEdited, true);
  addEventListener("input", markEdited, true);
  addEventListener("change", markEdited, true);
  addEventListener("compositionstart", markEdited, true);

  async function check() {
    try {
      const reply = await fetch("/__lab/notify", {
        cache: "no-store",
        mode: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
        headers: document.visibilityState === "visible" && document.hasFocus()
          && performance.now() - lastInteraction < 30000 ? {"X-NSH-View-Active": "1"} : {},
      });
      if (!reply.ok || reply.status === 204) return;
      const { generation, address } = await reply.json();
      if (generation !== String(generation) || !/^[0-9a-f]{32}$/.test(generation)
          || address !== String(address)) return;
      const target = new URL(address);
      if (target.protocol !== "http:" || target.hostname !== `nsh-${generation}.localhost`
          || target.origin === location.origin || target.username || target.password) return;
      if (!edited) {
        location.assign(target.href);
        navigating = true;
        return;
      }
      if (!offered) {
        const panel = document.createElement("aside");
        panel.setAttribute("role", "status");
        panel.style.cssText = "position:fixed;inset:auto 1rem 1rem auto;z-index:2147483647;padding:1rem;background:Canvas;color:CanvasText;border:1px solid ButtonBorder";
        panel.append("A verified version is ready. Your input stays in this tab. ");
        offered = document.createElement("a");
        offered.textContent = "Open the new version";
        offered.target = "_blank";
        offered.rel = "noopener noreferrer";
        panel.append(offered);
        document.body.append(panel);
      }
      offered.href = target.href;
    } catch {
      // A transient disconnect must not change the current document.
    } finally {
      if (!navigating) setTimeout(check, 2000);
    }
  }

  setTimeout(check, 2000);
})();
