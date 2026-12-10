# NSH browser and VS Code gate

**Browser: keep the React UI for now.** The packaged NSH 0.9.0 DOM target starts and streams in Chrome and WebKit and uses less renderer memory. A scrollbar patch removes most per-frame layout and paint work in the NSH-only A/B. In the direct comparison with the patch, React still takes less scroll CPU in all three pairs: 8.7% vs 17.4% of a core at the renderer.

**VS Code: viable with the page-realm change.** The stock package fails to start. With the patch, the app starts from extension resources under `script-src <webview> 'wasm-unsafe-eval'`, with no `unsafe-inline` or `unsafe-eval` in `script-src`, and editing and the host bridge work. Comparable webview memory has not been established.

This checkout preserves the evidence and patch artifacts. The shipped React browser and VS Code paths and the NSH patch series do not use these patches. The async history adapter under `web/` is a benchmark experiment only.

## Chrome measurements on the M5

Six alternating pairs; fresh headed Chrome and HTTP cache disabled, 1280×800 CSS pixels, React production build from this checkout. The NSH bench uses the 100-turn recorded history plus two scripted turns (1,214 parts), and React uses independently seeded 100-turn history with the same fixture models. React streams from the fixture provider; NSH replays 6,973 recorded characters and twenty tool calls over about 25 seconds. CPU is process CPU time as a percentage of one core; memory is macOS `footprint`. The scroll stimulus was a 15-second CDP gesture series at a requested 2,800 px/s with reversals. Real distance differed, so the CPU figures are not an equal-distance comparison. Stream capture took a screenshot partway through each sample.

| Metric | React median (range) | NSH median (range) |
|---|---:|---:|
| Ready marker observed by paired harness | 1,719 ms (1,361–2,286) | 2,005 ms (1,809–2,294) |
| First-screen assets requested, raw | 12.58 MB | 9.10 MB |
| Same assets, Brotli quality 11 | 3.15 MB | 2.67 MB |
| Idle page renderer footprint | 278 MB (256–283) | 220 MB (218–222) |
| Idle whole Chrome footprint | 588 MB (559–651) | 497 MB (471–503) |
| Idle JS heap | 69.3 MB (56.5–94.9) | 4.0 MB (4.0–4.0) |
| Scroll renderer CPU | 17.1% (13.8–20.0) | 17.0% (14.8–26.7) |
| Scroll whole Chrome CPU | 24.6% (20.2–28.6) | 25.4% (22.3–39.5) |
| Scroll distance | 42,253 px (41,496–43,323) | 51,477 px (51,242–51,595) |
| Stream renderer CPU | 10.9% (8.0–14.1) | 5.5% (4.4–7.4) |
| Stream whole Chrome CPU | 19.2% (17.2–23.3) | 8.6% (6.9–12.0) |

`evidence/chrome-pairs.json` holds the round-level measurements. The paired startup number is **not time to paint**: the observer sampled the ready marker only after a long task. In a separate three-run DOM-marker/two-animation-frame probe, the NSH prototype painted in 330–395 ms and then blocked the main thread for 1.38–1.62 s. React painted the selected transcript marker in 2.14–2.54 s in that separate probe. These are different markers and not a paired speedup estimate.

The block was in NSH's first highlighting call, not download: a standalone syntect probe deserialized the dump in 3–5 ms, then spent 480–812 ms on the first TypeScript block with fancy-regex and about 8 ms on the second. Moving tokenization to a Web Worker removed the post-paint long task in the probe (244–438 ms to paint, startup tasks of 58–192 ms, no 1.4–1.6 s task); the completed stream still displayed highlighted code. The worker adds 1.24 MB raw WASM, requested only when code needs highlighting. The main table precedes this change.

The empty mixed app shipped a 4.23 MB engine WASM (1.19 MB Brotli); the cold package took 348 s including 307 s to build the web runtime. The transcript prototype's engine is 6.55 MB raw / 1.73 MB Brotli; the first syntax download added 0.92 MB raw / 0.80 MB Brotli. The table counts deduplicated requests, including the syntax dump when requested, and excludes API data. The deployed prototype had recorded fixture data embedded in its JS; it is not a shipping app size.

### Real transcript

