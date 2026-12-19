import React from 'react'
import { Switch } from '@/components/ui/switch'

function Labels({ label }) {
  const [checked, setChecked] = React.useState(false)
  return (
    <label style={{ display: 'flex', alignItems: 'center', padding: 24, gap: 12 }}>
      {label}
      <Switch aria-label={label} checked={checked} onCheckedChange={setChecked} />
    </label>
  )
}

export default {
  Component: Labels,
  props: { label: 'Show labels' },
  viewport: [390, 100],
  theme: 'light',
  steps: [{ click: '[role=switch]' }, { expect: '[role=switch][aria-checked=true]' }],
}
