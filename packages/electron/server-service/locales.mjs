import { normalizeMenuLocale } from '../menu-locales.mjs';

const SERVER_SERVICE_LOCALE_DICTIONARIES = {
  en: {
    quitAndStop: 'Quit and Stop Server',
    olderServerTitle: 'An older OpenChamber server is still running',
    olderServerBody: 'This version cannot use the same data at the same time. Stop it where it was started, or run “openchamber stop” in a terminal, then open OpenChamber again.',
  },
  ar: {
    quitAndStop: 'إنهاء وإيقاف الخادم',
    olderServerTitle: 'لا يزال خادم OpenChamber أقدم قيد التشغيل',
    olderServerBody: 'لا يمكن لهذا الإصدار استخدام البيانات نفسها في الوقت ذاته. أوقفه من حيث بدأ تشغيله، أو نفّذ “openchamber stop” في الطرفية، ثم افتح OpenChamber مرة أخرى.',
  },
  de: {
    quitAndStop: 'Beenden und Server stoppen',
    olderServerTitle: 'Ein älterer OpenChamber-Server läuft noch',
    olderServerBody: 'Diese Version kann dieselben Daten nicht gleichzeitig verwenden. Stoppen Sie ihn dort, wo er gestartet wurde, oder führen Sie im Terminal „openchamber stop“ aus und öffnen Sie OpenChamber erneut.',
  },
  es: {
    quitAndStop: 'Salir y detener el servidor',
    olderServerTitle: 'Sigue en marcha un servidor de OpenChamber anterior',
    olderServerBody: 'Esta versión no puede usar los mismos datos a la vez. Deténgalo donde se inició o ejecute «openchamber stop» en una terminal y vuelva a abrir OpenChamber.',
  },
  fr: {
    quitAndStop: 'Quitter et arrêter le serveur',
    olderServerTitle: 'Un ancien serveur OpenChamber est toujours en cours d’exécution',
    olderServerBody: 'Cette version ne peut pas utiliser les mêmes données en même temps. Arrêtez-le là où il a été lancé, ou exécutez « openchamber stop » dans un terminal, puis rouvrez OpenChamber.',
  },
  gl: {
    quitAndStop: 'Saír e deter o servidor',
    olderServerTitle: 'Segue en marcha un servidor de OpenChamber anterior',
    olderServerBody: 'Esta versión non pode usar os mesmos datos á vez. Detéñao onde se iniciou ou execute «openchamber stop» nun terminal e volva abrir OpenChamber.',
  },
  he: {
    quitAndStop: 'יציאה ועצירת השרת',
    olderServerTitle: 'שרת OpenChamber ישן עדיין פועל',
    olderServerBody: 'גרסה זו אינה יכולה להשתמש באותם נתונים בו-זמנית. עצרו אותו במקום שבו הופעל, או הריצו “openchamber stop” במסוף, ואז פתחו שוב את OpenChamber.',
  },
  it: {
    quitAndStop: 'Esci e arresta il server',
    olderServerTitle: 'Un server OpenChamber precedente è ancora in esecuzione',
    olderServerBody: 'Questa versione non può usare gli stessi dati contemporaneamente. Arrestalo dove è stato avviato oppure esegui “openchamber stop” in un terminale, poi riapri OpenChamber.',
  },
  ja: {
    quitAndStop: '終了してサーバーを停止',
    olderServerTitle: '古い OpenChamber サーバーがまだ動作しています',
    olderServerBody: 'このバージョンは同じデータを同時に使用できません。起動した場所で停止するか、ターミナルで「openchamber stop」を実行してから、OpenChamber をもう一度開いてください。',
  },
  ko: {
    quitAndStop: '종료하고 서버 중지',
    olderServerTitle: '이전 버전의 OpenChamber 서버가 아직 실행 중입니다',
    olderServerBody: '이 버전은 같은 데이터를 동시에 사용할 수 없습니다. 시작한 곳에서 서버를 중지하거나 터미널에서 “openchamber stop”을 실행한 다음 OpenChamber를 다시 여세요.',
  },
  nl: {
    quitAndStop: 'Stoppen en server stoppen',
    olderServerTitle: 'Er draait nog een oudere OpenChamber-server',
    olderServerBody: 'Deze versie kan dezelfde gegevens niet tegelijk gebruiken. Stop de server waar die is gestart, of voer “openchamber stop” uit in een terminal en open OpenChamber opnieuw.',
  },
  pl: {
    quitAndStop: 'Zakończ i zatrzymaj serwer',
    olderServerTitle: 'Starszy serwer OpenChamber nadal działa',
    olderServerBody: 'Ta wersja nie może jednocześnie korzystać z tych samych danych. Zatrzymaj go tam, gdzie został uruchomiony, lub wykonaj „openchamber stop” w terminalu, a potem otwórz OpenChamber ponownie.',
  },
  'pt-BR': {
    quitAndStop: 'Sair e parar o servidor',
    olderServerTitle: 'Um servidor OpenChamber mais antigo ainda está em execução',
    olderServerBody: 'Esta versão não pode usar os mesmos dados ao mesmo tempo. Pare-o onde foi iniciado ou execute “openchamber stop” em um terminal e abra o OpenChamber novamente.',
  },
  tr: {
    quitAndStop: 'Çık ve sunucuyu durdur',
    olderServerTitle: 'Daha eski bir OpenChamber sunucusu hâlâ çalışıyor',
    olderServerBody: 'Bu sürüm aynı verileri aynı anda kullanamaz. Sunucuyu başlatıldığı yerde durdurun veya bir terminalde “openchamber stop” komutunu çalıştırın, ardından OpenChamber\'ı yeniden açın.',
  },
  uk: {
    quitAndStop: 'Вийти й зупинити сервер',
    olderServerTitle: 'Досі працює старіший сервер OpenChamber',
    olderServerBody: 'Ця версія не може одночасно користуватися тими самими даними. Зупиніть його там, де запустили, або виконайте в терміналі «openchamber stop», а потім знову відкрийте OpenChamber.',
  },
  'zh-CN': {
    quitAndStop: '退出并停止服务器',
    olderServerTitle: '旧版 OpenChamber 服务器仍在运行',
    olderServerBody: '此版本无法同时使用相同的数据。请在启动它的位置将其停止，或在终端中运行“openchamber stop”，然后重新打开 OpenChamber。',
  },
  'zh-TW': {
    quitAndStop: '退出並停止伺服器',
    olderServerTitle: '舊版 OpenChamber 伺服器仍在執行',
    olderServerBody: '此版本無法同時使用相同的資料。請在啟動它的位置將其停止，或在終端機中執行「openchamber stop」，然後重新開啟 OpenChamber。',
  },
};

export const serverServiceLabel = (locale, key) => SERVER_SERVICE_LOCALE_DICTIONARIES[normalizeMenuLocale(locale)]?.[key]
  ?? SERVER_SERVICE_LOCALE_DICTIONARIES.en[key];
