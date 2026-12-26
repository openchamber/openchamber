import { DEFAULT_LOCALE, readStoredLocale, type Locale } from './runtime';

type BootstrapMessages = {
  connectionError: string;
  disconnected: string;
  startupLoadFailed: string;
  reload: string;
};

const EN_MESSAGES: BootstrapMessages = {
  connectionError: 'Connection error',
  disconnected: 'Disconnected',
  startupLoadFailed: "OpenChamber didn't load",
  reload: "Reload",
};

const FR_MESSAGES: BootstrapMessages = {
  connectionError: 'Erreur de connexion',
  disconnected: 'Déconnecté',
  startupLoadFailed: "OpenChamber ne s'est pas chargé",
  reload: "Recharger",
};

const NL_MESSAGES: BootstrapMessages = {
  connectionError: 'Verbindingsfout',
  disconnected: 'Verbinding verbroken',
  startupLoadFailed: "OpenChamber is niet geladen",
  reload: "Herladen",
};

const ZH_CN_MESSAGES: BootstrapMessages = {
  connectionError: '连接错误',
  disconnected: '已断开连接',
  startupLoadFailed: "OpenChamber 未能加载",
  reload: "重新加载",
};

const ZH_TW_MESSAGES: BootstrapMessages = {
  connectionError: '連線錯誤',
  disconnected: '已中斷連線',
  startupLoadFailed: "OpenChamber 未能載入",
  reload: "重新載入",
};

const UK_MESSAGES: BootstrapMessages = {
  connectionError: 'Помилка підключення',
  disconnected: 'Відключено',
  startupLoadFailed: "OpenChamber не завантажився",
  reload: "Перезавантажити",
};

const ES_MESSAGES: BootstrapMessages = {
  connectionError: 'Error de conexión',
  disconnected: 'Desconectado',
  startupLoadFailed: "OpenChamber no se cargó",
  reload: "Recargar",
};

const PT_BR_MESSAGES: BootstrapMessages = {
  connectionError: 'Erro de conexão',
  disconnected: 'Desconectado',
  startupLoadFailed: "O OpenChamber não carregou",
  reload: "Recarregar",
};

const KO_MESSAGES: BootstrapMessages = {
  connectionError: '연결 오류',
  disconnected: '연결 끊김',
  startupLoadFailed: "OpenChamber를 불러오지 못했습니다",
  reload: "새로고침",
};

const PL_MESSAGES: BootstrapMessages = {
  connectionError: 'Błąd połączenia',
  disconnected: 'Rozłączono',
  startupLoadFailed: "OpenChamber się nie wczytał",
  reload: "Odśwież",
};

const JA_MESSAGES: BootstrapMessages = {
  connectionError: '接続エラー',
  disconnected: '切断されました',
  startupLoadFailed: "OpenChamber を読み込めませんでした",
  reload: "再読み込み",
};

const DE_MESSAGES: BootstrapMessages = {
  connectionError: 'Verbindungsfehler',
  disconnected: 'Verbindung getrennt',
  startupLoadFailed: "OpenChamber wurde nicht geladen",
  reload: "Neu laden",
};

const TR_MESSAGES: BootstrapMessages = {
  connectionError: 'Bağlantı hatası',
  disconnected: 'Bağlantı kesildi',
  startupLoadFailed: "OpenChamber yüklenemedi",
  reload: "Yeniden yükle",
};

const AR_MESSAGES: BootstrapMessages = {
  connectionError: 'خطأ في الاتصال',
  disconnected: 'انقطع الاتصال',
  startupLoadFailed: "تعذّر تحميل OpenChamber",
  reload: "إعادة التحميل",
};

const HE_MESSAGES: BootstrapMessages = {
  connectionError: 'שגיאת חיבור',
  disconnected: 'החיבור נותק',
  startupLoadFailed: "OpenChamber לא נטען",
  reload: "טען מחדש",
};

const IT_MESSAGES: BootstrapMessages = {
  connectionError: 'Errore di connessione',
  disconnected: 'Disconnesso',
  startupLoadFailed: "Impossibile caricare OpenChamber",
  reload: "Ricarica",
};

const GL_MESSAGES: BootstrapMessages = {
  connectionError: 'Erro de conexión',
  disconnected: 'Desconectado',
  startupLoadFailed: 'OpenChamber non se cargou',
  reload: 'Recargar',
};

export const getBootstrapMessages = (locale: Locale): BootstrapMessages => {
  return BOOTSTRAP_MESSAGES[locale];
};

const BOOTSTRAP_MESSAGES: Record<Locale, BootstrapMessages> = {
  en: EN_MESSAGES,
  de: DE_MESSAGES,
  fr: FR_MESSAGES,
  nl: NL_MESSAGES,
  'zh-CN': ZH_CN_MESSAGES,
  'zh-TW': ZH_TW_MESSAGES,
  uk: UK_MESSAGES,
  es: ES_MESSAGES,
  'pt-BR': PT_BR_MESSAGES,
  ko: KO_MESSAGES,
  pl: PL_MESSAGES,
  ja: JA_MESSAGES,
  tr: TR_MESSAGES,
  ar: AR_MESSAGES,
  he: HE_MESSAGES,
  it: IT_MESSAGES,
  gl: GL_MESSAGES,
};

export const readStoredLocaleForBootstrap = (): Locale => readStoredLocale() ?? DEFAULT_LOCALE;
