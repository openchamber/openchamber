# Short inline code in fewer pieces in a browser

`unbrokenCode` keeps short inline code on one line with an invisible word joiner
wherever a platform could break it, so `src/api/retry.ts` became seven pieces of
text with six joiners. In a browser NSH breaks the lines itself, and between
ASCII characters only after spaces and after a hyphen inside a word. Joiners now
go only there and around other scripts. Other platforms keep all of them.

A word joiner after a space now holds the line in a browser too (UAX #14 LB11),
so `bun run` moves to the next line whole. Held words that are together wider
than the line still wrap at their spaces.

Drop this patch when NSH's text view does the same.
