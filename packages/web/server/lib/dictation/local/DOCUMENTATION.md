# Local speech engines

## Ownership

This folder owns the local model catalogs, model installation, native-addon
loading, speech engines and forked-worker IPC. The parent dictation service owns
provider selection and readiness.

## Invariants

- Relative imports retain `.js` specifiers. `worker-process.js` stays a JavaScript
  bootstrap that installs source resolution before importing the worker runtime.
- Model-id guards accept only strings that are own catalog keys. Catalog lookup,
  language fallback and default-speaker acceptance retain their existing runtime
  checks, including `Number.isInteger`.
- A missing cgroup file differs from an unreadable hierarchy. The tightest
  visible ancestor quota wins; an unreadable Linux quota keeps 2 threads.
- The loader mutates the supplied environment. Windows environment keys are
  case-insensitive. Native binaries and their libraries use `app.asar.unpacked`.
- Model extraction verifies staging before promotion and removes failed staging
  and cached archives. The installed check alone tests file presence.

## Decisions

### Local voice banks

The Kokoro 1.0 speaker index addresses the pinned 54-speaker bank. Heart is
speaker 3. Select the eSpeak language per speaker, including `fr` and `en`
for French and British English. The packaged phonemizer rejects `fr-fr` and
`en-gb`. Chinese uses the phrase lexicon. Japanese looks up kana readings in
IPADIC on first use because eSpeak reads kanji as "Chinese letter". Longest
match with the lowest dictionary cost approximates context-dependent readings.
Keep the bank, index and model metadata at the same revision.

Supertonic 3 uses the CPU ONNX runtime and outputs 44.1 kHz PCM. Qwen3-TTS
CustomVoice uses 4-bit MLX on supported Macs and the CPU INT4 ONNX export
elsewhere. Its presets use the local tokenizer, without a reference recording.
Both use the private runtime installer and idle shutdown used by HolosTTS.
The pinned assets include the upstream Supertonic license and the IPADIC
copyright file. Verify each file's size and SHA-256 before extracting wheels
or executing model code. Keep machine-specific directories separate.

### TinyASR language packs

TinyASR models are quantized `.tzf.gz` recognizer files plus shared Silero
VAD, `tinylid.bin.gz` and the pinned WebAssembly engine, downloaded from the
Hugging Face `TelegramMessenger/TinyASR` revision recorded in
`model-catalog.ts`. Each pack keeps its own copy so installing or deleting one
pack does not affect another, and every file is verified by size and SHA-256
before promotion. `tinyasr-recognizer.ts` runs the engine only in the worker,
raises quiet segments like the sherpa engine, and selects the pack's one
language from the hint or `tinylid` before the full-context file pass. The
model/wasm filenames live in the catalog `files` map; the engine reads only
that map and refuses missing roles by name.

### Why Parakeet Ukrainian v3 installs four files