`gate/transcript` at `b34d73f106` packages and runs in Chrome. `web/transcript-fixture.patch` embeds the fixture files on WASM (the original reader uses local disk) and uses NSH's portable clock. This adds the recorded history to the binary: 8.88 MB raw / 1.92 MB Brotli for engine, crate and fixture data. The viewport shows the real sidebar, composer, collapsed turns and Rust-owned message bodies.

| Metric, four pairs | React median (range) | NSH median (range) |
|---|---:|---:|
| Ready marker observed by harness | 1,919 ms (1,472–2,306) | 1,941 ms (653–2,335) |
| First-screen assets requested, raw | 12.58 MB | 10.21 MB |
| Same assets, Brotli quality 11 | 3.15 MB | 2.84 MB |
| Idle page renderer footprint | 279 MB (272–330) | 236 MB (235–236) |
| Idle whole Chrome footprint | 593 MB (571–661) | 516 MB (506–525) |
| Idle JS heap | 82.8 MB (58.9–104.8) | 5.6 MB (5.6–5.7) |
| Stream renderer CPU | 11.6% (9.5–14.0) | 10.9% (8.9–11.3) |
| Stream whole Chrome CPU | 19.3% (16.8–24.5) | 14.6% (13.5–14.8) |

Screenshots confirmed both apps were visibly streaming. This series uses the upstream transcript's built-in highlighting path, and the paired ready-marker time can include the same initial syntax task. The first scroll selector picked the NSH sidebar (3,312 px per round), so those scroll numbers are invalid. The stream results use unequal preconditioning for that reason and should be treated as provisional.

The second series selected the transcript by `testID`, repeated only scroll, and confirmed that the gesture hit the transcript. It again requested 2,800 px/s over 15 seconds; virtual-list measurements and browser scrolling produced different actual travel.

| Corrected scroll target, four pairs | React median (range) | NSH median (range) |
|---|---:|---:|
| Renderer CPU | 11.2% (8.9–11.7) | 22.8% (21.9–24.6) |
| Whole Chrome CPU | 16.6% (13.0–17.6) | 33.5% (32.0–37.6) |
| Distance over 15 s | 31,263 px (31,230–31,327) | 52,841 px (52,638–53,017) |

This gesture series delivered unequal motion. The paired series below supersedes it for comparing CPU at equal travel. Raw samples: `evidence/chrome-real-scroll.json` and `evidence/chrome-real-stream.json`.

### Matched scroll

The driver moves the actual transcript scrollers through two 7,500 px out-and-back trips at 2,000 CSS px/s, and reads the actual position each frame. A full warm pass runs first. Every measured pass returned to the same warm endpoint (React 482,704 px; NSH List 69,803 px), with zero samples more than 12 px off target and 899–901 animation frames. This controls travel and rate; it does not equate logical row counts, content, or input dispatch. The gesture test above covers actual wheel-like input.

| Four alternating pairs | React median (range) | NSH median (range) |
|---|---:|---:|
| Distance over 15 s | 29,995 px (29,992–29,995) | 29,992 px (29,983–29,995) |
| Renderer CPU | 14.9% (7.5–17.7) | 23.6% (18.9–29.2) |
| GPU process CPU | 5.5% (2.3–7.1) | 6.6% (5.5–7.8) |
| Whole Chrome CPU | 20.8% (12.4–27.2) | 31.0% (25.0–37.2) |

React used less renderer CPU in all four pairs; the median within-pair gap was 11.0 points. One separate traced pass per variant found the largest difference in Blink's `Paint`: 143 ms for React and 1,905 ms for NSH, of which 1,780 ms was attributed to the document (882 paint events, with the initial clip covering the viewport). Layout was also more frequent in NSH (922 vs 54 layouts, 214 vs 47 ms by CDP). The profiler sampled 97 ms of NSH WASM self time. On this warmed path, those figures point to painting and repeated browser layout rather than Rust execution or first-use highlighting. Trace categories are inclusive and must not be added together; use the untraced process samples for the CPU comparison.

Evidence: `evidence/chrome-matched-scroll.json` and `evidence/chrome-matched-{react,nsh}-profile.json`. Re-run the driver with `--real-transcript --matched-scroll --phases start,scroll`; add `--profile-scroll <existing-directory> --rounds 1` for the separate CDP capture, then summarize each profile prefix with `node bench/web/scroll-profile.mjs <prefix>`.

