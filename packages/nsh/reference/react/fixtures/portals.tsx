import * as React from "react";

export function PortalsInFixture() {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child === fixture || child.tagName === "SCRIPT") continue;
        if (child.querySelector("[data-testid]")) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
