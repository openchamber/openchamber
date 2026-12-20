# Local safety model

Sections: *Ownership*, *Invariants*, *The model folder*, *Decisions*, *Checking it*.

## Ownership

This folder runs the local safety model: it turns a `SafetyAction` (`../safety-action.ts`) into the text the model was trained on, tokenizes it, runs the model in a helper process and answers with a score, a kind and whether the action should be held for the user.

It owns the model input (`safety-input.ts`), the tokenizer and the inference (`engine.ts`), the helper process (`worker-process.js`, `worker-runtime.ts`, `worker-protocol.ts`), its client in the server (`worker-client.ts`) and the Windows power-throttling opt-out (`power-throttling.ts`).

It does not own which classification provider answers, the merge rule, downloading the model files or anything in Settings. Nothing in the server calls `createSafetyModelClient` yet: the model becomes a classification provider in a later change, and until then it is reachable only from tests.

## Invariants

- The text is the lab's text, character for character. `renderSafetyInput` is a port of the training code's `render`; a change to it changes what the model sees and needs a new comparison against the lab (*Checking it*).
- Tokens are the Python tokenizer's tokens. The JavaScript Metaspace pre-tokenizer keeps a run of spaces as one word where Python's cuts before every space mark, so `createSafetyTokenizer` cuts it the same way. An input longer than 1024 tokens keeps its first 1023 and the end token.
- The server's main thread never runs the model and never reads the model files. `session.run` blocks its thread for the whole run (25 to 120 ms for a typical action, up to 0.9 s for the longest on a 2014 laptop).
- A command of 20,000 characters or more gets no dictionary lines. They follow the command in the text, and a command that long fills the 1024 tokens by itself, so the model never saw them; finding them costs quadratic time on a long command without spaces (5.7 s at 160 KB), which would hold the helper past every waiting action's deadline.
- One action at a time. The helper answers its requests in the order they came. A request carries a deadline, and one that waited past it is answered with an error without running, so a burst cannot make the helper work on answers nobody waits for.
- Every failure is an error to the caller, never a score: missing or malformed model files, a runtime that is missing from the model folder or does not load (onnxruntime 1.31.1 has no build for Intel Macs), a helper that died, an answer later than the timeout. The caller turns an error into a card.
- The runtime comes from the model folder only. The repository's own `node_modules` holds onnxruntime-node 1.14 for another package, and that version cannot open this model.
- The helper holds the model only while it is used: it exits after five idle minutes and starts again on the next action. The first answer after a start took 1.8 s on an M5 (process, tokenizer and model), the following ones 5 to 30 ms.

## The model folder

`createSafetyModelClient({ modelDir })` reads these files from `modelDir`; nothing here downloads them.

| File | What it is |
|---|---|
| `manifest.json` | `{ "version": "safety-v16", "threshold": 0.658 }`. The threshold travels with the model: it was fixed for this export and means nothing for another. |
| `model-int8-split.onnx` | The model without its token table; its inputs are the table's rows for the tokens (`embedding_quantized`) and `attention_mask`. |
| `embeddings.u8` | The token table, 256,000 rows of 384 bytes. The engine reads the rows an action needs from disk. |
| `tokenizer.json`, `tokenizer_config.json` | The tokenizer of the base model. |
| `glossary.json`, `examples.json` | One line per command-line tool and its documented examples, from tldr-pages (CC-BY 4.0). |
| `runtime/node_modules/onnxruntime-node`, `runtime/node_modules/onnxruntime-common` | The inference runtime, 1.31.1, with the binary of this machine's platform. The engine loads it by this path and nowhere else. |

The engine reads `manifest.json` before it loads the runtime, so a missing folder is reported as a missing manifest. It runs the runtime's code without checking it, so whatever writes this folder checks every file against hashes the app carries before the engine is used.

The model answers eight numbers: the first is the logit of "ask the user", the other seven choose among `SAFETY_KINDS` (`../defaults.ts`) in their order there.

## Decisions

### Why the runtime comes with the model and not with the app

