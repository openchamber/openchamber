
const en = {
  readyTitle: '{agent_name} is ready',
  readyMessage: '{model_name} completed the task',
  errorTitle: 'Tool error',
  errorBody: 'An error occurred',
  questionTitle: 'Input needed',
  questionBody: 'Agent is waiting for your response',
  permissionTitle: 'Permission required',
  permissionBody: 'Agent is waiting for your approval',
  planModeTitle: 'Switch to plan mode',
  buildModeTitle: 'Switch to build mode',
  reviewCleanTitle: 'Review finished',
  reviewCleanBody: 'No findings left',
  reviewDisputedTitle: 'Review needs your decision',
  reviewDisputedBody: 'Some findings are still disputed',
  reviewLimitTitle: 'Review stopped after five rounds',
  reviewLimitBody: 'Findings are still open',
  reviewFailedTitle: 'Review failed',
  goalCompleteTitle: 'Goal complete',
  goalBudgetTitle: 'Goal budget reached',
  goalBlockedTitle: 'Goal blocked',
  shareAnswerTitle: '{label} answered “{title}”',
  shareAnswersTitle: '{count} answers to shared pages',
};

const de = {
  readyTitle: '{agent_name} ist bereit',
  readyMessage: '{model_name} hat die Aufgabe abgeschlossen',
  errorTitle: 'Werkzeugfehler',
  errorBody: 'Ein Fehler ist aufgetreten',
  questionTitle: 'Eingabe erforderlich',
  questionBody: 'Der Agent wartet auf deine Antwort',
  permissionTitle: 'Berechtigung erforderlich',
  permissionBody: 'Der Agent wartet auf deine Freigabe',
  planModeTitle: 'Zum Planmodus wechseln',
  buildModeTitle: 'Zum Build-Modus wechseln',
  reviewCleanTitle: 'Review abgeschlossen',
  reviewCleanBody: 'Keine offenen Befunde',
  reviewDisputedTitle: 'Review braucht deine Entscheidung',
  reviewDisputedBody: 'Einige Befunde sind noch strittig',
  reviewLimitTitle: 'Review nach fünf Runden beendet',
  reviewLimitBody: 'Es sind noch Befunde offen',
  reviewFailedTitle: 'Review fehlgeschlagen',
  goalCompleteTitle: 'Ziel abgeschlossen',
  goalBudgetTitle: 'Budget des Ziels erreicht',
  goalBlockedTitle: 'Ziel blockiert',
  shareAnswerTitle: '{label} hat auf „{title}“ geantwortet',
  shareAnswersTitle: '{count} Antworten auf geteilte Seiten',
};

const fr = {
  readyTitle: '{agent_name} est prêt',
  readyMessage: '{model_name} a terminé la tâche',
  errorTitle: "Erreur d'outil",
  errorBody: 'Une erreur est survenue',
  questionTitle: 'Entrée nécessaire',
  questionBody: "L'agent attend votre réponse",
  permissionTitle: 'Autorisation requise',
  permissionBody: "L'agent attend votre autorisation",
  planModeTitle: 'Passer en mode plan',
  buildModeTitle: 'Passer en mode build',
  reviewCleanTitle: 'Revue terminée',
  reviewCleanBody: 'Plus aucun point en suspens',
  reviewDisputedTitle: 'La revue attend ta décision',
  reviewDisputedBody: 'Certains points restent contestés',
  reviewLimitTitle: 'Revue arrêtée après cinq tours',
  reviewLimitBody: 'Des points restent ouverts',
  reviewFailedTitle: 'La revue a échoué',
  goalCompleteTitle: 'Objectif terminé',
  goalBudgetTitle: "Budget de l'objectif atteint",
  goalBlockedTitle: 'Objectif bloqué',
  shareAnswerTitle: '{label} a répondu à « {title} »',
  shareAnswersTitle: '{count} réponses aux pages partagées',
};

