import { useConfigStore } from '@/stores/useConfigStore';
import type { SettingsSearchItem } from './search';

export const VOICE_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  { id: 'voice.input', page: 'voice', titleKey: 'settings.voice.page.field.enableVoiceInput', keywords: ['microphone', 'dictation', 'misheard', 'correct', 'small model'] },
  { id: 'voice.conversation', page: 'voice', titleKey: 'voice.chat.mode', keywords: ['conversation', 'hands free', 'voice', 'microphone'] },
  { id: 'voice.preferences', page: 'voice', titleKey: 'settings.voice.page.assistant', keywords: ['speech rate', 'speech pitch', 'speech volume', 'voice preferences'] },
  {
    id: 'voice.languages', page: 'voice', titleKey: 'settings.voice.page.byLanguage',
    keywords: ['match language', 'add language', 'match voice to text language'],
    isAvailable: (ctx) => {
      const { voiceProvider } = ctx.voiceSettings ?? useConfigStore.getState();
      return voiceProvider === 'local' || voiceProvider === 'say';
    },
  },
  { id: 'voice.tts-provider', page: 'voice', titleKey: 'settings.voice.page.speech', keywords: ['tts', 'provider', 'opencode', 'speech model', 'kokoro', 'supertonic', 'holos', 'qwen', 'download', 'markdown', 'tts input mode'] },
  {
    id: 'voice.playback',
    page: 'voice',
    titleKey: 'settings.voice.page.messages',
    keywords: ['tts', 'read aloud', 'voice', 'message'],
  },
  {
    id: 'voice.auto-read-aloud',
    page: 'voice',
    titleKey: 'settings.voice.page.field.autoReadAloud',
    descriptionKey: 'settings.voice.page.tooltip.autoReadAloud',
    keywords: ['tts', 'read aloud', 'automatic', 'auto', 'speech', 'finished', 'reply'],
  },
  {
    id: 'voice.speech-recognition',
    page: 'voice',
    titleKey: 'settings.voice.page.section.speechRecognition',
    keywords: ['stt', 'dictation', 'provider', 'transcribe', 'whisper', 'parakeet', 'qwen', 'opencode', 'transcription model'],
  },
  {
    id: 'voice.dictation-auto-send',
    page: 'voice',
    titleKey: 'settings.voice.page.field.dictationAutoSend',
    descriptionKey: 'settings.voice.page.field.dictationAutoSendInfo',
    keywords: ['dictation', 'voice input', 'send', 'submit', 'automatic'],
  },
  {
    id: 'voice.tts-endpoint-path',
    page: 'voice',
    titleKey: 'settings.voice.page.field.endpointPath',
    descriptionKey: 'settings.voice.page.field.endpointPathHint',
    keywords: ['tts', 'read aloud', 'endpoint path', 'custom endpoint', 'resource path'],
    isAvailable: (ctx) => {
      const state = ctx.voiceSettings ?? useConfigStore.getState();
      return state.voiceProvider === 'openai-compatible';
    },
  },
  {
    id: 'voice.opencode-speech-model',
    page: 'voice',
    titleKey: 'settings.voice.page.field.model',
    keywords: ['opencode', 'tts', 'speech model', 'read aloud', 'voice'],
    isAvailable: (ctx) => {
      const state = ctx.voiceSettings ?? useConfigStore.getState();
      return state.voiceProvider === 'opencode';
    },
  },
  {
    id: 'voice.opencode-transcription-model',
    page: 'voice',
    titleKey: 'settings.voice.page.field.model',
    keywords: ['opencode', 'stt', 'transcription model', 'dictation', 'voice'],
    isAvailable: (ctx) => {
      const state = ctx.voiceSettings ?? useConfigStore.getState();
      return state.sttProvider === 'opencode';
    },
  },
  {
    id: 'voice.stt-endpoint-path',
    page: 'voice',
    titleKey: 'settings.voice.page.field.endpointPath',
    descriptionKey: 'settings.voice.page.field.endpointPathHint',
    keywords: ['stt', 'dictation', 'endpoint path', 'custom endpoint', 'resource path'],
    isAvailable: (ctx) => {
      const state = ctx.voiceSettings ?? useConfigStore.getState();
      return state.sttProvider === 'openai-compatible';
    },
  },
  {
    id: 'voice.stt-prompt',
    page: 'voice',
    titleKey: 'settings.voice.page.field.sttPrompt',
    descriptionKey: 'settings.voice.page.field.sttPromptHint',
    keywords: ['stt', 'dictation', 'prompt', 'vocabulary', 'terms', 'languages', 'whisper'],
    isAvailable: (ctx) => {
      const state = ctx.voiceSettings ?? useConfigStore.getState();
      return state.sttProvider !== 'local';
    },
  },
];
