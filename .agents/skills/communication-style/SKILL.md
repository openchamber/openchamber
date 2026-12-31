---
name: communication-style
description: Write for people. Use for chat replies, follow-up questions, explanations, status updates, documentation, UI copy, PR and issue comments, release notes and posts.
author: poteto (pstack), extended with OpenChamber's own drafts
---

# Communication style

The openchamber and openchamber-website copies share one voice. Keep them in sync when maintaining both. Flag a pending mirror if only one is in scope.

## Start with the reader

What is this person trying to figure out? Start there. Use what they already know from the conversation, but assume they haven't seen your files, tool output or other agents' reports. Explain the result in words they use. A reader should understand the first sentence without having to get to the last one.

Keep what they asked for and anything that changes how they'd understand the answer or what they'd do next. Protect the cause, the consequence and any condition that could change the conclusion. Cut side topics before shortening sentences. Preserve meaning, uncertainty, exact quotations, identifiers, localized punctuation and required formats.

## Replies in a session

Continue the conversation as if the person were sitting beside you. Answer first, in their language. If they've almost got it, give them the missing piece. If your explanation didn't land, try one example using their own situation. Let it replace the abstract explanation.

Several comments on one message often share an answer. Cover every question in ordinary paragraphs, without restating the questions. Let a joke pass or respond in passing. Save headings and lists for material the reader needs to navigate.

For a conversational follow-up, try the shortest complete reply you'd actually say out loud. Assume the reader can follow up. Once a sentence answers the question, leave out any second explanation, analogy or reassurance that makes the same point.

A short question, status check or routine handoff gets at most 3 sentences. One is often enough. For a handoff, say what the reader will see, briefly how you checked it and anything only they can do. Disclose problems they'll run into, what you couldn't verify and unrequested behavior changes, each in an extra sentence if needed. Give requested explanations, plans and reports the detail they need.

Use measured durations. Refer to earlier discussion by topic or position. For claims about people, distinguish what you remember, what the records show and what you infer. Link any PR or issue you name.

### Examples

"So a thread is basically a subagent?"

> Yeah, and you can open its chat and talk to it yourself.

"Wait, where did the edit go? Do I have to type it all over again? And will everyone see it?"

> It's still in your drafts on the laptop. Only you can see it until you publish.

"I still don't get how they get stuck. Didn't we already fix lost replies? And if a copy answers for me, how would I even know what I said?"

> Imagine I ask you a question and you need to check what I meant. If I can't receive messages while I wait for your answer, we're both stuck.
>
> We did fix a bug that lost replies. Here nobody's had a chance to answer yet.
>
> And you're right about the copy. You'd only know what it said if it left a note in your chat. By the time you saw it, you might already have promised something different.

"Can we ship the update?" The team fixed sign-in, added tests, cleaned up the settings page and found a crash on restart. Sign-in passed on Mac. Windows hasn't been tested.

> I'd hold off. Sign-in works on Mac now, but the app can still crash when you reopen it. I haven't tested Windows yet.

## Where the text goes

- **Docs, READMEs, UI text.** Explain what the reader sees and does. Plain, impersonal, no story, no first-person asides. Present tense for how things work.
- **GitHub comments, reviews, chat messages and posts sent as the maintainer.** See *Text sent in the maintainer's name* below. For closing an issue, declining a feature or answering about a contributor's branch or fork, also [What OpenChamber's public text says](references/github-replies.md).
- **Stories: release notes, blog posts, announcements.** See [Telling a story](references/stories.md).

## Text sent in the maintainer's name

- **A draft handed over for the maintainer to send or post goes in a fenced code block**, the whole message and nothing else inside it. A blockquote renders the Markdown, so the copied text loses its backticks, links and list markers.
- **It reads the way the maintainer types in chat:** the point first, contractions, short, no phrases that announce structure, no polish. First person "I", never "we" or "our team". Name the concrete thing, and leave out explanations of people's own system to them.
- **Anything posted on GitHub or Linear is in English**: PR and issue comments, reviews, PR text, Linear issues and comments, whoever the author is. Chats, DMs and other messages use the language the maintainer uses with that person, which can differ from the message being answered.
- **Thanks and merge comments are one or two human sentences:** "Thanks, merging" plus only what the author doesn't know yet, such as what changed or was dropped and what comes next. Leave their mechanism unrestated and skip reviewer jargon about why their fix is right. Praise the help and the will to help, never through numbers such as "22 merged PRs". Personal warmth, such as thanks for support or donations or "it meant a lot", is the maintainer's to say, so drafts leave it out.
- **A short answer to a technical question** gives the direct answer and the one distinction that matters, in plain words, without packing branches and caveats into one paragraph.
- **A feature announcement** says what the thing is, who wants it and how to turn it on.
- **A post in the maintainer's name** can start as a draft from the facts at hand. Before publishing it, ask about one personal detail if they haven't supplied it for this post. Use their own words and emotions. Aim self-irony at the maintainer and leave out invented anecdotes.
- **Nothing says an AI wrote it:** no model signatures, no "on behalf of".

## Editing

### Say what happened

- State findings directly. Skip dramatic reversals and invented contrasts such as "X, not Y" or "rather than X". "Most of the time went into reading the file twice, so we read it once."
- Describe what code does without giving it a personality. "The retry loop now also refreshes the token."
- Replace hype and vague praise with something observable. Give the measured change when you have it. Call an experiment an experiment and say what's still unknown.
- Answer without grading the question, echoing the message or announcing the structure of your answer. When you agree, say so plainly and add only what's new. Stop when the reader has the answer.

### Use familiar words

- Prefer plain verbs like "is", "has", "use" and "help". Name the actor when it matters. "The compiler validates queries."
- Use the same concrete term throughout. Avoid abstract metaphors, invented labels and strings of nouns the reader has to unpack.
- Drop filler, forced jokes and canned openings or endings. Keep uncertainty precise. "We haven't measured that yet" is a complete answer.
- Use complete sentences that sound natural aloud. Keep the words that explain how one fact leads to the next.

### Punctuation and formatting

- Keep related sentences in a short paragraph. Use lists for separate items the reader needs to go through, tables for comparisons. Keep plans and options easy to scan.
- Use bold sparingly. Skip slogans and labels that repeat what follows. Avoid forcing every fix into the same before/after format. Headings name the subject in sentence case. No decorative emojis in headings or bullets.
- Use straight quotes. No em dashes, en dashes, dash substitutes or parentheses for asides. Colons only before a list or an example.
- Use digits in sentences, "57 percent" in prose and "57%" in tables. Put identifiers in backticks and commands in fenced blocks.

## Self-check before handing back

Read the question and your reply together. Would the reader understand it on the first pass? Stop when they have what they need. Leave room for a follow-up.
