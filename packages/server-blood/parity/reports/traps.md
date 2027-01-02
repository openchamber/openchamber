# Traps from untrusted data

Old server: `packages/web` at `ee5b826bb2`.
New server: `packages/server-blood` on `bohdan/blood`.
Method: static audit of places where request bytes, paths, query values, headers, WebSocket frames, saved profile/project files, program output and answers from OpenCode/GitHub/GitLab/providers/Relay reach indexing, slices, checked integer arithmetic, division, `requires`/`assert` or unchecked Options; then live bad-data sweeps against a built server, raw HTTP/HTTP2/WebSocket frames, corrupted profile/project files, and a malformed external service.

## Numbers

- Static review: production changes in 67 files (99 production diff hunks; 222 lines added, 133 removed), plus the protected sites listed in the inventory below. Search covered 6,618 variable-index sites, 191 fixed numeric slices and 737 numeric parses/external casts, narrowed by per-input-path reading.
- Dedicated Blood trap tests: 56 tests in 11 new test files, plus 2 added tests in existing files; all pass on the final server.
- Live bad data on the final server: 80,098 requests total: 39,967 malformed route requests with the normal OpenCode stand-in, 39,967 with a malformed fake OpenCode service, 79 raw HTTP/HTTP2/WebSocket frames, 77 requests after corrupting 33 profile/project files (7 starts), and 8 targeted crash probes. The same server process stayed alive through every phase of each sweep; 0 crashes after the fixes.
- Crashes found and fixed: 1 live process crash reproduced on the baseline process (`POST /api/guests` with `{"url":"🔥🔥"}`, exit 101 `utf8_boundary` in `ocext.https_parts`), plus the remaining trap sites above (UTF-8 boundary slices, range traps, checked overflow/underflow, shift 64 and unguarded integer sums) fixed at their root. Baseline generic sweep was 35,727 requests with 0 crashes because it did not hit the trap payloads; the raw sweep was 57 cases/79 requests with 0 crashes; the corrupted-profile baseline sweep was 7 starts/77 requests with 0 crashes.
- Independent review: `claude-agent/opus` reviewed the commits in three passes. It found three overflow/underflow sites (`oclead` image job time, lead sleep due timestamps, GitLab paired-line increment), timestamp conversion overflow in `oclead` `iso` and sibling timestamp formatters, `space_iso` on signed millisecond values, and tests that landed on a character boundary; all findings were fixed, tests were strengthened, and the report was updated.

## Fixed crash reproduced live before the fix

Baseline binary (`origin/bohdan/blood` before this change), `POST /api/guests` with body `{"url":"🔥🔥"}`:

- baseline: process exited 101 with `blood trap: utf8_boundary in ocext:ocext.https_parts at domains/ocext/git_url.blood:49`;
- old server: `400 {"error":"invalid-url"}`;
- fixed server: `400 {"error":"invalid-url"}`, process stays alive.

A second malformed URL with a long UTF-8 tail, `{"url":"ssh://ééééé"}`, also answers `400 {"error":"invalid-url"}` on both old and fixed servers, and the fixed process survives repeated attempts.

## Inventory of places reviewed

Legend: **fixed** means the reachable trap was removed at its root and a Blood test covers it; **protected** means the surrounding check (length, ASCII validation, `is_char_boundary`, saturation, or an existing parser) already prevents a trap and the site was kept.

### Request line, path, query and headers