Applying `will-change: scroll-position` to the NSH List did not reduce CPU (three alternating pairs: 28.0% median renderer CPU baseline, 29.1% with the hint). `LayerTree` showed that the List already had a composited scrolling layer, and the hint did not change its compositing reasons. The traced control showed 923 layout invalidations on the List in about 900 frames; NSH's custom scrollbar rewrites the thumb's `top` or `left` on each scroll. This made the thumb a more specific candidate than adding a scroll layer. Raw samples and layers: `evidence/chrome-nsh-scroll-promotion*.json`; profiles: `evidence/chrome-scroll-promotion-*-profile.json`.

Moving the thumb along its track with `transform` instead of changing `top` or `left` reduced renderer CPU in all three alternating NSH pairs, from 13.8% (13.3–20.3) to 10.1% (9.5–13.1). Whole Chrome medians were 18.8% and 16.1%, respectively. The controlled path traveled 29,988–29,997 px in every pass. The separate trace had 923 vs 34 layouts and 1,055 vs 135 ms of inclusive `Paint`. That isolates a per-frame layout and paint cost in the custom scrollbar. This A/B used a temporary overlay of one generated JS asset for the same NSH 0.9.0 artifact and WASM; run variance between different slots makes its unpatched baseline unsuitable for comparing with the earlier React series. Evidence: `evidence/chrome-nsh-scroll-thumb.json` and `evidence/chrome-scroll-thumb-*-profile.json`.

The follow-up alternated the patched package directly against React. The warmed path stayed within 29,986–29,996 px in 15 s at 899–900 frames, with no off-target samples. React remained ahead in all three pairs.

| Three alternating pairs | React median (range) | NSH with thumb patch median (range) |
|---|---:|---:|
| Renderer CPU | 8.7% (8.7–13.1) | 17.4% (16.3–22.0) |
| GPU process CPU | 3.0% (2.9–4.6) | 9.0% (8.4–11.3) |
| Whole Chrome CPU | 12.2% (12.0–20.3) | 26.8% (25.3–34.0) |
| Distance | 29,993 px (29,992–29,996) | 29,987 px (29,986–29,992) |

A real 30 px pointer drag of the vertical thumb moved both Lists from 69,803 to 80,899 px. The starting thumb rectangles matched within 0.01 CSS px; both Lists grew by the same amount during the drag as virtual rows were measured. The test's fixed-height distance predictor failed on both builds, so the recorded control and candidate positions, rather than that prediction, establish equality. Horizontal drag and the patched package on other browser engines were not exercised. Evidence: `evidence/chrome-matched-scroll-patched.json` and `evidence/chrome-scroll-thumb-drag.json`. The upstream-ready patch and PR draft are in `../patches/nsh/scrollbar-thumb-transform.{patch,md}`.

## Browser behavior

| Check | Chrome | WebKit 26.5 (Playwright) | Firefox |
|---|---|---|---|
| Packaged app mounts; real mixed crate exports are callable | Yes | Yes | Unverified: both local Firefox harnesses failed before loading any app |
| Select and copy multiple mounted rows in screen order | Yes, 623 chars | Yes, 623 chars | Unverified |
| Find mounted text | Yes | Yes | Unverified |
| Find phrase across formatting | Inline-code probe found; bold probe missed | Found both in final run | Unverified |
| Find unmounted history (turn 40 from the end) | Missed, as in React | Missed, as in React | Unverified |
| Clipboard | Write and read via browser | Click-to-write works; read not verified | Unverified |
| Input / keyboard | Typing, Tab and CDP IME composition/commit pass | Typing and Tab pass | Unverified |
| Back and forward | Both update app URL state | Both update app URL state | Unverified |
| Zoom | Ctrl-wheel left to browser after patch; transcript relayout at 853×533 | Same checks pass | Unverified |
| Accessibility | Chromium AX exposes buttons, textbox, headings and text; no semantic list, table or paragraph in this NSH prototype | Not independently inspected | Unverified |
| WS text and binary echo, server push, drop and reconnect | Pass | Pass | Unverified |

Find used the engine's `window.find`, not automated inspection of the Cmd+F chrome. It only sees mounted searchable DOM; CSS-positioned runs can also affect matching. Full history search needs an app search across loaded and paged messages with a scroll-to-result path. The benchmark's WS server is a localhost fixture: passing establishes transport, binary and reconnection behavior, not interoperability with production terminal or relay protocols. WebKit reported strict-CSP stylesheet diagnostics under automation, without an observed loss of the tested screen. Safari.app itself was not verified.

