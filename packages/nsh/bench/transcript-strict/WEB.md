# Strict web transcript gate

This is the reopened browser gate, on `84b807f410`, using the same 910 message records, 1,214 parts, and 6,973-character replay as the strict desktop fixture. The archived [`WEB-GATE.md`](../WEB-GATE.md) used an independently seeded React history and a shorter matched scroll.

## Method

The production React reference was built with only the strict harness's history probe. The isolated replay stand served its recorded OpenCode 2.4.5 history; each React run verified the same 910 message IDs and ignored the known location marker. NSH used its real TSX `ChatScreen` and Rust transcript with the same recording embedded. The benchmark adapter selected that replay on web, used the portable Rust clock and avoided filesystem access on WASM. This is a rendering benchmark; it does not compare shipping browser network stacks.

Both apps used a 956×756 CSS-pixel transcript viewport, one 15-second warm traversal, and one 15-second measured 41,550 px traversal. React's first synthetic wheel releases its scroll-to-tail lock before either traversal. The measurements rejected off-target and incomplete runs and verified the warmed endpoint, actual distance and frame liveness. Reported CPU is a percentage of one core including renderer threads, with GPU process CPU separate. Trace captures are diagnostic; do not average them with the uninstrumented headed pairs.

Launchers used an explicit environment and synthetic replay. The single Linux Xvfb pilot reported Mesa llvmpipe and timed out on the original WASM fixture filesystem bug. It produced no scroll result. The corrected replay WASM built on Yulia's M5 in 112 s, with SHA-256 `025ca7c9cec8931452d157cf081f9fa1650087caecd890da4334dc41bbac4815`. The two Macs ran separate headed Chrome series with ANGLE Metal.

## Headed reference

NSH had the previously verified transform-thumb patch. Ready time is the visible transcript DOM marker observed by the harness; it is not Chrome's First Contentful Paint. Memory is idle page renderer footprint, sampled before history warm-up.

| Pair | Renderer CPU, React / NSH | GPU CPU, React / NSH | Distance, React / NSH | Ready, React / NSH | Idle memory, React / NSH | Stream renderer, React / NSH |
|---|---:|---:|---:|---:|---:|---:|
| 2 | 13.6 / 11.2% | 3.6 / 5.0% | 41,548 / 41,543 px | 2,721 / 1,313 ms | 273 / 226 MB | — |
| 3 | 16.0 / 17.6% | 5.1 / 6.9% | 41,535 / 41,539 px | 2,340 / 1,150 ms | 274 / 222 MB | 12.2 / 10.9% |
| 4 | 14.3 / 17.2% | 4.9 / 6.7% | 41,533 / 41,542 px | 1,465 / 1,210 ms | 266 / 224 MB | 11.9 / 7.5% |

The reference NSH package loses scroll CPU in two of three pairs. It reaches content sooner and uses less idle renderer memory in all three. In the two streaming pairs, React consumed all 6,973 characters and NSH mounted the recorded reply's final line; NSH used less renderer CPU both times.

## Browser-owned transcript scrollbar

The browser already composes the transcript with a native `overflow` scroll layer. The local candidate restores its thin browser scrollbar and skips NSH's sticky DOM thumb only on the transcript, leaving the List and its virtual rows intact. The package overlay changed one JS branch; the WASM and UI were identical.

| Headed NSH A/B | Renderer CPU, custom / browser | GPU CPU, custom / browser | Distance, custom / browser |
|---|---:|---:|---:|
| 1 | 16.3 / 11.7% | 6.4 / 4.1% | 41,550 / 41,543 px |
| 2 | 17.2 / 13.1% | 6.7 / 4.3% | 41,532 / 41,541 px |

In an independent headless Metal trace over the same scroll path, renderer main-thread CPU fell from 1,217 ms to 969 ms, and `Layerize` from 293 ms to 46 ms. Raster tasks fell from 1,072 to 178; their worker CPU was only 24 vs 18 ms. Main-thread Paint grew from 338 to 403 ms, and layout stayed near 24 ms. The useful change was removing the thumb's layer work and GPU dispatch, not a reduction in WASM layout or total paint. GPU main-thread work fell from 353 to 199 ms.

The first direct headed browser-scrollbar/React batch was rejected by the foreground/input guard before React's timed phase. NSH's unpaired 8.8% is not a gate result.

A direct comparison with the guarded patch, in headless Chrome on M5 with Metal compositing and tracing enabled, completed 41,544 px on both sides at 902 frames. NSH used 12.3% renderer and 3.4% GPU process CPU against React's 18.5% and 3.8%. Main-thread CPU was 962 ms for NSH and 1,330 ms for React. NSH still paid more for Paint (506 vs 210 ms), but had less main-thread work overall and less time in Layerize (50 vs 69 ms). The ready marker was 452 vs 2,041 ms and idle renderer footprint was 207 vs 251 MB. This is attribution evidence, separate from the uninstrumented headed pairs below.

## Direct headed pairs with the guarded patch

### Bohdan's M5

All three alternating pairs passed the viewport, scroll and replay checks. Each React run counted all 6,973 streamed characters, and the last recorded line was visible in each NSH run.

| Pair | Order | Renderer CPU, React / NSH | GPU CPU, React / NSH | Whole Chrome, React / NSH | Distance, React / NSH | Ready, React / NSH | Idle renderer, React / NSH | Stream renderer, React / NSH |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 5 | NSH → React | 13.8 / 12.2% | 4.5 / 4.3% | 18.8 / 17.6% | 41,544 / 41,549 px | 2,371 / 1,237 ms | 259 / 225 MB | 10.9 / 9.5% |
| 6 | React → NSH | 14.7 / 9.8% | 4.2 / 3.4% | 19.9 / 14.2% | 41,550 / 41,539 px | 2,609 / 1,570 ms | 257 / 226 MB | 11.2 / 8.5% |
| 7 | NSH → React | 14.2 / 11.3% | 4.8 / 4.0% | 20.0 / 16.4% | 41,536 / 41,549 px | 1,612 / 1,290 ms | 266 / 226 MB | 9.9 / 8.7% |

The median renderer share was 11.3% for NSH and 14.2% for React. NSH won each pair, including when it ran first. Results from the other Mac are tracked separately.

### Yulia's M5 (Mac2)

Mac2 used the same React build, patched JavaScript, WASM, and recording, verified before measurement against the source artifact hashes. The fixture's private OpenCode database paths were relocated for Mac2; React still verified all 910 message IDs.

| Pair | Order | Renderer CPU, React / NSH | GPU CPU, React / NSH | Whole Chrome, React / NSH | Distance, React / NSH | Ready, React / NSH | Idle renderer, React / NSH | Stream renderer, React / NSH |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 8 | React → NSH | 19.2 / 14.3% | 6.7 / 5.6% | 25.9 / 20.1% | 41,550 / 41,550 px | 1,089 / 756 ms | 247 / 220 MB | 12.8 / 12.7% |
| 9 | NSH → React | 17.7 / 13.9% | 6.4 / 5.6% | 24.1 / 19.6% | 41,525 / 41,549 px | 1,048 / 726 ms | 263 / 221 MB | 12.3 / 12.3% |

The median renderer share was 14.1% for NSH and 18.45% for React. Both replay checks passed; stream CPU was essentially tied. The guarded patch met the Chrome scroll target on all five direct pairs across the two machines. The samples are paired within each machine; renderer CPU levels are not pooled across Macs.

See [`web-transcript-native-scrollbar.patch`](../../patches/nsh/web-transcript-native-scrollbar.patch) and its adjacent PR text for the candidate.