| Place | Input | What happens | State |
|---|---|---|---|
| `server/web_scope.blood` `sc_split_outside_quotes`, `sc_unquote` | `Forwarded` header | byte loop sliced one byte (`value[i..i+1]`, `i..i+2`) | fixed: steps over whole UTF-8 characters (`sc_char_step`); test `forwarded protocol parsing keeps multi-byte values` |
| `server/web_answer.blood` `web_charset` | `Content-Type` header | `pair[0..8]` with multibyte char crossing byte 8 | fixed: `is_char_boundary(8)` guard; test `content type charset with multi-byte text is ignored, not sliced` |
| `server/web_answer.blood` `web_body` | JSON body | `raw[0..1]` is only reached for a successfully parsed non-object JSON value whose first byte is ASCII JSON syntax; earlier invalid JSON is refused before the slice | protected |
| `server/node_route_rules.blood` `node_folder_parts` | `directory` / `x-opencode-directory` | `value[7..19]` / `value[19..]` with multibyte around byte 19 | fixed: `is_char_boundary(19)` check; test `a node folder with a multi-byte character around the id is refused` |
| `server/forward.blood` `forward_session_move` | request path `/api/session/move` | `path[13..len-5]` bounds trap when path is only the prefix plus suffix | fixed: `path.len() <= 18` refusal; test `session move path shorter than an id is refused without a range trap` |
| `server/review_api.blood` `review_failure` | OpenCode error response body | `raw[0..200]` cut through UTF-8 character | fixed: `ocforge.first_units(raw, 200)`; test `review failure details truncate without cutting a character` |
| `server/node_guest_rows.blood` `node_guest_asset`, `node_guest_key` | extension rows from paired machine | `path[0..1]`, `key[0..1]` cut multibyte first char | fixed: byte check; test `machine asset and key names reject multi-byte leading bytes` |
| `server/ext_routes.blood` `ext_doctype_end` | extension HTML file | `html[at..at+9]` cuts multibyte | fixed: bounds + boundary check; test `extension doctype scan does not slice through a character` |
| `server/space_disk.blood` `space_disk_phrase` | docker error text | `text[i..i+m]` on byte index loop | fixed: byte comparison loop; test `docker error phrases compare bytes, not character slices` |
| `server/net_run.blood` `net_shown_url` | git stdout/stderr URL | `url[len-1..]` cuts multibyte final character | fixed: byte check before slicing ASCII punctuation; test `a shown URL trims punctuation without cutting its last character` |
| `server/move_checkout.blood` `move_branch_base` | saved/requested branch name | `out[len-1..]` cuts multibyte final character | fixed: byte check before slicing ASCII suffix; test `branch cleanup handles a final multi-byte character` |
| `server/page_http.blood` `page_parse_link` | page record link | `text[0..6]` cuts multibyte | fixed: `is_char_boundary(6)` guard; test `page links with multi-byte starts are refused without a boundary trap` |
| `server/space_channel.blood` `space_http_parse` | program answer status line | `parts[1][0..3]` cuts multibyte | fixed: `is_char_boundary(3)` guard; test `space channel status parsing rejects a multi-byte status token` |
| `server/space_side.blood` `space_inside_text` | inner space answer | `text[1..5]` bounds / UTF-8 cut on short or multibyte answer | fixed: length + boundary guard; test `space success answers with short or multi-byte text stay answers` |
| `server/speech_worker.blood` `capital` | vocabulary/language word | fixed 1/2 byte suffix cut for 3/4-byte first character | fixed: step by full decoded character; test `word capitalisation steps over a whole multi-byte first character` |
| `server/outbound_proxy.blood` `proxy_cidr` | `NO_PROXY` entry `host/64` | `1u64 << 64` shift trap | fixed: full-prefix mask; test `proxy CIDR matching with a full prefix does not shift by 64` |
| `server/local_actions.blood` `action_label`, `action_host` | project action names/URLs | slices only after ASCII byte filtering or ASCII markers | protected |
| `server/net_inspect.blood` config/submodule rows | git config/ls-tree output | indices from ASCII markers (`\t`, `.`, `\0`) and prefixed fields | protected (except two fixed below) |
| `domains/http/*` router/form/date/websocket parsers | request bytes/path/headers/WS frames | length/boundary checks and typed error returns; raw sweeps passed | protected |
| `domains/ocext/git_url.blood` | extension/git URL input | `url[0..6]`, `raw[0..6]`, `repository[0..1]`, suffix `path[len-4..]` | fixed: ASCII case prefix helper, byte checks, boundary check; test `git URL parsing rejects multi-byte URLs without slicing a character` |
| `domains/ocproviderconfig/entity.blood` `mime_part` | provider modality string from config/answer | `raw[i..i+1]` cut multibyte | fixed: reject bytes >= 128 before slice; test `mime part validation rejects multi-byte text without slicing` |
| `server/custom_icon_images.blood` `icon_upload` | data URL | already checks `is_char_boundary(5)` and `semi+8` | protected |