[Yurii Ihnatov's Ukrainian fine-tune](https://huggingface.co/ihnatov-yuri/parakeet-tdt-0.6b-v3-uk)
of NVIDIA Parakeet TDT 0.6B v3 uses [byte24's int8 ONNX export](https://huggingface.co/byte24/parakeet-tdt-0.6b-v3-uk-int8-sherpa)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The export ships separate
files. Pin one revision, verify each file before promotion, and report cumulative bytes.
Keep Ultra as the default for multilingual speech.

### Why the Ukrainian high voices are converted during installation

Tetiana, Mykyta and Oleksa ship as raw Piper ONNX files with separate JSON
configs. Sherpa reads the voice and sample rate from ONNX metadata and needs
the phoneme IDs in `tokens.txt`. The installer verifies both SHA-256 digests
before appending the metadata and writing the tokens in staging. These pinned
exports have no conflicting metadata. Check that again before changing the
revision. The space phoneme produces a line with two leading spaces.
The worker already supplies espeak-ng data through `piper-phonemize-node`.
Existing Ukrainian Piper installations remain selectable and removable.

### Conversation vocabulary

For Ukrainian Parakeet and Ultra, an optional `localVocabulary` selects
modified beam search. Even the first turn with an empty vocabulary uses
the same decoder to avoid reloading the model on the second turn. Only
the stream receives word hints. The shared engine retains the model's
token set, never words from another session. Sherpa accepts pre-tokenized
phrases starting with `▁`; omit a word if any part is unavailable.

### Local speech controls

Synthesize at the model's normal pace. Scaling predicted durations before
rounding can remove short phonemes. Apply waveform similarity overlap-add
to PCM with a fixed first and last window, then resample for pitch. The
stretch ratio compensates for pitch so only speed changes the duration.
Both controls default to 1 and accept factors from 0.5 to 2.

### Why HolosTTS runs separately

Ukrainian auto-selection uses HolosTTS. Its three speakers share one download
and one process. The model directory contains a private CPython runtime and
verified wheels, so neither a system Python nor a package manager is required.
Use MLX on Apple Silicon from macOS 14 (Darwin 23) and CPU ONNX elsewhere. Change the directory version
when replacing any installed asset. The model is loaded from disk only.

The vectors are means of the first four training recordings per speaker from
speech-uk's Apache-2.0 OpenTTS datasets ([Tetiana](https://huggingface.co/datasets/speech-uk/opentts-tetiana),
[Mykyta](https://huggingface.co/datasets/speech-uk/opentts-mykyta),
[Oleksa](https://huggingface.co/datasets/speech-uk/opentts-oleksa)), encoded
with patriotyk/HolosTTS VoiceEncoder. Do not download the upstream preset
voices: their owners did not consent. Stress lookup uses the Ukrainian word
stress dictionary's first reading for ambiguous words before IPA conversion.
For Latin words in Ukrainian speech the dictation worker runs English eSpeak
and maps its sounds to stressed Ukrainian spelling. Keep the native addon in
that worker. The chat transcript stays unchanged.

### Why native loading does not promise wrapper constructors

`sherpa-onnx-node` has JavaScript and JSDoc but no declaration entry.
The wrapper and raw addon both expose the native version string. The loader
returns either module as-is and leaves the constructor fields unchecked.
The raw addon exports `createOfflineRecognizer` and `createOfflineTts`; it
does not expose the wrapper's `OfflineRecognizer` and `OfflineTts` classes.

Both engines check that the wrapper's class is a function before
constructing it. The recognizer then throws the same `TypeError` the runtime
would for a non-constructor; TTS throws its own message that tells the pinned
wrapper's class from the raw addon's missing export. The native recognizer,
its streams and results are declared by the fields the engine reads and stay
unchecked, as the TTS engine's are. Kokoro requires a speaker bank and can name
additional catalog file roles for lexicons. The catalog types file roles as a plain
dictionary, so the worker builds the TTS configuration through `ttsConfigOf`,
which refuses a model type other than VITS or Kokoro and a missing model,
tokens or voices file by name; the recognizer refuses a missing role
the same way instead of passing `undefined` to `path.join`.

The recognizer decodes a whole segment at a time and raises the gain of a
quiet segment, up to 50 times, toward a 0.6 peak. `takePendingSegment` hands
the segment back without decoding it, so the worker acknowledges a commit
before the decode, which is quadratic in the segment's length and would
otherwise hold the IPC past the parent's request timeout;
`sherpa-recognizer.test.js` guards that order.

### Why TTS sets the thread count on `model`

The `sherpa-onnx-node` 2.0.4 JSDoc lists `numThreads` and `provider` on the
outer TTS config. The native `GetOfflineTtsModelConfig` reads both from
`model`. At the top level Sherpa ignores them and synthesizes on one thread.

### Why TTS copies the generated samples

Electron's V8 memory cage rejects external-backed native typed arrays, so
generation requests `enableExternalBuffer: false`. The engine accepts both
native `Float32Array` and plain array output and copies into a `Float32Array`
before encoding PCM16LE. Playback uses a positive numeric rate from the audio
or engine, then falls back to 24 kHz. The speaker and speed checks still
validate worker inputs at use time.

### Why the worker IPC is parsed on both ends

Node hands a forked process's messages to listeners as `unknown` or
`Serializable`, and neither side checked the fields it read: the worker took
any request fields to the engines, and the client forwarded results and session
events unchanged. `worker-protocol.ts` holds Zod schemas for both directions,
and each side parses where a message arrives. A request with the wrong fields
is answered `Malformed dictation worker request: <type>` on the same error path
as an unknown type, which keeps its old message. A non-text language counts as
no hint. Append audio is checked before the session lookup, so a bad payload is
refused even for a session that is already gone. On the client, synthesized audio that is not bytes rejects the request,
a sample rate that is not a positive number falls back to 16 kHz, a malformed
committed or transcript payload becomes a session error, a malformed reply to
a pending request rejects that request, because append, commit, clear and close
have no timeout and would otherwise hold the worker open, and any other message
outside the protocol is ignored, as unknown message types were.
`worker-ipc.test.js` pins each case against a stand-in worker and the real
forked one. Advanced serialization and the serialized-buffer fallback for audio
are unchanged.

`worker-process.js` stays JavaScript because it is the fork target run by path:
it installs source resolution before importing `worker-runtime.ts`, and
`scripts/node-source-entries.test.mjs` lists it as an entry.

### Why the downloader declares Node's fetch locally

Node's fetch returns a `node:stream/web.ReadableStream` body, which
`Readable.fromWeb` accepts directly. The configured DOM fetch declaration instead
supplies a DOM stream with an incompatible BYOB reader signature.
`node-fetch.d.ts` describes the Node response body; the downloader's ambient
binding applies that declaration only to its existing global fetch call.
Global fetch overloads would also change the contracts of unrelated consumers
and injected fetch implementations.

Download progress is an optional internal callback supplied by the dictation
service. Its function type replaces the internal `typeof` check. Response status,
missing response bodies, file presence and extraction failures retain their
runtime checks. Tar failures mentioning bzip2 explain the missing executable.
Windows extracts with a 7-Zip binary outside `app.asar`.

### Why platform resolution starts from the wrapper

An isolated dependency layout keeps the platform package beneath
`sherpa-onnx-node`. Resolution tries that wrapper's require first, then this
module's require. The native-library directory is prepended to the platform's
loader path before loading the raw addon. Windows can inherit a differently
cased `PATH` key; reuse that key to avoid ambiguous child-process lookup.

### Why model-language hints are restricted

Unknown Whisper language codes terminate the native process. Cantonese is
enabled only for the large-v3 turbo export; Qwen3-ASR uses language names.
The multi-language Kokoro model supports English and Chinese, with default
speakers 0 and 3 respectively.

### Why the Kokoro front end is ported from sherpa-onnx 1.13.8

sherpa-onnx 2.x reads a Kokoro lexicon on its own but skips every word the
lexicon lacks, where 1.13.8 read Chinese runs from the lexicon and every other
run (English, numbers, product names) with espeak-ng. `kokoro-frontend.ts` is
that 1.13.8 front end on top of `piper-phonemize-node`: the same punctuation
mapping, the same longest-phrase lexicon match of up to 10 characters, a space
after every full stop, the same skipping of phonemes and lexicon words the
model's `tokens.txt` lacks, and the same joining of short runs into the
sentence before them. A Chinese run breaks between phrases at 400 phonemes and short runs join a
sentence only while it stays within 400, because sherpa-onnx 2.x cuts a longer
phoneme sentence wherever it falls. An espeak-ng sentence longer than that is
cut by sherpa-onnx, as 1.13.8 also cut it mid-word at the model's limit.
Text with nothing to speak, such as a lone dash, comes back as 0.2 s of
silence at the model's sample rate, because a WAV without samples fails to play. Measured against 1.13.8 on the same text and speaker, the audio
of `kokoro-en-v0_19` and `kokoro-multi-lang-v1_1` (English and mixed Chinese)
matches with a 20 ms envelope correlation of 0.995 to 1.000 and a length
within 60 samples.

### Why espeak-ng data is unpacked from the asar

espeak-ng opens its data with native file calls, which cannot read inside
`app.asar`. electron-builder unpacks a package only when it holds a `.node`
file, and `piper-phonemize-node` keeps its addon in the platform package, so
its `espeak-ng-data` is listed in `asarUnpack` and the phonemizer initializes
espeak-ng from the `app.asar.unpacked` path. The packaged-app check requires
that data unpacked.
