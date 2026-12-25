# Read-aloud playback

## Ownership

`useMessageTTS` coordinates message readings and the provider hooks synthesize and play audio. `useAutoReadAloud` decides which completed reply may start automatically. `activeReading` owns replacement and stop controls shared by manual and automatic readings.

## Invariants

- Language preferences are device-local, separate for Local and macOS Say, and persist across changes to the default voice. Message playback and conversation send only the active provider's choices with automatic matching. Explicit previews omit preferences so the selected speaker always plays. Removing a language restores automatic selection.

- Conversation capture starts with a user gesture. Switching from dictation hands off the pending audio and, on the web, the active microphone stream. Browser visibility loss releases the microphone. A native conversation uses the `VoiceConversation` plugin, which owns audio focus and the lock screen exit.
- Mute replaces microphone frames with silence before anything reads them. The capture, the agent's voice and the conversation stay up, and what was said before the mute is sent once the detector hears its usual quiet. It survives Pause and moving the conversation to another session, so only the user turns the microphone back on. Pause releases the microphone and stops the voice.
- The worker reads 32 ms frames. Show listening after the first processed frame and successful audio startup. Keep two seconds of lead-in for the first turn after starting capture and 448 ms thereafter, require three consecutive speech frames, and wait for three seconds of quiet after the last speech frame. Speech cancels playback and any prepared sentence without aborting agent work. The echo check compares the transcript to the interrupted or recently played sentence.
- Each uninterrupted capture has its own generation. Pause and teardown invalidate it. Explicit End stops playback and the mic, drains the detector including the last partial frame, and routes unsent transcripts to the original draft. End during recognition keeps that request alive. A failed transcription keeps the audio for retry or explicit discard. Neither End nor retry submits a prompt.
- After 30 seconds of speech the detector passes audio to the same dictation stream in roughly one-second chunks. The sender keeps the chunks for retry. A chunk boundary never submits a turn. At four outstanding turns capture stops and the remaining transcripts go to the draft.
- Parakeet Ukrainian and Ultra can bias recognition with up to twelve words from the most recent spoken sentence. Keep the vocabulary on that conversation, clear it on view changes and never include it in external provider requests. Leave the recognized text intact.
- The conversation owns the speech cursor across column changes. Existing history is silent. Read a text part once it is sealed or its step finishes. Use the final message ID for the shared automatic reading claim, and part IDs for progress. Interruption discards queued readings as well as current playback. Never speak tool output, reasoning or code. Decision cards contribute only their questions and options.
- Blocking permissions and forms release the microphone before announcing the request. Permissions use the localized action alone: never send command arguments, file contents or request metadata to a speech provider. The user resolves the request on screen and resumes explicitly.

- In Capacitor mobile, automatic readings require a visible document and a confirmed active app. Replies skipped in the background are consumed locally without taking a cross-window claim. Web, desktop, VS Code, and hosted mobile allow automatic readings in the background.
- A native mobile background transition invalidates a pending automatic start even if the user returns before preparation completes. Session changes, replacement, and disabling automation also invalidate pending starts on every runtime.
- Providers call `beforePlayback` after asynchronous preparation and before scheduling audible audio. Once the first chunk starts, foreground changes do not prevent subsequent chunks.
- A failed server reading shows its error only while it is current. An automatic reading that became ineligible before playback started ends without an error; once it has started, a failure is shown.
- Manual readings do not require foreground eligibility. A replaced reading must never begin late.
- On desktop Linux, browser speech rejects an empty voice list after voice discovery, before taking playback ownership. Callers finish the reading on rejection so a missing speech-dispatcher backend cannot leave it marked as playing. Other platforms, Android included, go on to speak with the default voice, because an empty list there does not prove synthesis is unavailable.
- Android WebViews can report a Linux platform. Desktop Linux detection excludes Android so its empty voice list does not prevent default-voice playback.
- Only 1 reading is active across the app. Whole-message, mobile action-sheet, and selection controls for the same message share a key, so each can show and stop the reading regardless of which control starts it. Completion of a replaced or stopped reading cannot clear its successor.
- The OpenCode source uses the same playback and audio focus as other server voices. A missing or refused OpenCode model ends the reading with an error. It never switches to another voice source.
- Conversation mode requires an explicit microphone start. Enabling it only permits listening to resume after speech; playback pauses recognition to prevent the microphone from transcribing synthesized speech.

## Decisions

### Why pronunciation follows cleanup

Conversation and read-aloud share a speech-only copy. Expand numbers, dates and technical names after removing code and links so discarded content cannot influence the language choice. Keep raw provider input and the original message intact. The client needs the words before sentence splitting and echo comparison, including for browser voices that never contact the server. When a short selection contains only measurements or names, use the local voice language or the device language as a hint.

### Why Chinese keeps English acronyms in Latin letters

Chinese speakers say API or OpenAI in English, and Chinese voices read Latin letters that way, including Kokoro, which sends them to eSpeak as English. Spelling them with similar-sounding characters makes the voice read unrelated Mandarin words. Only names with an established Chinese word, such as 安卓, are replaced. Japanese and Korean write acronyms in their own script, so those tables stay.

### Why eligibility is checked at playback

Claims, summarization, voice discovery, and synthesis can finish after the app backgrounds. Checking only when a reply arrives permits a delayed background start on native mobile. Native app lifecycle is needed because document visibility alone is not dependable in every WebView. Background eligibility is restricted only in the native mobile shell so web and desktop users can keep listening while working elsewhere.

### Why recognition starts directly and not after a permission preflight

Recognition starts synchronously in the user gesture path to preserve mobile Safari's permission eligibility. Embedded runtimes can omit `mediaDevices` or reject a `getUserMedia` preflight while recognition can still request permission itself; explicit permission preparation remains separate, and resume assumes permission is already granted.

### Why audio unlock uses a gesture and not a playback retry

Audio context resume and explicit unlock run from a user gesture to satisfy browser autoplay restrictions. Unlock plays silent audio and speaks a silent mobile utterance so later synthesis can proceed; synthesis also leaves 50 ms after context resume for audio readiness.

Local Preview and manual Read Aloud resume the shared context and schedule a silent buffer during the tap. Summarization and synthesis can outlast that gesture. Audible playback still waits for the playback guard and audio focus.

### Why sanitization preserves inline words and not code blocks

Sanitization supplies speakable text when server summarization is skipped. Fenced code is unreadable aloud, but inline code often contains meaningful words such as a branch name. Absolute paths are removed while interword slashes in names such as `iOS/Android` and `origin/main` remain speech.

### Why speech keeps line boundaries and not flattened whitespace

Headings and list items need their line breaks because TTS chunking uses them as hard boundaries. Lines ending in a letter or digit also receive a period because browser synthesis and macOS `say` can treat a bare newline as a space and run adjacent items together.
