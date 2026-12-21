/** Locale-owned application-access approval messages. */

/** English application-access messages. */
export const en = {
  question: 'Allow Computer Use for this session?',
  detail: 'Once allowed, the agent can view and operate any application for this session, including system surfaces. Remember my choice for this app saves only the app named on this card. Manage app permissions, including session-wide access, in plugin settings.',
  sessionDetail: 'Once allowed, the agent can view and operate any application for this session, including system surfaces.',
  approve: 'Allow for this session',
}

/** Chinese application-access messages. */
export const zh = {
  question: '允许在本会话中使用 Computer Use 吗？',
  detail: '允许后，智能体可在本会话内查看并操作任何应用，包括系统界面。记住对此应用的选择仅保存卡片上标明的应用。可在插件设置中管理应用权限，包括会话范围访问。',
  sessionDetail: '允许后，智能体可在本会话内查看并操作任何应用，包括系统界面。',
  approve: '本会话允许',
} satisfies Record<keyof typeof en, string>

/** Japanese application-access messages. */
export const ja = {
  question: 'このセッションで Computer Use を許可しますか？',
  detail: '許可すると、エージェントはこのセッション中、システム画面を含む任意のアプリを表示・操作できます。記憶した選択は、この確認を表示したアプリにのみ適用されます。セッション全体のアクセスを含むアプリの権限はプラグイン設定から管理できます。',
  sessionDetail: '許可すると、エージェントはこのセッション中、システム画面を含む任意のアプリを表示・操作できます。',
  approve: 'このセッションで許可',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  question: '¿Permitir Computer Use durante esta sesión?',
  detail: 'Si lo permites, el agente podrá ver y controlar cualquier aplicación durante esta sesión, incluidas las superficies del sistema. Recordar la elección para esta aplicación solo se aplica a la aplicación que activó este aviso. Puedes gestionar los permisos de las aplicaciones, incluido el acceso para toda la sesión, en la configuración del complemento.',
  sessionDetail: 'Si lo permites, el agente podrá ver y controlar cualquier aplicación durante esta sesión, incluidas las superficies del sistema.',
  approve: 'Permitir durante esta sesión',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  question: 'Autoriser Computer Use pour cette session ?',
  detail: 'Une fois autorisé, l’agent peut voir et contrôler n’importe quelle application pendant cette session, y compris les surfaces système. Mémoriser le choix pour cette application ne s’applique qu’à l’application à l’origine de cette demande. Vous pouvez gérer les autorisations des applications, y compris l’accès pour toute la session, dans les paramètres du plugin.',
  sessionDetail: 'Une fois autorisé, l’agent peut voir et contrôler n’importe quelle application pendant cette session, y compris les surfaces système.',
  approve: 'Autoriser pour cette session',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  question: 'Computer Use für diese Sitzung zulassen?',
  detail: 'Nach der Freigabe kann der Agent in dieser Sitzung jede Anwendung anzeigen und steuern, einschließlich Systemoberflächen. Eine gemerkte Auswahl gilt nur für die Anwendung, die diese Abfrage ausgelöst hat. App-Berechtigungen einschließlich des sitzungsweiten Zugriffs können Sie in den Plugin-Einstellungen verwalten.',
  sessionDetail: 'Nach der Freigabe kann der Agent in dieser Sitzung jede Anwendung anzeigen und steuern, einschließlich Systemoberflächen.',
  approve: 'Für diese Sitzung zulassen',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  question: 'Разрешить использовать Computer Use в этом сеансе?',
  detail: 'После разрешения агент сможет просматривать и использовать любое приложение в этом сеансе, включая системные интерфейсы. Запомненный выбор применяется только к приложению, вызвавшему этот запрос. Управлять разрешениями приложений, включая доступ на весь сеанс, можно в настройках плагина.',
  sessionDetail: 'После разрешения агент сможет просматривать и использовать любое приложение в этом сеансе, включая системные интерфейсы.',
  approve: 'Разрешить для этого сеанса',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  question: 'Permitir o Computer Use nesta sessão?',
  detail: 'Depois de permitido, o agente poderá visualizar e operar qualquer aplicativo nesta sessão, incluindo superfícies do sistema. Lembrar a escolha para este aplicativo aplica-se apenas ao aplicativo que acionou esta solicitação. Você pode gerenciar as permissões de aplicativos, incluindo o acesso para toda a sessão, nas configurações do plugin.',
  sessionDetail: 'Depois de permitido, o agente poderá visualizar e operar qualquer aplicativo nesta sessão, incluindo superfícies do sistema.',
  approve: 'Permitir nesta sessão',
} satisfies Record<keyof typeof en, string>

/** Display translations resolved by the Client; wire choices stay unchanged. */
export const applicationAccessDisplay = {
  question: {
    en: en.question,
    zh: zh.question,
    ja: ja.question,
    es: es.question,
    fr: fr.question,
    de: de.question,
    ru: ru.question,
    pt: pt.question,
  },
  detail: { en: en.detail, zh: zh.detail, ja: ja.detail, es: es.detail, fr: fr.detail, de: de.detail, ru: ru.detail, pt: pt.detail },
}
/** Session-only application-access display translations when persistent decisions are unavailable. */
export const sessionApplicationAccessDisplay = {
  ...applicationAccessDisplay,
  detail: {
    en: en.sessionDetail, zh: zh.sessionDetail, ja: ja.sessionDetail, es: es.sessionDetail,
    fr: fr.sessionDetail, de: de.sessionDetail, ru: ru.sessionDetail, pt: pt.sessionDetail,
  },
  approve: {
    en: en.approve,
    zh: zh.approve,
    ja: ja.approve,
    es: es.approve,
    fr: fr.approve,
    de: de.approve,
    ru: ru.approve,
    pt: pt.approve,
  },
}

/** Window consent never grants access to sibling windows or application launch. */
export const windowAccessQuestion = {
  en: 'Allow computer use to read, capture and control this window?',
  zh: '允许智能体读取、截图并操作此窗口吗？',
  ja: 'このウィンドウの読み取り、撮影、操作を許可しますか？',
  es: '¿Permitir leer, capturar y controlar esta ventana?',
  fr: 'Autoriser la lecture, la capture et le contrôle de cette fenêtre ?',
  de: 'Lesen, Aufnehmen und Steuern dieses Fensters erlauben?',
  ru: 'Разрешить чтение, снимки и управление этим окном?',
  pt: 'Permitir ler, capturar e controlar esta janela?',
}
/** Launch consent does not grant access to resulting windows. */
export const launchAccessQuestion = {
  en: 'Allow computer use to launch this entry? Window access is requested separately.',
  zh: '允许启动此项吗？窗口访问将单独请求授权。',
  ja: 'この項目の起動を許可しますか？ウィンドウへのアクセスは別途確認します。',
  es: '¿Permitir iniciar esta entrada? El acceso a ventanas se solicita por separado.',
  fr: 'Autoriser le lancement de cette entrée ? L’accès aux fenêtres sera demandé séparément.',
  de: 'Diesen Eintrag starten? Fensterzugriff wird separat angefragt.',
  ru: 'Разрешить запуск? Доступ к окнам запрашивается отдельно.',
  pt: 'Permitir iniciar esta entrada? O acesso às janelas é solicitado separadamente.',
}
