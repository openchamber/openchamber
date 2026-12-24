import { mount, signal, Storage, Text, View } from "nsh";

import type { GeneratedCommitMessage, GitCommitResult } from "@/lib/api/types";

import { useCommitBox } from "../../../../../src/ported/components/views/git/useCommitBox";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const result: GitCommitResult = { success: true, commit: "hash", branch: "main", summary: { changes: 1, insertions: 1, deletions: 0 } };

function CommitBoxApp() {
  const directory = signal("/api");
  let resolveCommit: (result: GitCommitResult) => void = () => undefined;
  let rejectCommit: (error: Error) => void = () => undefined;
  let resolveGeneration: (result: { message: GeneratedCommitMessage }) => void = () => undefined;
  const box = useHook(() => {
    const repository = directory();
    return useCommitBox({
      directory: repository,
      stagedPaths: ["src/index.ts"],
      logMaxCount: 25,
      git: {
        async createGitCommit(path, message, options) {
          const response = new Promise<GitCommitResult>((resolve, reject) => { resolveCommit = resolve; rejectCommit = reject; });
          void Storage.setItem("commit", JSON.stringify({ path, message, options }));
          return response;
        },
      },
      repositoryReads: {
        fetchStatus: (path) => Storage.setItem("status", path),
        fetchBranches: (path) => Storage.setItem("branches", path),
        fetchLog: (path, maxCount) => Storage.setItem("log", JSON.stringify({ path, maxCount })),
        bumpIndexRevision: () => undefined,
      },
      generateCommitMessage: async (path, files) => {
        const response = new Promise<{ message: GeneratedCommitMessage }>((resolve) => { resolveGeneration = resolve; });
        void Storage.setItem("generate", JSON.stringify({ path, files }));
        return response;
      },
      recovery: {
        start: () => ({ isCurrent: () => directory() === repository, sameRuntime: () => true, onOperation: () => undefined, finish: () => undefined }),
      },
      publish: { prepare: async () => async () => { await Storage.setItem("push", repository); throw new Error("Remote refused push"); } },
      celebration: { committed: () => false, pushed: () => undefined },
      classifyPushError: () => undefined,
      subjectFor: (subject) => subject,
      describeResult: (path, message) => `${path}: ${message}`,
      setPublishing: () => undefined,
      onCommitted: () => undefined,
      onGenerated: () => { void Storage.setItem("generation-focused", repository); },
    });
  });
  const actions = [
    { id: "api", press: () => directory.set("/api") },
    { id: "web", press: () => directory.set("/web") },
    { id: "draft", press: () => box().setCommitMessage(` ${directory()}: draft `) },
    { id: "commit", press: () => void box().commit() },
    { id: "commit-sync", press: () => void box().commit({ pushAfter: true }) },
    { id: "commit-success", press: () => resolveCommit(result) },
    { id: "commit-failure", press: () => rejectCommit(new Error("Commit rejected")) },
    { id: "generate", press: () => void box().generate() },
    { id: "generate-subject", press: () => resolveGeneration({ message: { subject: "Generated", highlights: ["Change"] } }) },
    { id: "generate-no-subject", press: () => resolveGeneration({ message: { subject: "", highlights: ["Other"] } }) },
  ];
  return (
    <View>
      {actions.map(({ id, press }) => <View testID={id} role="button" onPress={press}><Text>{id}</Text></View>)}
      <Text>{`draft:${box().commitMessage}`}</Text>
      <Text>{`busy:${box().commitAction ?? "idle"}`}</Text>
      <Text>{`generation:${box().isGeneratingMessage}`}</Text>
      <Text>{`highlights:${box().generatedHighlights.join(",")}`}</Text>
    </View>
  );
}

mount(CommitBoxApp);
