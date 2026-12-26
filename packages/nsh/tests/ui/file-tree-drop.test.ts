import { signal } from "nsh";
import { beforeEach, expect, open, test } from "nsh/test";

import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { registerFileMentionZone } from "../../src/ui/file-mention-drag";
import { createFileTreeDrop } from "../../src/ui/file-tree-drop";
import { createFileTreeMoveGesture } from "../../src/ui/file-tree-move-gesture";
import { toasterOf } from "../../src/ui/toast";

const settle = async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); };
const file = (filename: string) => ({ filename, mime: "text/plain", bytes: new Uint8Array([1]) });
const dropped = (id: number, name = "a.txt") => ({ files: { id, items: [file(name)], rejected: [] } });

let uploads: string[] = [];
let toasts = 0;
const newToasts = () => Object.keys(toasterOf().contents()).length - toasts;

beforeEach(() => {
  switchRuntimeEndpoint({ apiBaseUrl: "http://first.invalid" });
  uploads = [];
  toasts = Object.keys(toasterOf().contents()).length;
});

const openTree = (directory = signal("/work")) => createFileTreeDrop({
  scope: () => ({ directory: directory(), panelDirectory: directory() }),
  canUpload: () => true,
  isUploading: () => false,
  hasTouchOnlyPointer: () => false,
  confirmMove: () => false,
  movePath: async () => "moved",
  uploadFiles: async (target, files) => { uploads.push(`${target}: ${files.map(({ name }) => name).join()}`); },
  expandPath: () => undefined,
  refreshDirectory: async () => undefined,
  reportMoveFailure: () => undefined,
});

const zoneOver = (drop: ReturnType<typeof openTree>, directory: () => string) => ({
  onReading: ({ id }: { id: number }) => drop.onDropStart(id, directory()),
  onFiles: ({ files }: ReturnType<typeof dropped>) => drop.onDropFiles(directory(), files),
});

test("a drop stops the highlight, holds the tree while it is read, and uploads into its folder", async () => {
  const drop = openTree(), zone = zoneOver(drop, () => "/work/src");
  drop.setDropTarget("/work/src");
  zone.onReading({ id: 1 });
  expect([drop.dropTarget, drop.readingDirectory]).toEqual([null, "/work/src"]);
  zone.onFiles(dropped(1));
  await settle();
  expect([uploads, drop.readingDirectory, newToasts()]).toEqual([["/work/src: a.txt"], null, 0]);
});

test("files read across a switch of the server go to neither server", async () => {
  const drop = openTree(), zone = zoneOver(drop, () => "/work/src");
  zone.onReading({ id: 1 });
  switchRuntimeEndpoint({ apiBaseUrl: "http://second.invalid" });
  zone.onFiles(dropped(1));
  await settle();
  expect([uploads, drop.readingDirectory, newToasts()]).toEqual([[], null, 1]);
});

test("a switch to another server and back does not revive the drop", async () => {
  const drop = openTree(), zone = zoneOver(drop, () => "/work/src");
  zone.onReading({ id: 1 });
  switchRuntimeEndpoint({ apiBaseUrl: "http://second.invalid" });
  switchRuntimeEndpoint({ apiBaseUrl: "http://first.invalid" });
  zone.onFiles(dropped(1));
  await settle();
  expect(uploads).toEqual([]);
});

test("files read across a change of the project are not uploaded", async () => {
  const directory = signal("/work"), drop = openTree(directory), zone = zoneOver(drop, () => directory());
  zone.onReading({ id: 1 });
  directory.set("/other");
  zone.onFiles(dropped(1));
  await settle();
  expect([uploads, newToasts()]).toEqual([[], 1]);
});

test("a second drop is refused while the first is read, and the next one is taken", async () => {
  const drop = openTree(), zone = zoneOver(drop, () => "/work/src"), other = zoneOver(drop, () => "/work");
  zone.onReading({ id: 1 });
  other.onReading({ id: 2 });
  other.onFiles(dropped(2, "second.txt"));
  zone.onFiles(dropped(1, "first.txt"));
  await settle();
  other.onReading({ id: 3 });
  other.onFiles(dropped(3, "third.txt"));
  await settle();
  expect(uploads).toEqual(["/work/src: first.txt", "/work: third.txt"]);
});

test("a tree that goes away, or a read that came to nothing, frees the reservation and says so", () => {
  const drop = openTree();
  drop.onDropStart(1, "/work/src");
  drop.onDropAbandon();
  expect([drop.readingDirectory, newToasts()]).toEqual([null, 1]);
  drop.onDropStart(2, "/work/src");
  drop.onDropFiles("/work/src", { id: 2, items: [], rejected: [], lost: true });
  expect([drop.readingDirectory, newToasts(), uploads]).toEqual([null, 2, []]);
});

test("files dropped on a row are uploaded into its folder although the row is gone before they are read", async () => {
  const app = await open("./file-tree-drop-app.tsx", { platform: "linux", width: 400, height: 400 });
  await app.waitFor("id:row");
  await app.dropFiles("id:row", ["file:///etc/hosts"]);
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("/work/src: hosts ")));
  await app.waitFor("id:row");
  expect(app.texts()).toContain("rows made: 2");
});

const viewAt = (x: number, y: number, width: number, height: number) =>
  ({ measure: async () => ({ pagePosition: { x, y }, bounds: { size: { width, height } } }) });

let shownField = {};
const dragRow = () => {
  const seen: string[] = [];
  shownField = seen;
  const composer = viewAt(0, 0, 100, 100);
  registerFileMentionZone({ view: () => composer, active: () => shownField === seen, setOver: (over) => { seen.push(over ? "over" : "out"); }, drop: (path) => { seen.push(`@${path}`); } });
  const drop = openTree();
  const gesture = createFileTreeMoveGesture({
    get canMove() { return drop.canMove; },
    onMoveDragChange: drop.onMoveDragChange, onMoveDrop: drop.onMoveDrop, moveTargetFor: drop.moveTargetFor, setMoveDropTarget: drop.setMoveDropTarget,
    mentionPath: (path) => path.slice("/work/".length),
  });
  gesture.treeRef(viewAt(200, 0, 100, 100));
  const row = gesture.row({ path: "/work/src/a.txt", type: "file" }, () => viewAt(200, 0, 100, 20));
  row.onResponderGrant();
  return { row, seen };
};
const at = (pageX: number, pageY: number) => ({ pageX, pageY });

test("a row dropped on a message field is mentioned there", async () => {
  const { row, seen } = dragRow();
  await settle();
  row.onResponderMove(at(50, 50));
  expect(seen).toEqual(["over"]);
  row.onResponderRelease(at(50, 50));
  await settle();
  expect(seen).toEqual(["over", "out", "@src/a.txt"]);
});

test("a row dragged over a message field and away, or cancelled there, is not mentioned", async () => {
  const { row, seen } = dragRow();
  await settle();
  row.onResponderMove(at(50, 50));
  row.onResponderMove(at(150, 50));
  expect(seen).toEqual(["over", "out"]);
  row.onResponderMove(at(50, 50));
  row.onResponderTerminate();
  await settle();
  expect(seen).toEqual(["over", "out", "over", "out"]);
});
