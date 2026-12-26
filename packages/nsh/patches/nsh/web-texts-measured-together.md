# In a browser the texts of one layout are measured in one read

The web text engine writes a word into a hidden span and reads its width. Each
read lays the page out, so the first opening of a panel laid it out once for
every word nobody had measured before.

The core now tells the engine which texts on screen are new before it lays them out
(`TextEngine::expect_texts`). At the first width it does not have, the web
engine cuts all of them into words, writes the missing ones into a span each
and reads them together. The places a cut-off word may end at are measured
together too. Native engines are not told and work as before.

Drop this patch when the web engine measures the texts of a layout together.