### Profile and project files, saved records

| Place | Input | What happens | State |
|---|---|---|---|
| `domains/ocextauth/settings.blood` `tool_link_ids` | extension manifest tool link template | `url[i+1..i+9]` cut multibyte | fixed: boundary check; test `tool link ids skip a multi-byte template without slicing` |
| `domains/ocsettings/migrate.blood` `migrate_root_rels` | saved project setup/action commands | `command[cur2..cur2+17/18]` cut multibyte | fixed: boundary checks; test `root-relative extraction skips a multi-byte command safely` |
| `domains/ocsettings/spaces.blood` `space_edit`, `space_doc` | settings file with UTF-8 BOM | `skip_ws(data,0)+1` sliced inside BOM; parser also needed the BOM skip used by other settings editors | fixed: BOM skip like catalogs/relay; test `space settings edit keeps a UTF-8 BOM and inserts the key after the brace` |
| `domains/ocmanifest/json.blood` | manifest JSON `true/false/null` | fixed slices at `r.at+4/5` cut multibyte | fixed: boundary check; test `multi-byte JSON literals and URL paths stay safe` |
| `domains/ocmanifest/urls.blood` `widget_url_ok`, `template_url_ok` | widget URLs/templates | byte-loop one-byte slices | fixed: full UTF-8 character copy; same test |
| `domains/ocmanifest/tools.blood` `tool_holes`, host check | manifest card templates/URLs | fixed slices and one-byte host slices | fixed: boundary check and byte comparison; test `tool strings and host checks step over multi-byte characters` |
| `domains/ocschedule/cron.blood` `cron_named` | task cron expression | one-byte slice per byte | fixed: full character step; test `multi-byte cron fields are rejected without slicing` |
| `domains/ocext/update.blood` `clear_scratch`, `clear_fetch` | temp/pack file timestamps | `now - mtime` checked subtraction underflow on future mtime | fixed: `std.i64.saturating_sub`; test `future scratch and fetch files are not removed or trapped on underflow` |
| `domains/ocgitrefs/integrate.blood` `visible_state`, `integrate` | saved integration journal | `commits.len() - skippedCommits.len()` underflow | fixed: `std.u64.saturating_sub`; test `integration progress stays zero when skipped commits outnumber commits` |
| `domains/ocforge/value.blood` `cut`, `tail` | every string helper caller (git paths, URLs, labels) | raw `x[from..to]` / `x[from..]` on non-boundary indices, including `gitlab_repo`, `gerrit_repo`, `gitea` callers | fixed at shared helper: clamp and floor character boundaries; test `cut and tail clamp to character boundaries` |
| `domains/ocforge/gitlab_auth.blood` `lab_needs_renewal` | saved auth `expiresAt` | `expires - now` signed overflow | fixed: `std.i64.saturating_sub`; test `gitlab expiry difference saturates on a saved extreme value` |
| `domains/ocforge/gitlab_writes.blood` `lab_parse_uint_at`, `lab_paired_line` | GitLab diff hunk line numbers | `value * 10 + digit` overflow and `old_line += 1`/`new_line += 1` overflow at `u64::MAX` | fixed: checked digit accumulation and saturating increments; test `gitlab hunk numbers refuse integer overflow` |
| `domains/ocforge/github.blood`, `gerrit_read.blood`, `gitea_client.blood`, `gitea.blood` | query `page` and external `x-total-count` | `page * 50`, `page * 20`, `page * limit`, `total + 49` overflow | fixed: saturating arithmetic; tests `github hub search page arithmetic saturates`, `gitea page arithmetic saturates`, `gerrit page start arithmetic saturates` |
| `server/account_claim.blood` provision tickets | internal node/path ticket | node id validated length 12 earlier; paths internal | protected |
| `server/quota_reads.blood`, `server/web_paths.blood`, `server/space_records.blood`, `server/local_pages_image.blood`, `server/page_files.blood`, `server/sync_tasks.blood`, `server/guest_release.blood`, `server/webhook_relay.blood` | saved/remote IDs, dates, sealed bytes | guard lengths/hex/prefixes or boundary before fixed slices | protected |
| `domains/http/server/static.blood`, `domains/http/form.blood`, `domains/ocschedule/calendar.blood` | date/header parsing | ASCII date alphabet/format checked before slices | protected |

