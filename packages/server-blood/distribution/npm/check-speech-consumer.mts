import { Pcm16MonoResampler, pcm16ToWav, pcm16leToFloat32 } from '@openchamber/web/server/lib/dictation/audio.js';
import { BufferedTranscriptionSession } from '@openchamber/web/server/lib/dictation/buffered-session.js';
import { OpenAICompatibleTranscriptionSession } from '@openchamber/web/server/lib/dictation/openai-compatible-session.js';
import { OpenCodeTranscriptionSession } from '@openchamber/web/server/lib/dictation/opencode-session.js';
import { PendingTranscriptionSession } from '@openchamber/web/server/lib/dictation/pending-session.js';
import { DictationStreamManager, type DictationStreamMessage } from '@openchamber/web/server/lib/dictation/stream-manager.js';
import { resumeOptionsOf, sameResumeOptions } from '@openchamber/web/server/lib/dictation/stream-resume-options.js';
import { createTranscriptCorrector } from '@openchamber/web/server/lib/dictation/transcript-correction.js';
import { normalizeCustomOpenAIBaseURL } from '@openchamber/web/server/lib/tts/base-url.js';
import { detectSayTtsCapability } from '@openchamber/web/server/lib/tts/capability-runtime.js';
import { createEndpointPathFetch } from '@openchamber/web/server/lib/tts/endpoint-path.js';
import { ttsService, transcribeAudio, TTS_VOICES } from '@openchamber/web/server/lib/tts/index.js';
import { failureStatus, keyedCallFailure } from '@openchamber/web/server/lib/tts/keyed-call.js';
import { pickVoiceForLanguage, detectTextLanguage } from '@openchamber/web/server/lib/tts/language-detect.js';
import { loadOpenAI } from '@openchamber/web/server/lib/tts/openai-sdk.js';
import { generateOpenCodeSpeech, transcribeWithOpenCode } from '@openchamber/web/server/lib/tts/opencode-voice.js';
import { describeKeyProviders } from '@openchamber/web/server/lib/tts/provider-keys.js';
import type { SpeechOptions } from '@openchamber/web/server/lib/tts/service.js';
import type { TranscribeAudioOptions } from '@openchamber/web/server/lib/tts/stt.js';
import { approveSpeechServer } from '@openchamber/web/server/lib/tts/voice-keys.js';
import { listCustomServerVoices } from '@openchamber/web/server/lib/tts/voices.js';

export async function speech(input: SpeechOptions, audio: TranscribeAudioOptions, signal: AbortSignal) {
  const session: BufferedTranscriptionSession = new OpenAICompatibleTranscriptionSession({ ...audio, baseURL: audio.baseURL });
  const pending = new PendingTranscriptionSession({ connect: async () => ({ session }) });
  const events: DictationStreamMessage[] = [];
  const manager = new DictationStreamManager({ emit: m => events.push(m), createSttSession: async () => ({ session: pending }),
    correctTranscript: createTranscriptCorrector({ generate: async ({ prompt }) => ({ text: prompt }) }) });
  const remote = new OpenCodeTranscriptionSession({ model: 'test/model' });
  session.on('transcript', ({ transcript }) => remote.emit('error', new Error(transcript)));
  const pcm = new Pcm16MonoResampler({ inputRate: 44100, outputRate: 16000 }).processChunk(audio.audioBuffer);
  const wav: Buffer<ArrayBuffer> = pcm16ToWav([pcm], 16000);
  const samples: Float32Array<ArrayBuffer> = pcm16leToFloat32(pcm);
  const stream: typeof fetch = createEndpointPathFetch({ defaultPath: '/a', endpointPath: '/b' });
  const text: string = await transcribeAudio(audio);
  const detected = detectTextLanguage(text);
  const words: number | undefined = detected.latinEvidence?.words;
  const selected = pickVoiceForLanguage(detected.language, (await detectSayTtsCapability(process)).voices);
  const voice = selected ?? TTS_VOICES[0];
  const server = normalizeCustomOpenAIBaseURL(input.baseURL).value ?? '';
  const sdk = new (await loadOpenAI())({ fetch: stream });
  const same = sameResumeOptions(resumeOptionsOf({}), resumeOptionsOf({ language: 'en' }));
  return { manager, events, samples, sdk, same, words, approval: approveSpeechServer(server, 'test'),
    providers: await describeKeyProviders(server), list: await listCustomServerVoices(server),
    error: keyedCallFailure('speech', failureStatus.parse({status: 400}).status), audio: await ttsService.generateSpeechStream(input),
    speech: await generateOpenCodeSpeech({ model: 'test/model', text, signal, voice }),
    transcript: await transcribeWithOpenCode({ model: 'test/model', wav, signal }) };
}
