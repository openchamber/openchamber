# Let the app title alerts and mark disclosures in a chat reply

React draws `> [!NOTE]` as a quote with a line in the alert's colour and a
title above its text. TextView drew a tinted box with an icon and no title.
`renderAlertTitle` gives the title, and with it the box becomes that quote.
`renderSummaryMarker` replaces the triangle before a disclosure's summary.
Without them nothing changes.