const nl = {
  readyTitle: '{agent_name} is gereed',
  readyMessage: '{model_name} heeft de taak voltooid',
  errorTitle: 'Toolfout',
  errorBody: 'Er is een fout opgetreden',
  questionTitle: 'Invoer nodig',
  questionBody: 'De agent wacht op je antwoord',
  permissionTitle: 'Toestemming vereist',
  permissionBody: 'De agent wacht op je goedkeuring',
  planModeTitle: 'Naar planmodus schakelen',
  buildModeTitle: 'Naar buildmodus schakelen',
  reviewCleanTitle: 'Review klaar',
  reviewCleanBody: 'Geen bevindingen meer',
  reviewDisputedTitle: 'Review wacht op je beslissing',
  reviewDisputedBody: 'Over sommige bevindingen is nog onenigheid',
  reviewLimitTitle: 'Review gestopt na vijf rondes',
  reviewLimitBody: 'Er staan nog bevindingen open',
  reviewFailedTitle: 'Review mislukt',
  goalCompleteTitle: 'Goal voltooid',
  goalBudgetTitle: 'Budget van goal bereikt',
  goalBlockedTitle: 'Goal geblokkeerd',
  shareAnswerTitle: '{label} heeft “{title}” beantwoord',
  shareAnswersTitle: '{count} antwoorden op gedeelde pagina’s',
};

const zhCN = {
  readyTitle: '{agent_name} 已完成',
  readyMessage: '{model_name} 已完成任务',
  errorTitle: '工具错误',
  errorBody: '发生错误',
  questionTitle: '需要输入',
  questionBody: '智能体正在等待你的回复',
  permissionTitle: '需要权限',
  permissionBody: '智能体正在等待你的批准',
  planModeTitle: '切换到 Plan 模式',
  buildModeTitle: '切换到 Build 模式',
  reviewCleanTitle: '审查完成',
  reviewCleanBody: '没有剩余问题',
  reviewDisputedTitle: '审查需要你来决定',
  reviewDisputedBody: '部分问题仍有争议',
  reviewLimitTitle: '审查在五轮后停止',
  reviewLimitBody: '仍有未解决的问题',
  reviewFailedTitle: '审查失败',
  goalCompleteTitle: '目标已完成',
  goalBudgetTitle: '目标已达预算',
  goalBlockedTitle: '目标已阻塞',
  shareAnswerTitle: '{label} 回复了“{title}”',
  shareAnswersTitle: '共享页面收到 {count} 条回复',
};

const zhTW = {
  readyTitle: '{agent_name} 已完成',
  readyMessage: '{model_name} 已完成任務',
  errorTitle: '工具錯誤',
  errorBody: '發生錯誤',
  questionTitle: '需要輸入',
  questionBody: '智慧體正在等待你的回覆',
  permissionTitle: '需要權限',
  permissionBody: '智慧體正在等待你的核准',
  planModeTitle: '切換到 Plan 模式',
  buildModeTitle: '切換到 Build 模式',
  reviewCleanTitle: '審查完成',
  reviewCleanBody: '沒有剩餘問題',
  reviewDisputedTitle: '審查需要你來決定',
  reviewDisputedBody: '部分問題仍有爭議',
  reviewLimitTitle: '審查在五輪後停止',
  reviewLimitBody: '仍有未解決的問題',
  reviewFailedTitle: '審查失敗',
  goalCompleteTitle: '目標已完成',
  goalBudgetTitle: '目標已達預算',
  goalBlockedTitle: '目標已受阻',
  shareAnswerTitle: '{label} 回覆了「{title}」',
  shareAnswersTitle: '分享頁面收到 {count} 則回覆',
};