### OpenCode, providers, Relay and program output

| Place | Input | What happens | State |
|---|---|---|---|
| `server/net_inspect.blood` `net_host_plain`, `net_module_path` | git remote/submodule URL/path | `host[0..1]` / last byte and `path[1..2]/[2..3]` cut multibyte | fixed: byte checks; test `host and submodule path checks reject multi-byte input safely` |
| `server/lead_sleep.blood` | OpenCode step token counts, model window, message timestamps | `read + hit + wrote`, `tokens +=`, `tokens * 4`, `window * 3`, `at + lifetime + SLEEP_AFTER_CACHE` overflow | fixed: saturating adds/muls and `sleep_due`; tests `lead step token sum saturates instead of overflowing` |
| `server/agent_callbacks.blood` | OpenCode message token counts/context | `sum +=`, `(used * 200 + size)` overflow | fixed: saturating adds/muls; tests `agent context token sum saturates instead of overflowing`, `agent context percentage saturates for huge token counts` |
| `server/session_notice.blood`, `goal_loop.blood`, `own_work.blood`, `waits.blood` | OpenCode job/automation timestamps | `started + delay` overflow | fixed: saturating adds; regression tests in `trap_overflow_tests.blood` |
| `server/account_browser.blood` | account browser host `expiresAt` | `expires * 1000` overflow | fixed: saturating multiply; test `a huge enrolment expiry saturates instead of trapping` |
| `server/login.blood` | pairing/device `until` | `(until - wall) * 1000000 + now` overflow | fixed: saturating i64/u64 arithmetic; test `device expiry difference, multiplication and addition saturate` |
| `server/timer_projects.blood` | per-project schedule counts | sums overflow | fixed: saturating add helper; test `timer summary counts saturate when added across projects` |
| `server/space_disk.blood`, `space_work.blood` | docker sizes / git object sizes | running byte sums overflow | fixed: saturating adds and `space_bytes_add`; test `disk byte totals saturate when volumes and images are enormous` and `space work byte sums saturate on extreme object sizes` |
| `server/custom_icon_routes.blood` | saved icon `updatedAt` | `updatedAt + 1` overflow | fixed: saturating add; test `icon updated timestamp addition saturates` |
| `server/webhooks.blood`, `task_store.blood`, `triggers.blood` | saved webhook/task/trigger timestamps | `at + interval` overflow | fixed: saturating adds; tests `webhook seen timestamps prune without overflowing`, `task lock timestamp addition saturates`, `trigger claim expiry addition saturates` |
| `server/page_sent.blood` `page_deadline` | share request `expiresInHours` | huge finite hours overflow `start +` | fixed: saturating add; test `page deadline saturates a huge requested number of hours` |
| `server/publication.blood` `publication_end` | publication update `hours` | `hours * 3600000 + now` overflow | fixed: saturating multiply/add helper; same test |
| `server/speech_download.blood` `voice_seen` | download `content-length` | `(done*200+total)/(total*2)` overflow | fixed: saturating arithmetic; test `voice download progress saturates extreme byte counts` |
| `domains/oclead/clock.blood`, `recap.blood`, `board_items.blood`, `board.blood` | OpenCode job/event timestamps saved in lead state | `started + PICTURE_MS`, `flight + 240000`, `since + 120000`, `resultAt + 300000` overflow | fixed: saturating adds; test `lead image job time addition saturates`; the other three additions were reviewed and hardened in the same pass |
| `domains/oclead/board_items.blood` `iso`, `domains/ocforge/follow.blood`, `domains/ocnodes/registry.blood`, `delegations.blood`, `domains/ocquota/providers.blood`, `metrics.blood`, `domains/ocsatellite/satellite.blood`, `domains/ocschedule/runtime.blood`, `calendar.blood`, `server/machine_link.blood`, `server/page_sent.blood`, `server/web_scope.blood`, `server/space_channel.blood`, `server/ext_service.blood`, `server/space_docker.blood`, `server/space_place.blood` `space_iso` | saved/remote timestamps in milliseconds and timeouts | `ms.to_i64() * 1000000` and similar millisecond/seconds conversions overflow checked `i64` arithmetic for far-future/far-past values; signed `space_iso` multiplied an unclamped i64 and formatted `ms % 1000` without a floor remainder | fixed: clamp milliseconds to the representable date range or use saturating multiply/add and floor remainder; tests `lead timestamps far past 2262 format without overflow` and `space ISO timestamp saturates far past and before the date range` |
| `domains/ocquota/xai.blood` | provider gRPC/protobuf body | bounds checked before every byte read and recursive slice | protected |
| `domains/ocquota/metrics.blood` `iso`, `domains/ocquota/providers.blood` `mistral_plan` | provider date/plan strings | ASCII check/boundary check before slices | protected |
| `domains/ocforge/*` URL/remote parsers (other than `cut/tail`) | provider/repository URLs and labels | ASCII marker indices, length/hex checks; `cut/tail` now safe | protected |
| `domains/octhemes/archive.blood`, `picture.blood`, `domains/ocext/zip.blood`, `domains/octasks/fault.blood` | binary/JSON parsers | every byte access has preceding length check; parser offsets stay on ASCII/valid boundaries | protected |
| `domains/http/*` response/client parsers | upstream HTTP responses | bounded framing/header parser; malformed response sweep passed | protected |
| `domains/ocproxy`, `server/forward.blood`, `server/pipe.blood` | proxied paths/streams | ASCII prefixes/separators and length checks (one path case fixed above) | protected |

