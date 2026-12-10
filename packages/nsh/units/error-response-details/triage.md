## error-response-details: closed light

Comparer output (exit 1):

```
#response-long-top-thumb: x +3 px
#response-long-top-thumb: w -6 px
#response-long-scrolled-thumb: x +3 px
#response-long-scrolled-thumb: w -6 px
4 hints; matched 26 of 26 controls and 12 of 12 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed light | #response-long-top-thumb: x +3 px | [366, 340.5, 10, 86.7] → [369, 341, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed light | #response-long-top-thumb: w -6 px | [366, 340.5, 10, 86.7] → [369, 341, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed light | #response-long-scrolled-thumb: x +3 px | [742, 375, 10, 86.7] → [745, 375.68, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed light | #response-long-scrolled-thumb: w -6 px | [742, 375, 10, 86.7] → [745, 375.68, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |

## error-response-details: closed dark

Comparer output (exit 1):

```
#response-long-top-thumb: x +3 px
#response-long-top-thumb: w -6 px
#response-long-scrolled-thumb: x +3 px
#response-long-scrolled-thumb: w -6 px
4 hints; matched 26 of 26 controls and 12 of 12 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed dark | #response-long-top-thumb: x +3 px | [366, 340.5, 10, 86.7] → [369, 341, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed dark | #response-long-top-thumb: w -6 px | [366, 340.5, 10, 86.7] → [369, 341, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed dark | #response-long-scrolled-thumb: x +3 px | [742, 375, 10, 86.7] → [745, 375.68, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |
| closed dark | #response-long-scrolled-thumb: w -6 px | [742, 375, 10, 86.7] → [745, 375.68, 4, 86] | B: React's thumb element is 10 px wide with 3 px transparent inline borders around its 4 px fill (.overlay-scrollbar__thumb: width 10px, border-inline-width 3px, background-clip padding-box); NSH's thumb view is the fill, so its box starts 3 px later and is 6 px narrower. The painted columns are the same: x 745-749 in linux.light.png and React's 742+3 to 752-3 for the scrolled case. | packages/ui/src/index.css .overlay-scrollbar__thumb; column scan of linux.{light,dark}.png |

Every hint is class B or C: the unit can land.
