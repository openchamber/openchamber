# web-button-cursor

A page shows the hand over its buttons, links and rows of menus and lists, and the barred sign over a disabled button. The engine left the arrow everywhere but on links in a text, so an app had to name `cursor-pointer` on each button.

Only a role the app gave counts. The engine also writes `role="button"` on any view that takes presses, such as the dimmed area behind a dialog or the text of a message. Those keep the arrow, and a row among them that shows the hand in React says `cursor-pointer`.

It follows the rule in `packages/ui/src/index.css`. That rule stands outside Tailwind's layers, so over a button it outweighs a cursor class, and the hand does so here. Tabs, radios, checkboxes, switches and comboboxes are `<button>` in React too, but not all of them everywhere, so there a cursor class of the app wins. It also wins over a disabled control: React's `Button` takes no pointer events while disabled and shows the arrow, which ours says with `disabled:cursor-default`.

Rows of a menu, a select or a list say `cursor-pointer` in React one by one; here their role is enough. A disabled one shows the arrow, as it takes no pointer events in React.

Native windows keep their own pointer.