## Live evidence on the final server

All runs used the final built `packages/server-blood` binary from the branch, cleared environment per run, and one live process per sweep. Counts below include all final phases; no crash or trap occurred.

| Sweep | Requests / starts | Result |
|---|---:|---|
| All `lab/routes/old-server.tsv` HTTP addresses with malformed body/query/path/header payloads (39,967 requests) | 39,967 requests, 4 phases | same process alive from start to finish, 0 crashes |
| Same all-address sweep against a fake OpenCode answering malformed HTTP/JSON/SSE/chunked/HTML responses | 39,967 requests, 4 phases | same process alive from start to finish, 0 crashes |
| Raw TCP malformed HTTP/HTTP2 and WebSocket frames | 57 cases, 79 requests | same process alive, 0 crashes |
| Corrupted profile and project files (33 files × 7 variants: empty, truncated JSON, invalid UTF-8, NUL, deep nesting, huge/negative numbers, wrong types) | 7 server starts, 77 requests | each start answered `/health` and routes; 0 crashes |
| Targeted malformed probes (Forwarded UTF-8, Content-Type charset UTF-8, `/nodes/` folder UTF-8, extension install URLs, page link) | 8 probes | 0 crashes; `POST /api/guests {"url":"🔥🔥"}` answers `400 {"error":"invalid-url"}` like the old server |

The generic all-address sweep payloads covered: empty and truncated JSON, deeply nested arrays, huge and negative integers, floats like `1e999`, NaN/Infinity in JSON, truncated UTF-8 bytes, emoji cut at byte boundaries, NUL bytes, 70 KB strings, wrong JSON types, malformed query numbers and ranges, malformed `Range`/date/`Content-Length`/`Content-Type`/`Host`/`Forwarded`/cookie headers, malformed path parameters, and path values such as `/nodes/...é`, `move`, `/`, `%00`, `%FF`, long segments and traversal strings. The raw sweep covered malformed request lines, header names/values, duplicate and negative Content-Length, chunked framing, oversized targets/headers, HTTP/2 prefaces and frames, WebSocket upgrade variants and WS frames (reserved bits, bad opcodes, unmasked, oversized lengths, invalid UTF-8, fragmented control frames).

## Automatic lint

Blood's existing `lint` (`lab/blood.sh lint`, `blood lint server`) exposes no custom-rule or plugin hook in this repository and the repository has no Blood lint configuration for trap patterns. Indexing, slicing and arithmetic traps are type/ownership-context dependent, so a text rule would be noisy and is not cheaply possible without new infrastructure. No new lint infrastructure was added; the existing lint is run clean.
