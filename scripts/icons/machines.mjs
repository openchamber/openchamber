import { readFileSync } from 'node:fs'

const outline = body => `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</g>`
const logo = name => readFileSync(new URL(`./machines/${name}.svg`, import.meta.url), 'utf8')
  .match(/<path [^>]+\/>/)[0].replace('<path ', '<path fill="currentColor" ')

export const machineGlyphs = [
  // Lucide Laptop 0.564.0, see machines/LICENSE.lucide.
  ['machine-laptop', outline('<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>')],
  ['machine-monitor', outline('<rect x="2" y="4" width="20" height="13" rx="2.5"/><path d="M12 17v4M8 21h8"/>')],
  ['machine-tower', outline('<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M9 6h6M9 10h6M9 18h1"/>')],
  ['machine-mini', outline('<rect x="2" y="6" width="20" height="12" rx="3"/><path d="M6 13h4m7 0h.1"/>')],
  ['machine-cloud', outline('<path d="M7 19a5 5 0 0 1-1-9.9 6.5 6.5 0 0 1 12.7 1.1A4.5 4.5 0 0 1 18 19Z"/>')],
  ['machine-cpu', outline('<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>')],
  ['machine-terminal', outline('<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m6 0h5"/>')],
  ['machine-container', outline('<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5"/>')],
  ['machine-globe', outline('<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M2.5 12h19"/>')],
  // Simple Icons 13.21.0 (CC0).
  ['machine-linux', logo('linux')],
  ['machine-raspberry-pi', logo('raspberrypi')],
  ['machine-docker', logo('docker')],
]
