import { isString } from '../shared/object-guards.js';
import type { SpeechTranscriptionParams } from 'openai';
import { clientOptions, mediaType } from '../../speech-sdk.js';
import type { TranscribeAudioOptions } from '../../../contracts/lib/tts/stt.js';
import { echoesKey, failureStatus, keyedCallFailure, keyedCallRefused } from './keyed-call.js';
import { loadOpenAI } from './openai-sdk.js';
export type { TranscribeAudioOptions } from '../../../contracts/lib/tts/stt.js';

export async function transcribeAudio(input: TranscribeAudioOptions) {
  const options = clientOptions(input, true);
  const SDK = await loadOpenAI();
  const client = new SDK(options);
  const { audioBuffer, mimeType, model, language, prompt, providerKey } = input;
  const file = await SDK.toFile(audioBuffer, `audio.${mediaType(mimeType || '', true)}`, { type: mimeType });
  const params: SpeechTranscriptionParams = { file, model, response_format: 'json' };
  if (language) params.language = language;
  if (prompt) params.prompt = prompt;
  let response;
  try { response = await client.audio.transcriptions.create(params); }
  catch (error) {
    if (!providerKey) throw error;
    throw keyedCallFailure('Transcription', failureStatus.safeParse(error).data?.status);
  }
  const text = response.text ?? '';
  if (providerKey && (!isString(text) || echoesKey(providerKey, text))) throw keyedCallRefused('Transcription');
  return text;
}