## VS Code

![Packaged NSH transcript in an isolated VS Code Extension Development Host](evidence/vscode-nsh.png)

VS Code 1.148 / Electron 43 / Chrome 150. The VS Code service worker serves resources to its document, not the hidden `about:blank` document the stock NSH runtime uses. The bootstrap fails there even though a probe fetch in the outer document gets HTTP 200. [`page-realm.patch`](../patches/nsh/page-realm.patch) opts the test extension into running NSH in the already-controlled page. Under that policy the extension resource WASM started, CDP typed and committed `日本語`, Copy reached `vscode.env.clipboard`, Cmd+C across transcript rows reached the system clipboard, and a `themeChange` message updated dark → light → dark. No CSP violation was reported by the webview probe. [`ctrl-wheel-zoom.patch`](../patches/nsh/ctrl-wheel-zoom.patch) also keeps Ctrl-wheel usable in regular browsers when no app gesture claims it.

Memory attribution failed: closing and reopening panels in the shared workbench renderer produced deltas of −66 to +8 MB for NSH and −57 to −31 MB for React, with no verified matching React screen in the measurement runs. These are **invalid** as webview memory. A separate renderer did not appear in the isolation pilot. A valid next run needs either a fresh matched workbench per variant (same empty control, same loaded session, process tree footprint) or an attributable webview renderer in both builds.

## Rust data crate

The mixed app from `gate/data` at `a0f34c40d8` linked and packaged for web using NSH 0.9.0 and `wasm-bindgen` 0.2.130. Its runtime was 6.68 MB raw / 1.89 MB Brotli, and its bindgen glue was 11.3 KB raw / 3.5 KB Brotli. The initial cold link took 5 min 50 s and needed the matching bindgen CLI at package time. The Rust target uses the browser transport in opencode-kit (XHR for reads, streamed fetch for SSE); packaging proves linkage, with browser behavior measured separately.

In Chrome the stock data crate loaded the session list and opened `/api/event` (both HTTP 200), but opening a session left the history worker idle. Calling Rune's browser task pump wakes the queued request; the blocking client then rejects the streamed message page. The bench adaptation in `web/data-browser.patch` reads that page asynchronously with NSH `fetch` and decodes it with opencode-kit. The successful smoke loaded five history rows and updated the open transcript to seven after dispatching a fixture prompt from outside Chrome; the browser logged no second history GET. This confirms live SSE-driven row updates through Rust. It does not verify per-token delivery, the browser-side send path, production authentication, or reconnect.

## Reproduction

Run from `packages/nsh` at `2f8587f13b` (`gate/web`), where the benchmark harness lives. The commands below use the heavy-run queue for the build, stand and measurement:

```sh
node bench/web/fixture.mjs
bench/web/build.sh
node bench/web/serve.mjs bench/web/.nsh/out/OpenChamberTranscriptBench --port 4174
```

`fixture.mjs` reads the recorded history and stream from `~/.openchamber-nsh/fixtures/transcript`. For a paired series, point `--react` at an isolated production React server with a seeded session selected in its URL. `--react-stream` takes a command that sends a fixture-model message to that session. `--nsh` points at the NSH site. `--rounds` defaults to 5, and `--out` saves the raw JSON. Summarize it with `node bench/web/report.mjs <series.json> --react-dist ../web/dist --nsh-site bench/web/.nsh/out/OpenChamberTranscriptBench`.

For browser behavior checks, run `bun bench/web/ws-echo.mjs` on port 4790. In a disposable desktop session, set `NSH_GATE_USE_SYSTEM_CLIPBOARD=1` and `PLAYWRIGHT_DIR` to a scratch directory containing Playwright. Run `node bench/web/behavior.mjs --nsh http://127.0.0.1:4174/ --browser chrome`, or substitute `webkit`. `--react` adds the React comparison, and `--shots` writes screenshots.

For VS Code, `NSH_GATE_AUTOOPEN=panel bench/vscode/run.sh 9555` opens the app in an isolated development host. With `NSH_GATE_REPORT` and `NSH_GATE_CONTROL` set to scratch files, `node bench/vscode/check.mjs 9555 <report> <control> <shots-dir>` exercises the webview. Clipboard automation requires the same opt-in because VS Code profiles and browser contexts share the OS clipboard.
