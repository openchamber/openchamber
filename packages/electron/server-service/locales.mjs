import { normalizeMenuLocale } from '../menu-locales.mjs';

export const SERVER_SERVICE_LOCALE_DICTIONARIES = {
  en: {
    quitAndStop: 'Quit and Stop Server',
    quit: 'Quit',
    backgroundTitle: 'OpenChamber keeps working in the background',
    backgroundDetail: 'Agents, schedules and remote access keep running after you quit. To stop them too, choose Quit and Stop Server here, in the app menu or in Settings.',
  },
  ar: {
    quitAndStop: 'إنهاء وإيقاف الخادم',
    quit: 'إنهاء',
    backgroundTitle: 'يواصل OpenChamber العمل في الخلفية',
    backgroundDetail: 'يستمر الوكلاء والمهام المجدولة والوصول عن بُعد في العمل بعد الإنهاء. لإيقافها أيضًا، اختر إنهاء وإيقاف الخادم هنا أو في قائمة التطبيق أو في الإعدادات.',
  },
  de: {
    quitAndStop: 'Beenden und Server stoppen',
    quit: 'Beenden',
    backgroundTitle: 'OpenChamber arbeitet im Hintergrund weiter',
    backgroundDetail: 'Agenten, Zeitpläne und der Fernzugriff laufen nach dem Beenden weiter. Um auch sie zu stoppen, wähle hier, im App-Menü oder in den Einstellungen Beenden und Server stoppen.',
  },
  es: {
    quitAndStop: 'Salir y detener el servidor',
    quit: 'Salir',
    backgroundTitle: 'OpenChamber sigue trabajando en segundo plano',
    backgroundDetail: 'Los agentes, las tareas programadas y el acceso remoto siguen funcionando después de salir. Para detenerlos también, elige Salir y detener el servidor aquí, en el menú de la app o en Ajustes.',
  },
  fr: {
    quitAndStop: 'Quitter et arrêter le serveur',
    quit: 'Quitter',
    backgroundTitle: 'OpenChamber continue de travailler en arrière-plan',
    backgroundDetail: "Les agents, les tâches planifiées et l'accès à distance continuent après la fermeture. Pour les arrêter aussi, choisissez Quitter et arrêter le serveur ici, dans le menu de l'app ou dans les Réglages.",
  },
  he: {
    quitAndStop: 'יציאה ועצירת השרת',
    quit: 'יציאה',
    backgroundTitle: 'OpenChamber ממשיך לעבוד ברקע',
    backgroundDetail: 'סוכנים, משימות מתוזמנות וגישה מרחוק ממשיכים לפעול אחרי היציאה. כדי לעצור גם אותם, בחרו יציאה ועצירת השרת כאן, בתפריט האפליקציה או בהגדרות.',
  },
  ja: {
    quitAndStop: '終了してサーバーを停止',
    quit: '終了',
    backgroundTitle: 'OpenChamber はバックグラウンドで動作を続けます',
    backgroundDetail: '終了後もエージェント、スケジュール、リモートアクセスは動き続けます。これらも止めるには、ここ、アプリのメニュー、または設定で「終了してサーバーを停止」を選んでください。',
  },
  ko: {
    quitAndStop: '종료하고 서버 중지',
    quit: '종료',
    backgroundTitle: 'OpenChamber가 백그라운드에서 계속 작동합니다',
    backgroundDetail: '종료한 뒤에도 에이전트, 예약 작업, 원격 접속은 계속 실행됩니다. 이것들도 멈추려면 여기, 앱 메뉴 또는 설정에서 종료하고 서버 중지를 선택하세요.',
  },
  nl: {
    quitAndStop: 'Stoppen en server stoppen',
    quit: 'Stoppen',
    backgroundTitle: 'OpenChamber blijft op de achtergrond werken',
    backgroundDetail: 'Agents, planningen en externe toegang blijven draaien nadat je stopt. Om ook die te stoppen, kies je hier, in het app-menu of in Instellingen voor Stoppen en server stoppen.',
  },
  pl: {
    quitAndStop: 'Zakończ i zatrzymaj serwer',
    quit: 'Zakończ',
    backgroundTitle: 'OpenChamber działa dalej w tle',
    backgroundDetail: 'Agenci, zaplanowane zadania i dostęp zdalny działają dalej po zamknięciu. Aby je też zatrzymać, wybierz Zakończ i zatrzymaj serwer tutaj, w menu aplikacji lub w Ustawieniach.',
  },
  'pt-BR': {
    quitAndStop: 'Sair e parar o servidor',
    quit: 'Sair',
    backgroundTitle: 'O OpenChamber continua trabalhando em segundo plano',
    backgroundDetail: 'Agentes, agendamentos e acesso remoto continuam rodando depois que você sai. Para pará-los também, escolha Sair e parar o servidor aqui, no menu do app ou em Configurações.',
  },
  tr: {
    quitAndStop: 'Çık ve sunucuyu durdur',
    quit: 'Çık',
    backgroundTitle: 'OpenChamber arka planda çalışmaya devam ediyor',
    backgroundDetail: 'Çıktıktan sonra ajanlar, zamanlanmış görevler ve uzaktan erişim çalışmaya devam eder. Bunları da durdurmak için burada, uygulama menüsünde veya Ayarlar içinde Çık ve sunucuyu durdur seçeneğini kullanın.',
  },
  uk: {
    quitAndStop: 'Вийти й зупинити сервер',
    quit: 'Вийти',
    backgroundTitle: 'OpenChamber працює далі у фоні',
    backgroundDetail: 'Агенти, розклади й віддалений доступ працюють і після виходу. Щоб зупинити й їх, виберіть «Вийти й зупинити сервер» тут, у меню застосунку або в Налаштуваннях.',
  },
  'zh-CN': {
    quitAndStop: '退出并停止服务器',
    quit: '退出',
    backgroundTitle: 'OpenChamber 会在后台继续工作',
    backgroundDetail: '退出后，智能体、计划任务和远程访问会继续运行。如果也要停止它们，请在这里、应用菜单或设置中选择退出并停止服务器。',
  },
  'zh-TW': {
    quitAndStop: '退出並停止伺服器',
    quit: '退出',
    backgroundTitle: 'OpenChamber 會在背景繼續運作',
    backgroundDetail: '退出後，代理程式、排程與遠端存取會繼續執行。若也要停止它們，請在這裡、應用程式選單或設定中選擇「退出並停止伺服器」。',
  },
};

export const serverServiceLabel = (locale, key) => SERVER_SERVICE_LOCALE_DICTIONARIES[normalizeMenuLocale(locale)]?.[key]
  ?? SERVER_SERVICE_LOCALE_DICTIONARIES.en[key];

export const backgroundQuitLabels = (locale) => ({
  title: serverServiceLabel(locale, 'backgroundTitle'),
  detail: serverServiceLabel(locale, 'backgroundDetail'),
  quit: serverServiceLabel(locale, 'quit'),
  quitAndStop: serverServiceLabel(locale, 'quitAndStop'),
});
