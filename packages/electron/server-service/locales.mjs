import { normalizeMenuLocale } from '../menu-locales.mjs';

const SERVER_SERVICE_LOCALE_DICTIONARIES = {
  en: {
    quitAndStop: 'Quit and Stop Server',
  },
  ar: {
    quitAndStop: 'إنهاء وإيقاف الخادم',
  },
  de: {
    quitAndStop: 'Beenden und Server stoppen',
  },
  es: {
    quitAndStop: 'Salir y detener el servidor',
  },
  fr: {
    quitAndStop: 'Quitter et arrêter le serveur',
  },
  gl: {
    quitAndStop: 'Saír e deter o servidor',
  },
  he: {
    quitAndStop: 'יציאה ועצירת השרת',
  },
  it: {
    quitAndStop: 'Esci e arresta il server',
  },
  ja: {
    quitAndStop: '終了してサーバーを停止',
  },
  ko: {
    quitAndStop: '종료하고 서버 중지',
  },
  nl: {
    quitAndStop: 'Stoppen en server stoppen',
  },
  pl: {
    quitAndStop: 'Zakończ i zatrzymaj serwer',
  },
  'pt-BR': {
    quitAndStop: 'Sair e parar o servidor',
  },
  tr: {
    quitAndStop: 'Çık ve sunucuyu durdur',
  },
  uk: {
    quitAndStop: 'Вийти й зупинити сервер',
  },
  'zh-CN': {
    quitAndStop: '退出并停止服务器',
  },
  'zh-TW': {
    quitAndStop: '退出並停止伺服器',
  },
};

export const serverServiceLabel = (locale, key) => SERVER_SERVICE_LOCALE_DICTIONARIES[normalizeMenuLocale(locale)]?.[key]
  ?? SERVER_SERVICE_LOCALE_DICTIONARIES.en[key];