`onnxruntime-node` is downloaded into the model folder together with the model, when a person turns the model on. Packaged with the desktop app it added 86 MB to the macOS installer for every user, most of whom never turn the model on. As a dependency of `@openchamber/web` it unpacks binaries for every platform (295 MB) into every npm and Docker install, and on Linux x64 its install script downloads GPU libraries from NuGet, so a failed download fails the whole install. Taken from the model folder it costs nothing to anyone who does not use the model, and the model can be offered in every install, not only the desktop app.

The signed macOS app loads it from outside the app bundle: the app's hardened runtime has the `disable-library-validation` entitlement. Here `onnxruntime-common` is a development dependency, for its types only.

### Why a helper process and not a worker thread or the server itself

Inside the server a burst of 64 actions held the event loop for 9 to 38 seconds in the lab's measurement; one action at a time still stalls it for the length of each run. A helper process keeps that off the server, gives the memory back when it exits (90 MB loaded, about 100 MB at a typical action, 310 to 370 MB at the longest input), and is the shape local dictation already has (`../../dictation/local/`). A worker thread would also keep the event loop free, but its memory stays in the server process after the model is released: onnxruntime's arena does not shrink.

### Why the token table is read from disk

The full vocabulary is needed: a vocabulary trimmed to the training tokens made one token in 27 unknown on another person's work and moved 11 of 200 answers across the threshold. Loaded, the full table is 94 MB. Taken out of the graph and read per action (at most 1024 rows, 0.2 to 0.4 ms), it costs no memory, and the scores are the same bit for bit.

### Why Windows gets a power-throttling opt-out

Windows slows the child processes of a minimized app: 64 actions took 9 to 39 s with the window minimized against 2.6 s in front. Raising the priority does not help there; switching power throttling off for the helper does (2.7 s). The call is `SetProcessInformation(ProcessPowerThrottling)` with the execution-speed control cleared, which needs no rights. Node has no way to call it, so the helper asks one hidden PowerShell to do it for the helper's pid when it starts. If that fails, the helper works on, slower while the app is minimized.

### Why the text is built in the helper

The dictionary of tools is 3 MB of JSON and the tokenizer file 34 MB. Loaded in the server they would stay there for good; in the helper they go with it.

### Why onnxruntime is read through a type guard

The runtime is loaded by path from a folder the app downloaded, so nothing types it. `engine.ts` checks at run time that the loaded module has `InferenceSession` and `Tensor` and takes their types from `onnxruntime-common`.

## Checking it

`parity.test.js` is the comparison with the lab. `parity.fixture.json` holds permission events recorded live from OpenCode's `permission.evaluate` hook together with the tool calls they came from, and for each the text, the token ids, the score and the kind the lab's own Python code and its unsplit export give for that tool call. The test takes each event through `safetyActionFor`, the text, the tokenizer and the split model, in this process and through the helper, and expects the same text and ids and a score within 0.0001. It needs the model files, so it runs only with `OPENCHAMBER_IULIIA_MODEL_DIR` set to a model folder and is skipped otherwise. The other tests need no model.

The lab's scores were computed on an arm64 Mac, and the test compares scores only on arm64. Text and token ids are compared everywhere, and so is the helper's answer against the same model run in the test's own process.

### The 8-bit export answers differently on x64

Measured 2026-12-03 with the 16 recorded actions, same model files (checked by hash), same text and token ids on every machine:

| Machine | Largest score difference from the lab | Actions on the other side of 0.658 | Other kind |
|---|---|---|---|
| M5 Mac, arm64 | under 0.0001 | 0 of 16 | 0 |
| Windows 11, i5-13420H (x64 with AVX-VNNI) | 0.27 | 0 of 16 | 1 |
| Debian 13, i7-4870HQ from 2014 (x64, AVX2 without VNNI) | 0.89 | 14 of 16 | 14 |

On the 2014 processor every action scores between 0.4 and 0.9 whatever it is: the model is unusable there. onnxruntime documents this for x64 processors without VNNI: 8-bit signed weights can saturate there. Why the processor with VNNI still differs from arm64 is not established. The threshold and every quality number of this model were measured on arm64 only. Before the model is offered on x64 it needs an export that survives these kernels (onnxruntime names a reduced weight range or unsigned weights) and its quality read again on x64. Nothing in this folder can repair that: the engine runs the file it is given.

A number in a tool's arguments written as `1.0` reaches the model as `1`: JSON read in JavaScript does not keep the difference, and Python printed it as `1.0` in training.