const uk = {
  readyTitle: '{agent_name} готовий',
  readyMessage: '{model_name} виконав завдання',
  errorTitle: 'Помилка інструменту',
  errorBody: 'Сталася помилка',
  questionTitle: 'Потрібна відповідь',
  questionBody: 'Агент чекає на вашу відповідь',
  permissionTitle: 'Потрібен дозвіл',
  permissionBody: 'Агент чекає на ваше схвалення',
  planModeTitle: 'Перейти в режим планування',
  buildModeTitle: 'Перейти в режим збирання',
  reviewCleanTitle: 'Ревʼю завершено',
  reviewCleanBody: 'Зауважень не лишилось',
  reviewDisputedTitle: 'Ревʼю чекає твого рішення',
  reviewDisputedBody: 'Щодо деяких зауважень досі суперечка',
  reviewLimitTitle: 'Ревʼю зупинено після пʼяти кіл',
  reviewLimitBody: 'Зауваження ще відкриті',
  reviewFailedTitle: 'Ревʼю не вдалося',
  goalCompleteTitle: 'Ціль завершена',
  goalBudgetTitle: 'Бюджет цілі вичерпано',
  goalBlockedTitle: 'Ціль заблокована',
  shareAnswerTitle: '{label} відповідає на «{title}»',
  shareAnswersTitle: 'Відповідей на поширені сторінки: {count}',
};

const es = {
  readyTitle: '{agent_name} está listo',
  readyMessage: '{model_name} completó la tarea',
  errorTitle: 'Error de herramienta',
  errorBody: 'Se produjo un error',
  questionTitle: 'Entrada necesaria',
  questionBody: 'El agente espera tu respuesta',
  permissionTitle: 'Permiso necesario',
  permissionBody: 'El agente espera tu aprobación',
  planModeTitle: 'Cambiar al modo plan',
  buildModeTitle: 'Cambiar al modo build',
  reviewCleanTitle: 'Revisión terminada',
  reviewCleanBody: 'No quedan hallazgos',
  reviewDisputedTitle: 'La revisión necesita tu decisión',
  reviewDisputedBody: 'Algunos hallazgos siguen en disputa',
  reviewLimitTitle: 'Revisión detenida tras cinco rondas',
  reviewLimitBody: 'Todavía hay hallazgos abiertos',
  reviewFailedTitle: 'La revisión falló',
  goalCompleteTitle: 'Objetivo completado',
  goalBudgetTitle: 'Presupuesto del objetivo alcanzado',
  goalBlockedTitle: 'Objetivo bloqueado',
  shareAnswerTitle: '{label} respondió a «{title}»',
  shareAnswersTitle: '{count} respuestas a páginas compartidas',
};

const ptBR = {
  readyTitle: '{agent_name} está pronto',
  readyMessage: '{model_name} concluiu a tarefa',
  errorTitle: 'Erro de ferramenta',
  errorBody: 'Ocorreu um erro',
  questionTitle: 'Entrada necessária',
  questionBody: 'O agente está aguardando sua resposta',
  permissionTitle: 'Permissão necessária',
  permissionBody: 'O agente está aguardando sua aprovação',
  planModeTitle: 'Mudar para o modo plano',
  buildModeTitle: 'Mudar para o modo build',
  reviewCleanTitle: 'Revisão concluída',
  reviewCleanBody: 'Nenhum apontamento restante',
  reviewDisputedTitle: 'A revisão precisa da sua decisão',
  reviewDisputedBody: 'Alguns apontamentos ainda estão em disputa',
  reviewLimitTitle: 'Revisão parada após cinco rodadas',
  reviewLimitBody: 'Ainda há apontamentos em aberto',
  reviewFailedTitle: 'A revisão falhou',
  goalCompleteTitle: 'Objetivo concluído',
  goalBudgetTitle: 'Orçamento do objetivo atingido',
  goalBlockedTitle: 'Objetivo bloqueado',
  shareAnswerTitle: '{label} respondeu a “{title}”',
  shareAnswersTitle: '{count} respostas a páginas compartilhadas',
};

