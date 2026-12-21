/** Scope and interruption shown before the user grants system input. */
export const systemInputControlPrompt = {
  question: {
    en: 'Allow the agent to control your keyboard, mouse, and applications for this session?',
    zh: '允许智能体在本会话中控制你的键盘、鼠标和应用吗？',
    ja: 'このセッションでエージェントにキーボード、マウス、アプリの操作を許可しますか？',
    es: '¿Permitir que el agente controle tu teclado, ratón y aplicaciones durante esta sesión?',
    fr: 'Autoriser l’agent à contrôler votre clavier, votre souris et vos applications pendant cette session ?',
    de: 'Darf der Agent in dieser Sitzung Ihre Tastatur, Maus und Anwendungen steuern?',
    ru: 'Разрешить агенту управлять клавиатурой, мышью и приложениями в этом сеансе?',
    pt: 'Permitir que o agente controle seu teclado, mouse e aplicativos nesta sessão?',
  },
  detail: {
    en: 'Once allowed, the agent can send keystrokes and move or click the mouse, which may interrupt what you are doing. System keyboard and mouse access lasts only for this live session and expires when you close the session or restart DeepSeek Harness. The approval also grants Computer Use access to every application for this session, except applications explicitly denied; that application grant is stored with the conversation and can be revoked in Computer Use settings.',
    zh: '允许后，智能体可直接输入按键、移动和点击鼠标，可能会打断你当前的操作。系统键盘和鼠标权限仅在本次实时会话中有效，关闭会话或重启 DeepSeek Harness 后自动失效。该授权还会允许 Computer Use 在本会话内查看并操作任何应用，明确拒绝的应用除外；这项应用授权会随对话保存，可在 Computer Use 设置中撤销。',
    ja: '許可すると、エージェントがキー入力やマウスの移動・クリックを直接行えるようになり、作業が中断される場合があります。システムのキーボードとマウスの権限はこのライブセッション中のみ有効で、セッションを閉じるか DeepSeek Harness を再起動すると自動的に失効します。この承認では、明示的に拒否したアプリを除き、このセッション中に Computer Use が任意のアプリを表示・操作することも許可されます。このアプリ権限は会話とともに保存され、Computer Use の設定から取り消せます。',
    es: 'Si lo permites, el agente podrá pulsar teclas y mover o hacer clic con el ratón, lo que puede interrumpir tu actividad actual. El permiso de teclado y ratón del sistema solo dura esta sesión activa y caduca al cerrarla o reiniciar DeepSeek Harness. La aprobación también permite que Computer Use vea y controle cualquier aplicación durante esta sesión, excepto las denegadas explícitamente; ese permiso de aplicaciones se guarda con la conversación y puede revocarse en la configuración de Computer Use.',
    fr: 'Une fois autorisé, l’agent peut saisir des touches, déplacer la souris et cliquer, ce qui peut interrompre votre activité en cours. L’accès système au clavier et à la souris ne dure que pour cette session active et expire lorsque vous la fermez ou redémarrez DeepSeek Harness. L’approbation autorise aussi Computer Use à voir et contrôler n’importe quelle application pendant cette session, sauf celles explicitement refusées ; cette autorisation d’application est enregistrée avec la conversation et peut être révoquée dans les paramètres de Computer Use.',
    de: 'Nach der Freigabe kann der Agent Tasten drücken sowie die Maus bewegen und klicken, was Ihre laufende Arbeit unterbrechen kann. Der Systemzugriff auf Tastatur und Maus gilt nur für die laufende Sitzung und endet beim Schließen der Sitzung oder Neustart von DeepSeek Harness. Die Freigabe erlaubt Computer Use außerdem, in dieser Sitzung jede Anwendung anzuzeigen und zu steuern, außer ausdrücklich abgelehnten Anwendungen; diese App-Berechtigung wird mit dem Gespräch gespeichert und kann in den Computer-Use-Einstellungen widerrufen werden.',
    ru: 'После разрешения агент сможет нажимать клавиши, перемещать курсор и кликать мышью, что может прервать ваши текущие действия. Доступ к системным клавиатуре и мыши действует только в текущем сеансе и сбрасывается при его закрытии или перезапуске DeepSeek Harness. Разрешение также позволяет Computer Use просматривать и использовать любое приложение в этом сеансе, кроме явно запрещённых; это разрешение приложений сохраняется вместе с диалогом и может быть отозвано в настройках Computer Use.',
    pt: 'Depois de permitido, o agente poderá digitar teclas e mover ou clicar com o mouse, o que pode interromper o que você está fazendo. O acesso do sistema ao teclado e ao mouse vale apenas para esta sessão ativa e expira ao encerrá-la ou reiniciar o DeepSeek Harness. A aprovação também permite que o Computer Use visualize e opere qualquer aplicativo nesta sessão, exceto os explicitamente negados; essa permissão de aplicativos é armazenada com a conversa e pode ser revogada nas configurações do Computer Use.',
  },
}
