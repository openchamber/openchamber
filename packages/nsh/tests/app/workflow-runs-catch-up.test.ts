import "../../src/host/install";

import { beforeEach, expect, test } from "nsh/test";

import type { WorkflowRun } from "@/lib/workflows/model";
import { createWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";

import { workflowRunsCatchUp } from "../../src/app/workflow-runs-catch-up";

const run = (state: WorkflowRun["state"]): WorkflowRun => ({
  id: "wf_one", parentSessionId: "ses_a", directory: "/work", name: "audit", description: "", state, attempt: 0, createdAt: 1,
  currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
});

const settle = async () => {
  for (let step = 0; step < 10; step++) await Promise.resolve();
};

function launch() {
  const reads: PromiseWithResolvers<WorkflowRun[]>[] = [];
  const store = createWorkflowRunsStore(() => {
    const read = Promise.withResolvers<WorkflowRun[]>();
    reads.push(read);
    return read.promise;
  });
  const shown = () => {
    const held = store.getState().bySession.ses_a;
    return [held?.status, held?.runs.map((entry) => entry.state)];
  };
  void store.getState().load("ses_a");
  return { reads, store, shown, catchUp: workflowRunsCatchUp(store) };
}

beforeEach(() => useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true }));

test("a stream that connects during the first read keeps its answer, then reads again", async () => {
  const { reads, shown, catchUp } = launch();
  catchUp.streamReady();
  reads[0].resolve([run("running")]);
  await settle();
  expect(shown()).toEqual(["loading", ["running"]]);
  expect(reads.length).toBe(2);
  reads[1].resolve([run("completed")]);
  await settle();
  expect(shown()).toEqual(["ready", ["completed"]]);
  expect(reads.length).toBe(2);
});

test("a failed first read is read again, and a second failure stays an error", async () => {
  const { reads, shown, catchUp } = launch();
  catchUp.streamReady();
  reads[0].reject(new Error("offline"));
  await settle();
  expect(reads.length).toBe(2);
  reads[1].reject(new Error("offline"));
  await settle();
  expect(shown()).toEqual(["error", []]);
});

test("a reconnect does not wait for a read that was lost with the connection", async () => {
  const { reads, shown, catchUp } = launch();
  catchUp.streamReady();
  catchUp.streamReady();
  expect(reads.length).toBe(2);
  reads[1].resolve([run("running")]);
  await settle();
  expect(shown()).toEqual(["ready", ["running"]]);
  expect(reads.length).toBe(2);
});

test("a stopped stream reads nothing more", async () => {
  const { reads, catchUp } = launch();
  catchUp.streamReady();
  catchUp.stop();
  reads[0].resolve([run("running")]);
  await settle();
  expect(reads.length).toBe(1);
});

test("a slow read of one chat does not hold back the others", async () => {
  const { reads, store, shown, catchUp } = launch();
  reads[0].resolve([run("running")]);
  await settle();
  void store.getState().load("ses_b");
  catchUp.streamReady();
  expect(reads.length).toBe(3);
  reads[2].resolve([run("completed")]);
  await settle();
  expect(shown()).toEqual(["ready", ["completed"]]);
  expect(store.getState().bySession.ses_b?.status).toBe("loading");
  reads[1].resolve([]);
  await settle();
  expect(reads.length).toBe(4);
});

test("workflows turned off during the first read leave it to be read when they are on again", async () => {
  const { reads, shown, catchUp } = launch();
  catchUp.streamReady();
  useUIStore.setState({ agentWorkflowToolEnabled: false });
  reads[0].resolve([run("running")]);
  await settle();
  expect(reads.length).toBe(1);
  expect(shown()).toEqual(["idle", ["running"]]);
});
