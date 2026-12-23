import "../../src/host/install";

import { expect, test } from "nsh/test";

import { toast as appToast } from "@/components/ui";

import { toast } from "../../src/host/sonner";
import { toasterOf } from "../../src/ui/toast";

const contents = () => toasterOf().contents();

test("a sonner toast lands on the native toaster with its text, description and buttons", () => {
  let clicked = 0;
  const id = toast.success("Saved", {
    id: "sonner-shim.saved",
    description: { props: { children: ["Branch ", { props: { children: "main" } }] } },
    action: { label: "Undo", onClick: () => void clicked++ },
  });
  expect(id).toBe("sonner-shim.saved");
  const shown = contents()[id];
  expect(shown.kind).toBe("success");
  expect(shown.title).toBe("Saved");
  expect(shown.description).toBe("Branch main");
  expect(shown.action?.label).toBe("Undo");
  shown.action?.onClick();
  expect(clicked).toBe(1);
  toast.dismiss(id);
});

test("a toast's React content reads as React renders it: inline children side by side, nothing added", () => {
  const id = toast("Pushed", {
    id: "sonner-shim.inline",
    description: { props: { children: ["Pushed ", { props: { children: 3 } }, " commits to ", { props: { children: ["origin", "/", { props: { children: "main" } }] } }, "."] } },
  });
  expect(contents()[id].description).toBe("Pushed 3 commits to origin/main.");
  toast.dismiss(id);
});

test("toast.promise shows loading, then the success text under the same id", async () => {
  const { id, unwrap } = toast.promise(Promise.resolve(3), { loading: "Working", success: (value: number) => `Done ${value}` });
  expect(contents()[id].kind).toBe("loading");
  expect(contents()[id].title).toBe("Working");
  expect(await unwrap()).toBe(3);
  await Promise.resolve();
  expect(contents()[id].kind).toBe("success");
  expect(contents()[id].title).toBe("Done 3");
  toast.dismiss(id);
});

test("an error toast has only the buttons it was given, as sonner draws it, and the Toaster component draws nothing", async () => {
  const id = toast.error("Push failed", { id: "sonner-shim.error" });
  expect(contents()[id].action).toBeUndefined();
  expect(contents()[id].timed).toBe(false);
  const { Toaster } = await import("../../src/host/sonner");
  expect(Toaster()).toBe(null);
  toast.dismiss(id);
});

test("a toast from React's shared modules keeps its countdown ring, and an error its Copy", () => {
  const error = String(appToast.error("Push failed", { id: "sonner-shim.app-error" }));
  expect(contents()[error]).toMatchObject({ timed: true, action: { label: "Copy" } });
  const saved = String(appToast.success("Saved", { id: "sonner-shim.app-saved" }));
  expect(contents()[saved].timed).toBe(true);
  expect(contents()[saved].action).toBeUndefined();
  const held = String(appToast.info("Waiting", { id: "sonner-shim.app-held", duration: Infinity }));
  expect(contents()[held].timed).toBe(false);
  for (const id of [error, saved, held]) toast.dismiss(id);
});

test("getToasts lists the toasts on the native toaster by id, so packages/ui can dismiss a settled one", () => {
  const id = toast("Waiting for you", { id: "page-sonner-shim" });
  expect(toast.getToasts().map((entry: { id: string }) => entry.id)).toContain(id);
  toast.dismiss(id);
});
