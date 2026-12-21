import React from 'react'
import { createRoot } from 'react-dom/client'
import { CSSVariableGenerator } from '@/lib/theme/cssGenerator'
import { getDefaultTheme } from '@/lib/theme/themes'
import '@/index.css'
import scene from '@scene'

const { Component, props = {}, Provider = React.Fragment, theme = 'light', viewport = [640, 400], steps = [] } = scene
if (!['light', 'dark'].includes(theme)) throw Error('Expected light or dark theme')
new CSSVariableGenerator().apply(getDefaultTheme(theme === 'dark'))
const lab = window.lab = { viewport, steps, theme, revision: 0, updating: false, documentId: crypto.randomUUID() }
import.meta.hot.on('vite:beforeUpdate', () => { lab.updating = true })
import.meta.hot.on('vite:afterUpdate', () => {
  lab.revision++
  lab.updating = false
})

createRoot(document.getElementById('root')).render(<Provider><Component {...props} /></Provider>)