const ko = {
  readyTitle: '{agent_name} 준비 완료',
  readyMessage: '{model_name}이(가) 작업을 완료했습니다',
  errorTitle: '도구 오류',
  errorBody: '오류가 발생했습니다',
  questionTitle: '입력이 필요합니다',
  questionBody: '에이전트가 답변을 기다리고 있습니다',
  permissionTitle: '권한 필요',
  permissionBody: '에이전트가 승인을 기다리고 있습니다',
  planModeTitle: 'Plan 모드로 전환',
  buildModeTitle: 'Build 모드로 전환',
  reviewCleanTitle: '리뷰 완료',
  reviewCleanBody: '남은 지적 사항 없음',
  reviewDisputedTitle: '리뷰에 결정이 필요합니다',
  reviewDisputedBody: '일부 지적 사항에 아직 이견이 있습니다',
  reviewLimitTitle: '5회 반복 후 리뷰 중단',
  reviewLimitBody: '아직 열린 지적 사항이 있습니다',
  reviewFailedTitle: '리뷰 실패',
  goalCompleteTitle: '목표 완료됨',
  goalBudgetTitle: '목표 예산 도달',
  goalBlockedTitle: '목표 차단됨',
  shareAnswerTitle: '{label}님이 “{title}”에 답했습니다',
  shareAnswersTitle: '공유한 페이지에 답변 {count}개',
};

const pl = {
  readyTitle: '{agent_name} jest gotowy',
  readyMessage: '{model_name} zakończył zadanie',
  errorTitle: 'Błąd narzędzia',
  errorBody: 'Wystąpił błąd',
  questionTitle: 'Wymagane dane wejściowe',
  questionBody: 'Agent czeka na Twoją odpowiedź',
  permissionTitle: 'Wymagane uprawnienie',
  permissionBody: 'Agent czeka na Twoją zgodę',
  planModeTitle: 'Przełącz na tryb planowania',
  buildModeTitle: 'Przełącz na tryb budowania',
  reviewCleanTitle: 'Przegląd zakończony',
  reviewCleanBody: 'Nie zostały żadne uwagi',
  reviewDisputedTitle: 'Przegląd czeka na twoją decyzję',
  reviewDisputedBody: 'Część uwag jest nadal sporna',
  reviewLimitTitle: 'Przegląd zatrzymany po pięciu rundach',
  reviewLimitBody: 'Nadal są otwarte uwagi',
  reviewFailedTitle: 'Przegląd się nie powiódł',
  goalCompleteTitle: 'Cel ukończony',
  goalBudgetTitle: 'Budżet celu wyczerpany',
  goalBlockedTitle: 'Cel zablokowany',
  shareAnswerTitle: '{label} odpowiada na „{title}”',
  shareAnswersTitle: 'Odpowiedzi na udostępnione strony: {count}',
};

const ja = {
  readyTitle: '{agent_name} の準備ができました',
  readyMessage: '{model_name} がタスクを完了しました',
  errorTitle: 'ツールエラー',
  errorBody: 'エラーが発生しました',
  questionTitle: '入力が必要です',
  questionBody: 'エージェントが回答を待っています',
  permissionTitle: '権限が必要です',
  permissionBody: 'エージェントが承認を待っています',
  planModeTitle: 'Plan モードに切り替え',
  buildModeTitle: 'Build モードに切り替え',
  reviewCleanTitle: 'レビュー完了',
  reviewCleanBody: '残っている指摘はありません',
  reviewDisputedTitle: 'レビューにあなたの判断が必要です',
  reviewDisputedBody: '一部の指摘はまだ意見が分かれています',
  reviewLimitTitle: '5 回でレビューを停止しました',
  reviewLimitBody: '未解決の指摘があります',
  reviewFailedTitle: 'レビューに失敗しました',
  goalCompleteTitle: 'ゴール完了',
  goalBudgetTitle: 'ゴールの予算上限に到達',
  goalBlockedTitle: 'ゴールがブロック中',
  shareAnswerTitle: '{label} さんが「{title}」に回答しました',
  shareAnswersTitle: '共有ページへの回答 {count} 件',
};

