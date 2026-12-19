import React from 'react'
import { JsonTreeView } from '@/components/ui/JsonTreeView'
import { I18nContext } from '@/lib/i18n/react-context'
import { dict } from '@/lib/i18n/messages/en'
import { formatTemplate } from '@/lib/i18n/format'

const english = {
  locale: 'en', direction: 'ltr', locales: ['en'], setLocale() {}, label: value => value,
  t: (key, params) => formatTemplate(dict[key], params),
}

function Provider({ children }) {
  return <I18nContext.Provider value={english}>{children}</I18nContext.Provider>
}

export default {
  Component: JsonTreeView,
  Provider,
  props: {
    className: 'h-full',
    initiallyExpandedDepth: 0,
    jsonString: JSON.stringify({ project: { name: 'Orchard', branches: ['main', 'preview'] }, checks: { build: true, warnings: 3 } }),
  },
  theme: 'dark',
  viewport: [520, 400],
  steps: [{ click: '#root > div > div:first-child > button:first-child' }, { expect: '[aria-expanded=true]' }, { text: 'Orchard' }],
}
