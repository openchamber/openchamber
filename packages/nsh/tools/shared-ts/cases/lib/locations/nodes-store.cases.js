import { expect, test } from "bun:test";
import { applyNodeMarks, nodeMarkOf, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";

test("subscribe to accepted machine marks; an absent snapshot preserves the last machine", () => {
  const id = "abcdef123456";
  const directory = `/nodes/${id}/work`;
  let updates = 0;
  const stop = useNodesStore.subscribe(() => { updates += 1; });
  try {
    applyNodeMarks(parseNodeMarks([{ id, name: "Build", state: "complete", reach: "online" }]));
    applyNodeMarks(parseNodeMarks(undefined));
    expect(nodeMarkOf(useNodesStore.getState().nodes, directory)?.name).toBe("Build");
    applyNodeMarks([]);
    expect(nodeMarkOf(useNodesStore.getState().nodes, directory) == null).toBe(true);
    expect(updates).toBe(2);
  } finally {
    stop();
  }
});
