# Bind Control+N and Control+P in open listboxes

OpenChamber uses Control+N and Control+P to move the highlight while a select is open. NSH 0.9.0 handles arrows, Home and End in the native listbox. Add the two bindings to that same handler so they skip disabled options, move the highlight into view and leave the choice to Return or Space. The bindings apply while the popup is open, including when its search field is focused.

Before submitting, verify that the closed trigger leaves both keys to the app and that open non-searchable and searchable lists both move one enabled row. Verify physical N/P bindings on a non-Latin layout separately; this patch only adds the shortcut names.
