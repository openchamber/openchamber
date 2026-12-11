# base: Press the links in a `Terminal`

Addresses in a terminal's output cannot be opened, and the links programs make themselves (OSC 8, as `ls --hyperlink` and `gh` do) are plain text.

With `links`, the `http` and `https` addresses in the text and the links programs made can be pressed. With Command held on Apple platforms, Control elsewhere, the link under the mouse is underlined, and a press reports `onLinkActivate` with its address. The app opens it.

An address may run over wrapped lines. The punctuation after it is left out: a sentence's, or the closing half of brackets around it. A program's link wins over an address in the text it covers, and one that is not `http` or `https` does nothing.

## Tests

`cargo test --lib term::` in `nsh-base`:

- `links::tests::addresses_end_before_the_punctuation_around_them`
- `links::tests::only_web_addresses_are_found`
- `links::tests::a_link_is_where_its_text_is`
- `links::tests::a_link_runs_across_wrapped_lines`
- `links::tests::the_programs_link_wins_over_the_text`
- `links::tests::only_web_links_of_the_program_are_links`
- `pointer::tests::the_keys_that_open_a_link`

Not compiled or run yet. The underline and the press need a look in an app.

An unmatched closing delimiter is stripped after trailing punctuation, as in the React terminal. For `https://.)` this leaves `https://.`; the dot is a hostname, while a bare `https://` produces no link.

## TypeScript declarations

- `links`: Links are pressed with Command (Apple platforms) or Control held: `http` and `https` addresses in the text and the program's own links (default false).
- `onLinkActivate`: A link was pressed: its address, an `http` or `https` one. The app opens it.
