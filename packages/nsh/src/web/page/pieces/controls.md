# Controls

`components/controls.ts` registers Checkbox, Radio, Button, Link, Collapsible, Slider, Tabs, the color picker's parts and FileDropZone. A part inside a control, such as a checkbox's indicator, has no ARIA state of its own. It carries `data-checked`, `data-indeterminate`, `data-selected` or `data-off`, which the variants `checked:`, `indeterminate:`, `selected:` and `disabled:` read beside the ARIA attributes. Keys and drags go through `keys` and `drags` of `components/kit.ts`. `Link` is an `a` with the `href` of a web, mail or phone address, so the browser opens it for a middle click or a click with a modifier key, and its press handler leaves those to it.

Noted by `lacks()` instead of drawn: vertical, logarithmic and range sliders, a slider's `renderThumb`, color formats other than hex, color channels other than hue, and a collapsible's `reveal`.
