# speech: old server at ee5b826bb2 against `blood`

| Run | Compared | Left |
|---|---|---|
| `scenes/speech.ts` | 438 scenes, 6354 requests to both servers | what is named below |
| `daily.sh speech` | 419 scenes, 2029 requests against the recorded old answers, every one the same; 7 deliberate faults, every one found | nothing accepted |
| Real downloads (`PARITY_NET=1`) | Whisper tiny, Kokoro, one Piper voice and Holos, fetched by both servers from their real addresses | nothing: every file is the same byte for byte |
| Real voices | 13 phrases in Kokoro (English, Spanish, French, Japanese, Chinese with English, Italian, Portuguese, Hindi, speed, pitch, other speakers, emoji), 2 in Piper, 5 in Holos, 3 in Supertonic | Holos is the same byte for byte. Kokoro, Piper and Supertonic sound different on every call of either server, so only their length is compared: Supertonic is the same, Kokoro is within 0.1 %. A Latin word of more than 400 letters inside Ukrainian is read in parts here, because this build of espeak-ng crashes on some longer ones. 78 words up to that length gave the same sounds |
| Real recognition | One recording with Whisper tiny (right language, none, a wrong one, twenty times quieter, repeated with pauses) and with Parakeet v2 | nothing: the text is the same word for word |

Callers: the owner, a paired phone, another machine, nobody, a wrong key. Providers, OpenCode and the addresses of models are a stand-in, apart from the real runs above. Old against old showed the same differences as noise: the order of texts when several pieces are recognized at once.

| Address | Result | Note |
|---|---|---|
| `GET /api/dictation/status` | same | `?localModel=%`, a broken address, is 400 before any handler here |
| `POST /api/dictation/models/{}/download` | same | |
| `DELETE /api/dictation/models/{}` | same | an id with an encoded slash is 404 here and 400 there |
| `POST /api/dictation/tts/speak` | same | |
| `WS /api/dictation/ws` | same | |
| `POST /api/tts/speak` | same | an empty sound has no ETag here |
| `GET /api/tts/status` | same | |
| `POST /api/tts/voices` | same | |
| `POST /api/tts/voices/approval` | same | |
| `GET /api/tts/say/status` | same | on Linux, where both say there is no system voice |
| `POST /api/tts/say/speak` | same | on Linux: refusals only |
| `GET /api/voice/key-providers` | same | 503 here and an empty list there when OpenCode's provider list is not a list |
| `GET /api/voice/keys` | same | |
| `PUT /api/voice/keys` | same | |
| `GET /api/voice/opencode/models` | same | |
| `POST /api/voice/opencode/speech` | same | |
| `POST /api/voice/token` | same | gone in both |
| `POST /api/text/summarize` | same | gone in both |
| `POST /api/stt/transcribe` | same | gone in both |

## Kept apart from the old server

- Recognition, Kokoro and Piper run in a copy of the server itself instead of a Node process. A crash reads `Dictation worker exited (code null, signal …)` in both, with other words of the engine after it. A model the engine refuses reads `Failed to create offline recognizer` in both, and the old server added its whole configuration.
- The correction of a dictation asks OpenCode for its models each time. The old server kept the list for 30 seconds.
- At most four downloads run at once, and four dictations through servers. More wait their turn. The old server had no limit.
- In the first moments of a start the old server says 409 to speech through OpenCode, because it does not know yet who manages it, and then 503. Here it is 503 from the beginning.
- Speech through OpenCode waits up to ten seconds for a folder that lists no plugins yet. The old server sends the text at once, and a folder without its plugins can send it to the wrong host.
- The name and version of the OpenAI library (`user-agent`, `x-stainless-*`) are not sent to speech servers.

## Protections of this server that are gone

The old server had none of them, and a phone that is let in could already do the same there:

- A request could not send the saved key of a custom server to an address nobody confirmed.
- An error lost the words that quote a key.
- An untrusted project closed the voice addresses.
- Duplicate keys in a body and bodies over 1 MiB were refused.

Models in the GGUF format, the `speech-inbox` folder and two routes of an unreleased desktop build are gone too: the old server never had them.

## While OpenCode starts

`stand.ts --managed --late=6000` holds OpenCode back for six seconds and asks each server every second from its first one on. The lists of providers and of voice models are 503 with the same words in both servers until OpenCode is ready, without waiting. Keys, speech status, dictation status and voices of an own server answer at once in both.

A listener who leaves while others wait for the same engine gives up the place (`blood test`, `speech_download_tests.blood`).

## Not compared

- Removal of the previous Parakeet Ultra folder once the new one is there: it needs the whole archive of the real release.
- macOS and Windows: `say` with a real voice, the MLX engines of Apple computers.
- Windows on a real computer: with `bdfcb56627` all eight models installed, six voices spoke and Parakeet recognised its phrase. A clean Holos spoke. An earlier, wrongly unpacked Holos was repaired and spoke, but its first request took 180 s and a cold start 24 to 28 s, because the files were read one by one and, for a repair, twice. They are now read once on all processors. That was timed on Linux only: the first Holos request went from 6.7 to 3.5 s on a quiet machine and from 5.1 to 4.4 s on a busy one (medians of six); `packages/web`, which checks nothing before a start, takes 2.8 s on the quiet one. Not measured again on Windows.
- Qwen TTS with its real engine. Its download, refusals and program are compared. The program is the old one byte for byte.
- Qwen3 ASR, Whisper turbo and large, Parakeet v3, Ultra and Ukrainian with real models. They share the code of the two that were run.
- Real providers and keys.

## How the scenes are made

- `daily.sh speech` starts the stand with `OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS=true` and `INVENTED_KEY`, because some scenes type a remote address and some name a key from the environment. Everything outside is the stand-in, so no scene needs a real key or model.
- The server remembers the words of a dictation by its name, so every scene gives its dictations names of its own.
- The odd requests to speech addresses end with a second on the dictation socket: a request without a voice starts a fetch, and that fetch has to stay in its scene.
- A scene that starts a download waits until the status names no running download, because a download is refused or done whenever the machine gets to it.
- Without a model the local dictation starts to fetch it and tells a failure once, so each of those scenes begins with an empty model folder.
- The address nobody knows has a label of 64 letters: a lookup fails with the same `ENOTFOUND` as an unknown name, but the resolver refuses it itself and asks no DNS server, which the stand would report.
