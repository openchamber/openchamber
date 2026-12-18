async function openView() {
  const grouped = document.querySelector('meta[name="nsh-group-view"]');
  if (grouped) {
    if (!/^nsh-[a-f0-9]{32}\.localhost$/.test(location.hostname)) throw Error("Unexpected view origin");
    const worker = new URL("/view-events.js", location.href);
    for (const field of ["generation", "version"]) {
      worker.searchParams.set(field, document.querySelector(`meta[name="nsh-view-${field}"]`).content);
    }
    const registry = navigator.serviceWorker;
    await registry.register(worker.href, {updateViaCache: "none"});
    await new Promise((resolve, reject) => {
      const timeout = AbortSignal.timeout(10000);
      const check = () => {
        if (registry.controller?.scriptURL !== worker.href) return;
        registry.removeEventListener("controllerchange", check);
        resolve();
      };
      timeout.addEventListener("abort", () => {
        registry.removeEventListener("controllerchange", check);
        reject(timeout.reason);
      }, {once: true});
      registry.addEventListener("controllerchange", check);
      check();
    });
  }
  let html = JSON.parse(document.getElementById("lab-page").textContent);
  if (grouped) {
    html = html.replace("<head>", '<head><meta name="nsh-group-view">')
      .replace("</head>", '<script defer src="/__lab/group-client.js"></script></head>');
  }
  document.open();
  document.write(html);
  document.close();
}

openView().catch(error => {
  console.error("Lab view bootstrap failed", error);
  document.body.textContent = "Could not connect to the lab view. Reload to retry.";
});
