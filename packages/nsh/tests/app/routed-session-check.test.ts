import { expect, test } from "nsh/test";

import { createRoutedSessionCheck, type RoutedSessionAnswer } from "../../src/app/routed-session-check";

const GONE = new Error("not found");
const settle = async () => {
  for (let step = 0; step < 20; step++) await Promise.resolve();
};

function setup(input: { read: () => Promise<string | null>; listed?: string; listLoads?: boolean }) {
  const answers: RoutedSessionAnswer[] = [];
  const reads: string[] = [];
  let server = "a";
  const check = createRoutedSessionCheck({
    read: (sessionId) => { reads.push(`${server}:${sessionId}`); return input.read(); },
    isNotFound: (error) => error === GONE,
    loadList: async () => input.listLoads ?? true,
    listedDirectory: () => input.listed,
    captureServer: () => { const asked = server; return () => asked === server; },
  }, (_, answer) => answers.push(answer));
  return { check, answers, reads, switchServer: () => { server = "b"; } };
}

test("a chat the server does not know is missing only once the loaded list lacks it too", async () => {
  const gone = setup({ read: () => Promise.reject(GONE) });
  gone.check.of("ses_a");
  await settle();
  expect(gone.answers).toEqual([{ state: "missing" }]);

  const inSpace = setup({ read: () => Promise.reject(GONE), listed: "/space/one" });
  inSpace.check.of("ses_a");
  await settle();
  expect(inSpace.answers).toEqual([{ state: "exists", directory: "/space/one" }]);

  const noList = setup({ read: () => Promise.reject(GONE), listLoads: false });
  noList.check.of("ses_a");
  await settle();
  expect(noList.answers).toEqual([{ state: "failed" }]);
});

test("a failed read is repeated and lets the folder be guessed", async () => {
  const down = setup({ read: () => Promise.reject(new Error("offline")) });
  expect(down.check.of("ses_a").mayGuess).toBe(false);
  await settle();
  expect(down.check.of("ses_a").mayGuess).toBe(true);
  expect(down.reads).toEqual(["a:ses_a", "a:ses_a"]);
});

test("an answer of the previous server is ignored and the new one is asked", async () => {
  const moved = setup({ read: () => Promise.reject(GONE) });
  moved.check.of("ses_a");
  moved.switchServer();
  await settle();
  expect(moved.answers).toEqual([]);
  moved.check.of("ses_a");
  await settle();
  expect(moved.reads).toEqual(["a:ses_a", "b:ses_a"]);
  expect(moved.answers).toEqual([{ state: "missing" }]);
});
