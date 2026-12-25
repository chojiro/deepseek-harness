/** Copy for the API Session-log upload preference. */
export const en = {
  title: 'Send this conversation to DeepSeek when using its official API',
  description: 'Includes the conversation text in requests to the official DeepSeek model API so DeepSeek can use it to improve its models and products. Turning this off stops sending it in future requests. Other model providers are unaffected.',
  saved: 'Preference saved',
  failed: 'Could not save preference',
}

/** Chinese preference copy. */
export const zh: Record<keyof typeof en, string> = {
  title: '使用 DeepSeek 官方 API 时发送此对话',
  description: '在发给 DeepSeek 官方模型 API 的请求中附带对话内容，供 DeepSeek 改进模型和产品。关闭后将停止在后续请求中发送；其他模型提供商不受影响。',
  saved: '设置已保存',
  failed: '无法保存设置',
}

/** Japanese copy, checked against the English keys. */
export const ja = {
  'title': '公式 DeepSeek API 使用時にこの会話を送信',
  'description': '公式 DeepSeek モデル API へのリクエストに会話内容を含め、DeepSeek がモデルや製品の改善に利用できるようにします。オフにすると今後のリクエストでは送信しません。ほかのモデルプロバイダーには影響しません。',
  'saved': '設定を保存しました',
  'failed': '設定を保存できませんでした',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  title: 'Enviar esta conversación a DeepSeek al usar su API oficial',
  description: 'Incluye el texto de la conversación en las solicitudes a la API oficial de modelos DeepSeek para que DeepSeek pueda usarlo para mejorar sus modelos y productos. Desactivarlo impide enviarlo en solicitudes futuras. No afecta a otros proveedores.',
  saved: 'Preferencia guardada',
  failed: 'No se pudo guardar la preferencia',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  title: 'Envoyer cette conversation à DeepSeek avec son API officielle',
  description: "Inclut le texte de la conversation dans les requêtes à l'API officielle des modèles DeepSeek afin que DeepSeek puisse l'utiliser pour améliorer ses modèles et produits. Désactiver cette option arrête l'envoi dans les requêtes ultérieures. Les autres fournisseurs de modèles ne sont pas concernés.",
  saved: 'Préférence enregistrée',
  failed: "Impossible d'enregistrer la préférence",
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  title: 'Diese Unterhaltung mit der offiziellen DeepSeek-API senden',
  description: 'Fügt den Unterhaltungstext den Anfragen an die offizielle DeepSeek-Modell-API hinzu, damit DeepSeek ihn zur Verbesserung seiner Modelle und Produkte verwenden kann. Bei deaktivierter Option wird er in künftigen Anfragen nicht mehr gesendet. Andere Modellanbieter sind nicht betroffen.',
  saved: 'Präferenz gespeichert',
  failed: 'Präferenz konnte nicht gespeichert werden',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'Отправлять этот разговор в DeepSeek при использовании его официального API',
  description: 'Добавляет текст разговора в запросы к официальному API моделей DeepSeek, чтобы DeepSeek мог использовать его для улучшения своих моделей и продуктов. При отключении отправка в последующих запросах прекращается. Другие поставщики моделей не затрагиваются.',
  saved: 'Предпочтение сохранено.',
  failed: 'Не удалось сохранить предпочтения.',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  title: 'Enviar esta conversa para a DeepSeek ao usar sua API oficial',
  description: 'Inclui o texto da conversa nas solicitações à API oficial de modelos da DeepSeek para que a DeepSeek possa usá-lo para melhorar seus modelos e produtos. Desativar esta opção interrompe o envio em solicitações futuras. Outros provedores de modelos não são afetados.',
  saved: 'Preferência salva',
  failed: 'Não foi possível salvar a preferência',
} satisfies Record<keyof typeof en, string>