const tr = {
  readyTitle: '{agent_name} hazır',
  readyMessage: '{model_name} görevi tamamladı',
  errorTitle: 'Araç hatası',
  errorBody: 'Bir hata oluştu',
  questionTitle: 'Girdi gerekiyor',
  questionBody: 'Ajan yanıtınızı bekliyor',
  permissionTitle: 'İzin gerekiyor',
  permissionBody: 'Ajan onayınızı bekliyor',
  planModeTitle: 'Plan moduna geç',
  buildModeTitle: 'Build moduna geç',
  reviewCleanTitle: 'İnceleme bitti',
  reviewCleanBody: 'Açık bulgu kalmadı',
  reviewDisputedTitle: 'İnceleme kararını bekliyor',
  reviewDisputedBody: 'Bazı bulgular hâlâ tartışmalı',
  reviewLimitTitle: 'İnceleme beş turdan sonra durdu',
  reviewLimitBody: 'Hâlâ açık bulgular var',
  reviewFailedTitle: 'İnceleme başarısız oldu',
  goalCompleteTitle: 'Hedef tamamlandı',
  goalBudgetTitle: 'Hedef bütçesine ulaşıldı',
  goalBlockedTitle: 'Hedef engellendi',
  shareAnswerTitle: '{label}, “{title}” sayfasını yanıtladı',
  shareAnswersTitle: 'Paylaşılan sayfalara {count} yanıt',
};

const ar = {
  readyTitle: '{agent_name} جاهز',
  readyMessage: 'أكمل {model_name} المهمة',
  errorTitle: 'خطأ في أداة',
  errorBody: 'حدث خطأ',
  questionTitle: 'مطلوب إدخال',
  questionBody: 'الوكيل بانتظار ردك',
  permissionTitle: 'مطلوب إذن',
  permissionBody: 'الوكيل بانتظار موافقتك',
  planModeTitle: 'التبديل إلى وضع التخطيط',
  buildModeTitle: 'التبديل إلى وضع البناء',
  reviewCleanTitle: 'اكتملت المراجعة',
  reviewCleanBody: 'لم تتبقَّ ملاحظات',
  reviewDisputedTitle: 'المراجعة تحتاج إلى قرارك',
  reviewDisputedBody: 'بعض الملاحظات ما زالت موضع خلاف',
  reviewLimitTitle: 'توقفت المراجعة بعد خمس جولات',
  reviewLimitBody: 'ما زالت هناك ملاحظات مفتوحة',
  reviewFailedTitle: 'فشلت المراجعة',
  goalCompleteTitle: 'الهدف مكتمل',
  goalBudgetTitle: 'بلغ الهدف ميزانيته',
  goalBlockedTitle: 'الهدف محظور',
  shareAnswerTitle: 'أجاب {label} على «{title}»',
  shareAnswersTitle: '{count} إجابات على الصفحات المشتركة',
};

const he = {
  readyTitle: '{agent_name} מוכן',
  readyMessage: '{model_name} השלים את המשימה',
  errorTitle: 'שגיאת כלי',
  errorBody: 'אירעה שגיאה',
  questionTitle: 'נדרש קלט',
  questionBody: 'הסוכן ממתין לתשובתך',
  permissionTitle: 'נדרשת הרשאה',
  permissionBody: 'הסוכן ממתין לאישורך',
  planModeTitle: 'מעבר למצב תכנון',
  buildModeTitle: 'מעבר למצב בנייה',
  reviewCleanTitle: 'הסקירה הסתיימה',
  reviewCleanBody: 'לא נותרו ממצאים',
  reviewDisputedTitle: 'הסקירה מחכה להחלטה שלך',
  reviewDisputedBody: 'על חלק מהממצאים עדיין יש מחלוקת',
  reviewLimitTitle: 'הסקירה נעצרה אחרי חמישה סבבים',
  reviewLimitBody: 'עדיין יש ממצאים פתוחים',
  reviewFailedTitle: 'הסקירה נכשלה',
  goalCompleteTitle: 'היעד הושלם',
  goalBudgetTitle: 'תקציב היעד נוצל',
  goalBlockedTitle: 'היעד חסום',
  shareAnswerTitle: '{label} ענה/תה על „{title}”',
  shareAnswersTitle: '{count} תשובות לדפים ששותפו',
};

