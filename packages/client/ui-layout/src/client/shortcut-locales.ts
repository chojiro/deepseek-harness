/** Layout command labels. */
export const zh = { toggle: '展开／收起左侧栏', focusSections: '在界面各区域间移动焦点' }
/** English labels for the same layout commands. */
export const en: Record<keyof typeof zh, string> = { toggle: 'Toggle left sidebar', focusSections: 'Move focus between sections' }

/** Japanese copy, checked against the English keys. */
export const ja = {
  'toggle': '左サイドバーを切り替え',
  'focusSections': 'セクション間でフォーカスを移動',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = { toggle: 'Alternar barra lateral izquierda', focusSections: 'Mover el foco entre secciones' } satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = { toggle: 'Basculer la barre latérale gauche', focusSections: 'Déplacer le focus entre les sections' } satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = { toggle: 'Linke Seitenleiste umschalten', focusSections: 'Fokus zwischen Bereichen verschieben' } satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = { toggle: 'Переключить левую боковую панель', focusSections: 'Переместить фокус между разделами' } satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = { toggle: 'Alternar barra lateral esquerda', focusSections: 'Mover o foco entre seções' } satisfies Record<keyof typeof en, string>
