# Idea rounds

How the maintainer decides feature requests (open `enhancement` issues without `accepted`) in rounds of cards.

Sections: *Before a round*, *The card*, *Acting on the answers*, *Comments*, *What to carry between rounds*.

## Before a round

1. Refresh state from GitHub. An item closed since the last round gets no card.
2. Take the next 15 or so items, newest first.
3. Ground *What exists now* in current evidence. Follow relevant settings, runtime entrypoints or commits where a sweep status might miss shipped behavior.
4. Check for open PRs per *Existing PR first*. Propose these closes without a card, distinguishing pending approval from completed actions:
   - a feature that already ships, naming where it lives (the *fixed-close* template);
   - an item the author confirmed is covered;
   - a duplicate of an accepted issue;
   - an item settled by [Product stances](product-stances.md) or a documented maintainer decision. Name the decision in the reply so the maintainer can object.
5. Read Product stances before writing *My take*, especially Runtimes and backends and Extensions. A genuinely interesting idea can become the maintainer’s own exploratory feature request.

## The card

Cards go in the reply as one openui-lang block, one `Card` per item, so choices collect and arrive together with any note the maintainer writes per card. The question tool is too narrow for this.

Use the reader's preferred language per `AGENTS.md` for badges, headings, text and buttons. Translate the English labels accordingly.

- **Title**: the item link and a plain-language name of the feature.
- **Badges**: status (`Not built`, `Partly built`, `Already ships`, `Looks like a bug`), votes and comments, creation date, `Author offers to build it` when the reporter offered to build it. Leave that last badge off an idea that builds on an unfinished feature.
- **Text blocks**, in this order, skipping one that adds nothing: *What it is*, *What they ask*, *What exists now*, *What it costs us*, *My take*.
- **Buttons** `Want it` / `We build it` / `No` / `Not now`, value = the item, the recommended one primary. Use `Close` / `Keep` when shipped behavior leaves a question about whether the issue is covered.
- Related items (the same ask in two issues) share one card that names both.

The maintainer has not read these items: explain the feature in plain words with a concrete example, spell out any term or technology he may not know (research it first), and say what it costs us. *What it costs us* comes from reading the code: an estimate made without it gets caught. *My take* is a real recommendation, often a narrower shape ("without a setting", "only the shortcut").

```openui-lang
root = Stack([c1])
c1 = Card("[#6314](https://github.com/openchamber/openchamber/issues/6314) Stats for today", [Row([Badge("Not built", "warning"), Badge("1 vote", "neutral"), Badge("October 15", "neutral")]), Text("**What they ask.** A \"Today\" period on the Stats page next to 7, 30 and 90 days."), Text("**What exists now.** The shortest period is 7 days."), Text("**What it costs us.** Little: the server already counts periods from midnight."), Text("**My take.** Want it."), Row([Button("Want it", "primary", "#6314"), Button("We build it", "secondary", "#6314"), Button("No", "secondary", "#6314"), Button("Not now", "secondary", "#6314")])])
```

## Acting on the answers

The answer approves its row below, comment included: do it without asking again.

| Answer | Action |
|---|---|
| `Want it` | add `accepted` (plus `bug` for a regression), comment with the agreed scope; the issue is open to contributors |
| `We build it` | add `accepted` and `in-house`, comment with the agreed scope and "I'll build this one myself, no PR needed" |
| `No` | close as not planned |
| `Not now` | close as not planned, "not planned for today" |
| `Close` (already ships) | close as completed |
| `Keep` | leave open without changing labels; retain the reason for the next sweep |
| duplicate | close as not planned, pointing at the kept issue |

- Carry the public scope of the note into the approved comment. Preserve the original report in any authorized body edit. A team ownership note on `Want it` means `We build it`. Otherwise acknowledge an author's offer to implement.
- A note that redefines the ask (the real need is different from the request) becomes a new issue; close the original kindly, pointing at it.
- An interesting idea with no clear approach becomes the maintainer's own feature request: the goal, "no plan yet, the approach is to be explored", "no PR needed".
- A note that says something is a bug: relabel the issue `bug` and keep it.
- When asked to start work, use the existing issue and code entry points. A new issue or separate session needs a reason and authority for that action.

## Comments

Comments go out in the maintainer's name and follow `communication-style` (*Text sent in the maintainer's name*). On top of that:

- Open with thanks or with acknowledgement of the need, then the reason in plain words, then a pointer when there is one. "Not doing this." as an opener reads as a slammed door.
- A `Want it` answer means the maintainer agreed with the card's *My take*, so the acceptance comment carries it: a few casual, friendly sentences on what we'll take and in what shape (the scope, the limits, what's left out), then "A PR is welcome" or "I'll build this one myself". Reporters don't know our label system: never write "accepted" or name labels in the comment. The same warm, casual tone goes for declines.
- A decline explains the real reason well enough that it isn't just "no" (e.g. why a Flatpak sandbox gives no isolation to an app that must run OpenCode, git and terminals).
- The maintainer's frustration in card notes is venting, never quoted or paraphrased publicly. Private business plans in notes (paid features) stay out of public text too.

## What to carry between rounds

- Refresh with `gh issue list --label enhancement --search "-label:accepted"` and paginate for full coverage. Carry forward `Keep` items and pending writes so they do not prompt the same question again.
- Record reusable decisions with the reason and issue in [Product stances](product-stances.md).