const it = {
  readyTitle: '{agent_name} è pronto',
  readyMessage: "{model_name} ha completato l'attività",
  errorTitle: 'Errore dello strumento',
  errorBody: 'Si è verificato un errore',
  questionTitle: 'Input richiesto',
  questionBody: 'L’agente attende la tua risposta',
  permissionTitle: 'Serve un’autorizzazione',
  permissionBody: 'L’agente attende la tua approvazione',
  planModeTitle: 'Passa alla modalità piano',
  buildModeTitle: 'Passa alla modalità build',
  reviewCleanTitle: 'Revisione completata',
  reviewCleanBody: 'Nessun rilievo rimasto',
  reviewDisputedTitle: 'La revisione richiede una tua decisione',
  reviewDisputedBody: 'Alcuni rilievi sono ancora contestati',
  reviewLimitTitle: 'Revisione interrotta dopo cinque cicli',
  reviewLimitBody: 'Ci sono ancora rilievi aperti',
  reviewFailedTitle: 'Revisione non riuscita',
  goalCompleteTitle: 'Obiettivo completato',
  goalBudgetTitle: "Budget dell'obiettivo raggiunto",
  goalBlockedTitle: 'Obiettivo bloccato',
  shareAnswerTitle: '{label} ha risposto a “{title}”',
  shareAnswersTitle: '{count} risposte alle pagine condivise',
};

const gl = {
  readyTitle: '{agent_name} está preparado',
  readyMessage: '{model_name} completou a tarefa',
  errorTitle: 'Erro da ferramenta',
  errorBody: 'Produciuse un erro',
  questionTitle: 'Necesítase unha resposta',
  questionBody: 'O axente agarda a túa resposta',
  permissionTitle: 'Necesítase permiso',
  permissionBody: 'O axente agarda a túa aprobación',
  planModeTitle: 'Cambiar ao modo plan',
  buildModeTitle: 'Cambiar ao modo build',
  reviewCleanTitle: 'Revisión rematada',
  reviewCleanBody: 'Non queda ningún achado',
  reviewDisputedTitle: 'A revisión precisa da túa decisión',
  reviewDisputedBody: 'Algúns achados seguen en disputa',
  reviewLimitTitle: 'Revisión detida tras cinco roldas',
  reviewLimitBody: 'Aínda hai achados abertos',
  reviewFailedTitle: 'A revisión fallou',
  goalCompleteTitle: 'Obxectivo completado',
  goalBudgetTitle: 'Orzamento do obxectivo alcanzado',
  goalBlockedTitle: 'Obxectivo bloqueado',
  shareAnswerTitle: '{label} respondeu a «{title}»',
  shareAnswersTitle: '{count} respostas a páxinas compartidas',
};

export const NOTIFICATION_TEXT_BY_LOCALE = {
  en,
  de,
  fr,
  nl,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  uk,
  es,
  'pt-BR': ptBR,
  ko,
  pl,
  ja,
  tr,
  ar,
  he,
  it,
  gl,
};

const DEFAULT_NOTIFICATION_LOCALE = 'en';

const TURN_NOTIFICATION_TITLES = {
  en: { workDone: 'Work looks done', waitingOnYou: 'Waiting on you' },
  de: { workDone: 'Die Arbeit scheint fertig', waitingOnYou: 'Der Agent wartet auf dich' },
  fr: { workDone: 'Le travail semble terminé', waitingOnYou: 'L’agent attend votre réponse' },
  nl: { workDone: 'Het werk lijkt klaar', waitingOnYou: 'De agent wacht op je' },
  'zh-CN': { workDone: '工作似乎已完成', waitingOnYou: '智能体正在等你' },
  'zh-TW': { workDone: '工作似乎已完成', waitingOnYou: '代理程式正在等你' },
  uk: { workDone: 'Робота, схоже, завершена', waitingOnYou: 'Агент чекає на тебе' },
  es: { workDone: 'El trabajo parece terminado', waitingOnYou: 'El agente espera tu respuesta' },
  'pt-BR': { workDone: 'O trabalho parece concluído', waitingOnYou: 'O agente está esperando por você' },
  ko: { workDone: '작업이 끝난 것 같아요', waitingOnYou: '에이전트가 응답을 기다려요' },
  pl: { workDone: 'Praca wygląda na zakończoną', waitingOnYou: 'Agent czeka na Ciebie' },
  ja: { workDone: '作業が完了したようです', waitingOnYou: 'エージェントがあなたの返答を待っています' },
  tr: { workDone: 'İş tamamlanmış görünüyor', waitingOnYou: 'Ajan yanıtını bekliyor' },
  ar: { workDone: 'يبدو أن العمل قد انتهى', waitingOnYou: 'الوكيل بانتظار ردّك' },
  he: { workDone: 'נראה שהעבודה הסתיימה', waitingOnYou: 'הסוכן מחכה לתשובה שלך' },
  it: { workDone: 'Il lavoro sembra finito', waitingOnYou: 'L’agente ti sta aspettando' },
  gl: { workDone: 'O traballo parece rematado', waitingOnYou: 'O axente agarda a túa resposta' },
} satisfies Record<keyof typeof NOTIFICATION_TEXT_BY_LOCALE, { workDone: string; waitingOnYou: string }>;

const isNotificationLocale = (value: string): value is keyof typeof NOTIFICATION_TEXT_BY_LOCALE =>
  Object.hasOwn(NOTIFICATION_TEXT_BY_LOCALE, value);

export function normalizeNotificationLocale(value: string | null | undefined) {
  const requested = value?.trim?.();
  if (!requested) return DEFAULT_NOTIFICATION_LOCALE;
  if (isNotificationLocale(requested)) return requested;

  const normalized = requested.toLowerCase().replace(/_/g, '-');
  const tags = Object.keys(NOTIFICATION_TEXT_BY_LOCALE).filter(isNotificationLocale);
  const exact = tags.find((tag) => tag.toLowerCase() === normalized);
  if (exact) return exact;
  const regional = tags.find((tag) => normalized.startsWith(`${tag.toLowerCase()}-`));
  if (regional) return regional;
  const base = normalized.split('-')[0];
  return tags.find((tag) => tag.toLowerCase() === base) ?? DEFAULT_NOTIFICATION_LOCALE;
}

export function notificationTexts(locale: string | null | undefined) {
  return NOTIFICATION_TEXT_BY_LOCALE[normalizeNotificationLocale(locale)];
}

export function defaultNotificationTemplates(locale: string | null | undefined) {
  const texts = notificationTexts(locale);
  const turnTitles = TURN_NOTIFICATION_TITLES[normalizeNotificationLocale(locale)];
  return {
    completion: { title: texts.readyTitle, message: texts.readyMessage },
    error: { title: texts.errorTitle, message: '{last_message}' },
    question: { title: texts.questionTitle, message: '{last_message}' },
    subtask: { title: texts.readyTitle, message: texts.readyMessage },
    workDone: { title: turnTitles.workDone, message: '{last_message}' },
    waitingOnYou: { title: turnTitles.waitingOnYou, message: '{last_message}' },
  };
}

export function renderNotificationText(template: string, variables: { [key: string]: string | number | null | undefined }) {
  return template.replace(/\{(\w+)\}/g, (_match, key) => {
    const value = variables[key];
    if (value === undefined || value === null) return '';
    return String(value);
  });
}

export interface NotificationTemplate {
  title: string;
  message: string;
}

export function withTemplateDefaults(entry: Partial<NotificationTemplate> | null | undefined, defaults: NotificationTemplate) {
  const pick = (candidate: string | null | undefined, fallback: string) => (candidate?.trim?.() ? candidate : fallback);
  return {
    title: pick(entry?.title, defaults.title),
    message: pick(entry?.message, defaults.message),
  };
}
