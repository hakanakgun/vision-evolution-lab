# iOS / WebKit benchmark reload investigation

## Status

Mitigation validated on the current physical-device test, while the historical root cause remains unproven. Starting with diag12, the normal iOS architecture no longer loads the JSEP-capable ONNX Runtime bundle for Tiny/SSD/YOLOX; those direct ORT models use the standard non-JSEP WASM distribution instead. On 2026-09-22, that path completed five consecutive full four-model Benchmark ×20 runs on the user's physical iPhone/Brave session without an abrupt reload.

On a physical iPhone running an iOS browser, repeated sequential benchmarking of all four detector runtimes can silently recreate the page. Most observed failures do not include an orderly `pagehide` and do not produce a catchable JavaScript exception before the new page instance starts.

On 2026-09-26, the user reported a separate YOLOv1 failure on a physical iPhone: the ~516.3 MiB model transfer completed, then the browser recreated the page while detection/session work was starting. v0.21.1 reduced avoidable peak memory by verifying the six already-pinned chunk SHA-256 values incrementally instead of hashing the reconstructed buffer again, and disabled `enableCpuMemArena`, `enableMemPattern`, and ORT weight prepacking for the YOLOv1 iOS/WASM session. On 2026-09-27 the user repeated the test on the same physical iPhone: transfer again reached 100% (516.3 MiB), the UI entered verification/session initialization, and the page recreated before inference completed. That result falsifies the working assumption that the v0.21.1 reductions were sufficient on this device. It does not by itself identify the native termination mechanism.

Later on 2026-09-27, after v0.22.0 introduced the JSPI + OPFS external-data path, the user tested the same physical iPhone class in Brave-WebKit / iOS 18.7. The runtime reported `WASM-JSPI · dynamic INT8 weights`; inference completed with 3 detections, the normal Benchmark ×20 completed, and the page did not recreate. After a page refresh, the persistent OPFS external-data cache was reused without another model download: model transfer was 0.00 ms, session initialization 812 ms, inference 2061 ms, and end-to-end 3212 ms for the observed run. This validates the tested device/browser/OS path and the refresh-cache reuse behavior; it does not establish broad Safari, iPhone, or iOS compatibility.

On 2026-09-23, the user reported a five-model Benchmark ×20 and Model Race completing on iOS 18.7 / Brave-WebKit, including RT-DETRv2 R18. The measured warm inference results were:

| Model | Backend | p50 | p90 | p50 end-to-end | Timing variation |
| --- | --- | ---: | ---: | ---: | ---: |
| Tiny YOLOv2 | WASM | 176.5 ms | 179.0 ms | 179.0 ms | 1.6% |
| SSD-MobileNetV1 INT8 | WASM | 87.0 ms | 89.0 ms | 88.0 ms | 1.6% |
| YOLOX-Nano | WASM | 37.0 ms | 38.0 ms | 41.0 ms | 2.1% |
| RT-DETR R18 | WebGPU fp16 | 171.0 ms | 182.0 ms | 171.0 ms | 4.0% |
| RT-DETRv2 R18 | WebGPU fp16 | 178.0 ms | 183.0 ms | 178.5 ms | 3.2% |

These are user-reported results from one iPhone session, not a cross-device performance guarantee. The Model Race image run is also a one-image comparison, not a dataset-level accuracy evaluation. The completed tests do not cover sustained Live Camera inference.

On 2026-09-27, the user ran a broader v0.22.2 physical-iPhone / Brave-WebKit / iOS 18.7 regression sweep. Model Race ×20 completed for Tiny YOLOv2, SSD-MobileNetV1 INT8, YOLOX-Nano, RT-DETR R18, and RT-DETRv2 R18 without a reported page recreation. Individual Benchmark ×20 also completed for Faster R-CNN R50-FPN INT8 (p50 9199 ms, p90 9520 ms, CV 17.2%), YOLOv1 (p50 2252 ms, p90 2592 ms, CV 6.9%), Tiny YOLOv2 (p50 180.5 ms, p90 183 ms), SSD-MobileNetV1 INT8 (p50 84 ms, p90 86 ms), DETR R50 (p50 3920 ms, p90 4374 ms), YOLOX-Nano (p50 36 ms, p90 36 ms), RT-DETR R18 (p50 180 ms, p90 184 ms), LW-DETR-tiny (p50 635 ms, p90 647 ms), RT-DETRv2 R18 (p50 183 ms, p90 191 ms), and D-FINE-N (p50 289.5 ms, p90 301 ms). YOLOS-tiny completed a single inference but no ×20 benchmark was supplied. These are measurements from one device/session and do not establish cross-device compatibility, dataset-level accuracy, or sustained Live Camera stability.

On 2026-09-24, after the v0.13.4 telemetry/input-label correction, the user reported LW-DETR-tiny completing Benchmark ×20 in Brave-WebKit on iOS 18.7 using direct ONNX Runtime Web/WASM fp32: p50 612 ms, p90 616 ms, min–max 590–621 ms, CV 1.1%, p50 end-to-end 617 ms, and 15 visible detections at confidence 0.40. The run used the standard `ort.wasm.min.js` path with WASM SIMD, one thread, and no cross-origin isolation; WebGPU was available but LW-DETR did not use it. The model input was 640×640; the model transfer was 12 ms and ONNX session creation 412 ms, with the model shown as cached. This is one user-reported device/session and image; it does not establish detection accuracy, Safari compatibility, sustained stability, or broad iOS support.

On 2026-09-24, the user verified the v0.15.1 front/rear camera control on a physical iPhone in Brave-WebKit: the front camera opened successfully and Live Camera resumed. The same rear-camera session exposed browser zoom controls with an observed WebKit-reported lower bound around 0.53× and a maximum of 5×; the initial v0.15.1 UI produced intermediate values such as 1.48× because it divided the reported range into 20 equal steps. v0.15.2 replaces that UI stepping policy with clean capability-bounded levels; that new stepping behavior still requires physical-device confirmation.

A later physical-iPhone smoke test confirmed YOLOX-Nano could run in Live Camera on the tested session. This is functional device evidence for that model/path only; it does not replace the pending seven-model matrix, multi-minute soak, Safari comparison, or fallback tests.

## Physical iOS tests still pending

- In Live Camera, use its model picker to run each of the seven live-capable models, including newly enabled D-FINE-N and LW-DETR-tiny; verify the displayed model/backend, nonzero frame count, plausible boxes, and no page reload.
- While the camera is running, switch models from the Live Camera picker and confirm the camera stream stays open, inference resumes on the new model, and a failed switch restores the previous model when possible. Also stop and restart the camera for each model.
- Run a 2–5 minute camera soak with RT-DETRv2 and YOLOX-Nano, then stop and restart; watch for page reload, frozen frames, thermal slowdown, or an unresponsive stop control.
- Test camera permission denied/revoked, switch rear → front → rear while inference is running, and verify the selected model runtime stays active while the camera stream is reacquired. On the rear camera, record the reported zoom min/max/current values, exercise zoom out/in/reset, and confirm controls are hidden if the track does not expose zoom. Also test rotation and background → return.
- Repeat the Live Camera checks in iOS Safari as well as Brave; the benchmark screenshot establishes only the reported Brave/WebKit path.
- Verify fallback on a configuration where WebGPU is unavailable or rejected, especially RT-DETR and RT-DETRv2 WASM fallback, if such an iOS/browser combination is available.

The current working hypothesis is browser content-process termination under memory pressure or a related WebKit/runtime allocation problem. This remains a hypothesis, not a proven root cause.

## Symptom boundaries

Keep these distinctions explicit:

- model loaded != inference succeeded
- pipeline initialized != detections returned
- WebGPU available != graph execution stayed on WebGPU
- `dispose()` / `release()` returned != native/WASM/GPU memory was reclaimed immediately
- page recreation != JavaScript exception
- event-loop gap != crash proof

Apple exposes `WKNavigationDelegate.webViewWebContentProcessDidTerminate` to native WKWebView hosts specifically because web content runs in a separate process that may terminate independently of page JavaScript. A normal web page cannot directly receive that native delegate callback.

Primary reference:
- Apple WKNavigationDelegate, content-process termination: https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate(_:)

## Current physical-device evidence

Latest completed diag9 reclamation evidence before the diag10 instrumentation patch:

- R1 — final RT resident, 0 ms inter-attempt delay: **10/10**
- R2 — final RT disposed, 0 ms delay: **10/10**
- R3 — final RT disposed, 3000 ms delay: **abrupt reload at attempt 7/10**
- R4 — final RT disposed, 10000 ms delay: **pending at the time of the checkpoint**

The R3 failure's last durable coarse stage was `rtdetr-start`. Immediately before that, SSD and YOLOX had completed and their release paths had returned. All model-resident booleans were OFF immediately before RT initialization.

The old recovery UI advanced the persistent matrix cursor to R4 and could therefore display `R4 1/10` even though the failure happened in R3 and R4 had not started. diag10 changed that presentation to show the failed case/attempt separately and the next case as pending. diag11 additionally accepts a deep durable critical stage during recovery only when its diagnostic attempt, matrix case, and case-attempt match the interrupted run; lightweight `diag=2` therefore cannot inherit a stale deep-stage record from an earlier `diag=3` session.

## What existing evidence does not support

Current evidence does **not** justify any of these conclusions:

- "RT-DETR resident memory is the root cause"
- "RT-DETR dispose is the root cause"
- "WebGPU is required for the failure"
- "0 ms cadence is the root cause"
- "3000 ms is sufficient reclaim time"
- "SSD is the leaking model because a failure once happened near SSD startup"

RT-DETR alone has completed 20-run WebGPU fp16 testing without reproducing the delayed page recreation. Full-four and all-WASM configurations have both reproduced failures. R1 and R2 can also complete 10/10.

The pattern remains compatible with a cumulative high-water mark, delayed reclamation, allocator fragmentation, runtime construction overhead, or a browser content-process memory threshold crossed by the next large allocation.

## Diagnostic mode

Only `?diag=3` remains active in the runtime. The earlier `diag=1`, `diag=2`, and automated R1–R4 reclamation matrix were investigation scaffolding and are now retired from the shipped code after the standard-WASM iOS mitigation passed the current regression test. Their historical results remain documented above.

Deep mode keeps the focused evidence path needed if an abrupt reload returns:

- manual model selection and optional inter-model settle delay;
- manual backend selection where an adapter exposes a diagnostic backend;
- one unmeasured warm-up plus 20 measured runs for the selected models;
- optional final-runtime residency followed by a separate **Dispose resident** probe;
- a bounded 200-event crash-safe journal and a lightweight durable critical-stage record;
- window `error`, `unhandledrejection`, lifecycle, navigation, cache/fetch, session create/release, first-allocation, and RT-DETR pipeline boundaries;
- copyable Black Box text and full diagnostic JSON.

For controlled direct-ORT comparison, `?ort=webgpu` and `?ort=wasm` work independently of `diag=3`. The legacy `?ort=jsep` selects WebGPU / Asyncify, not true JSEP. Do not load both bundles into the same page.

The diagnostic export does not claim to know process RSS. `performance.memory` remains unavailable where the browser does not expose it. WASM linear-memory bytes are only valid if an actual runtime object exposes them.

## Historical upstream finding that motivated diag12

Before diag12, the page loaded:

`onnxruntime-web@1.30.0/dist/ort.webgpu.min.js`

ONNX Runtime's current source and deployment documentation distinguish the standard WASM artifact from the JSEP-enabled WASM artifact used by its WebGPU-capable browser distribution:

- standard: `ort-wasm-simd-threaded.wasm`
- JSEP-capable: `ort-wasm-simd-threaded.jsep.wasm`

References:
- ORT environment/source comments for JSEP vs default WASM artifacts: https://github.com/microsoft/onnxruntime/blob/main/js/common/lib/env.ts
- ORT WASM import logic selecting the JSEP artifact in a JSEP-enabled build: https://github.com/microsoft/onnxruntime/blob/main/js/web/lib/wasm/wasm-utils-import.ts
- ORT deployment artifact table: https://onnxruntime.ai/docs/tutorials/web/deploy.html
- ORT WebGPU setup explicitly uses `ort.webgpu.min.js`: https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html
- jsDelivr 1.30.0 distribution contains both standard and JSEP artifacts: https://cdn.jsdelivr.net/npm/onnxruntime-web@1.30.0/dist/

This mattered because the diag9 all-WASM matrix forced the **execution provider** to WASM while the page still bootstrapped the WebGPU/JSEP-capable ORT distribution.

Therefore diag9's all-WASM result did **not** rule out a JSEP-build-specific Safari/WebKit problem. That distinction directly motivated the diag12 standard-WASM architecture change described below.

## Upstream reports with similar symptoms

These reports are evidence of related failure classes, not proof that this repository has the same root cause.

### 1. Transformers.js: increasing memory followed by iOS crashes

Transformers.js issue #1242 reports v3.2.2 crashing on iOS 18.3.2 in both Safari and Chrome while macOS memory grows above 10 GB in the same examples.

https://github.com/huggingface/transformers.js/issues/1242

Relevance: high symptom similarity, different Transformers.js version and models.

### 2. Transformers.js: Safari page reload loop with WASM

Issue #1241 reports an iPad on iOS 18.3.2 repeatedly reloading the page while loading/running `onnx-community/whisper-base`, including WASM configurations.

https://github.com/huggingface/transformers.js/issues/1241

Relevance: high reload-pattern similarity, different model/workload.

### 3. Transformers.js: mobile page restart after model load

Issue #973 describes Transformers.js on iPhone restarting the page after model loading with no usable page-level logs.

https://github.com/huggingface/transformers.js/issues/973

Relevance: similar silent restart behavior, older stack.

### 4. ONNX Runtime: Safari/WebKit 26 JSEP memory growth and iOS process crashes

ORT issue #26827 reports Safari/WebKit CPU and memory remaining elevated after inference, growing from 1 GB upward and eventually ending in iOS WebProcess termination. The report says the behavior persisted even when `session.release()` was called.

The report also says its standard non-JSEP WASM configuration was stable, while JSEP configurations including WASM-only execution reproduced the problem.

https://github.com/microsoft/onnxruntime/issues/26827

Relevance: very high to the current ORT/JSEP hypothesis. It is still a different model and test harness.

### 5. ONNX Runtime: release does not guarantee leak-free reclamation

ORT issue #21673 reports retained memory after `InferenceSession.release()` in the web runtime.

https://github.com/microsoft/onnxruntime/issues/21673

Relevance: supports the distinction between a release call returning and all underlying memory becoming reclaimable. It does not establish the specific iOS failure.

### 6. WebKit memory-pressure machinery explicitly has kill paths

Current WebKit source contains memory-pressure policies, footprint measurements, memory-release attempts, and process-limit callbacks such as `didExceedActiveMemoryLimit`.

References:
- https://github.com/WebKit/WebKit/blob/main/Source/WTF/wtf/MemoryPressureHandler.cpp
- https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/WebProcessProxy.h
- https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/MemoryRelease.cpp

WebKit source also notes that on iOS heap growth is controlled using process memory footprint:

https://github.com/WebKit/WebKit/blob/main/Source/JavaScriptCore/runtime/Options.cpp

Do **not** convert generic WebKit source thresholds into a claimed iPhone hard memory limit. iOS can impose process/resource limits that are device-, OS-, state-, and host-dependent, and the web page does not observe the native footprint directly.

### 7. Emscripten: Safari/WASM allocation and reclaim edge cases

Emscripten issue #19374 describes Safari/iOS/macOS out-of-memory behavior after repeated reloads with shared WASM memory. It is not a direct match because this project's current non-isolated path uses one WASM thread, but it demonstrates that large WASM memory lifecycles can exhibit Safari-specific reclaim behavior.

https://github.com/emscripten-core/emscripten/issues/19374

Emscripten's deployment guide also warns that WebAssembly needs large contiguous linear memory and that address-space fragmentation can make allocations fail even when aggregate free memory appears sufficient:

https://github.com/emscripten-core/emscripten/blob/main/site/source/docs/compiling/Deploying-Pages.rst

Relevance: useful mechanism-level context, not root-cause evidence.

## Brave on iOS

Do not infer Blink merely from the Brave brand.

Apple's current App Review rule says web-browsing apps use WebKit unless they receive an alternative-engine entitlement. Apple documents alternative-engine entitlements for specific regions.

https://developer.apple.com/app-store/review/guidelines/
https://developer.apple.com/support/alternative-browser-engines/

Brave's own iOS material historically documents WKWebView constraints, and current source still contains WKWebView-specific paths. Brave's "Chromium Web Views on iOS" parent issue describes that architecture as a path toward Blink in eligible regions rather than proof that every Brave iOS page is Blink.

References:
- https://github.com/brave/brave-browser/wiki/Blocking-goals-and-policy
- https://github.com/brave/brave-browser/issues/42837
- https://github.com/brave/brave-core/blob/master/ios/brave-ios/Sources/UserAgent/UserAgentBuilder.swift

For this project, the runtime UI should continue separating browser brand from engine evidence and should not label an iOS Brave session as Blink without direct evidence.

## Applied architecture mitigation in diag12

The upstream evidence changed the default runtime policy rather than adding another broad matrix.

On iOS/iPadOS:

- direct ORT entrypoint: `ort.wasm.min.js`
- expected ORT WASM artifact family: standard `ort-wasm-simd-threaded.wasm`
- Tiny YOLOv2: WASM
- SSD-MobileNetV1 INT8: WASM
- YOLOX-Nano: WASM
- RT-DETR R18: unchanged independent Transformers.js runtime, normally WebGPU fp16 with WASM q8 fallback
- RT-DETRv2 R18: independent Transformers.js runtime, normally WebGPU fp16 with WASM q8 fallback

On non-iOS platforms, direct ORT keeps `ort.webgpu.min.js` (native WebGPU / Asyncify in 1.30.0) so YOLOX retains WebGPU-first behavior.

For controlled comparison, `?ort=jsep` and `?ort=wasm` override the bundle selection for the entire page. Do not load both bundles into the same page.

The retired reclamation-matrix state is no longer read by the shipped runtime; the historical R1–R4 results remain in this document.

This is a production-path mitigation plus a focused A/B mechanism, not a claim that WebKit process memory reclamation is solved.

## Regression policy

The standard-WASM iOS mitigation passed the current acceptance test: five consecutive full four-model Benchmark ×20 runs completed without an abrupt reload on the user's physical iPhone/Brave session.

No further reclamation matrix or broad isolation matrix is required while the normal path remains stable.

If the reload recurs:

1. reproduce once on the normal URL,
2. retry once with `?diag=3` and export the full diagnostic JSON,
3. record the last durable stage and selected direct ORT bundle,
4. only then use `?ort=webgpu` or `?ort=wasm` for a controlled A/B if the evidence still points to the direct ORT runtime.

Do not treat the 5/5 result as proof of a universal iOS memory limit or as proof that JSEP was the sole historical cause. It is device-level evidence that the architecture mitigation is effective on the tested path.

## Diagnostic limits

Page JavaScript cannot reliably observe:

- WebContent process RSS
- native allocator fragmentation
- iOS jetsam/resource-limit reason
- WKNavigationDelegate's native termination callback
- exact native/GPU reclamation timing after `release()`
- library-owned WebGPU `GPUDevice.lost` unless the library exposes its device
- HTTP-cache hit/miss in a portable, authoritative way

Those values must remain unavailable rather than being synthesized.

## Privacy

Diagnostic storage and export must remain bounded and must not include:

- user image pixels
- local file paths
- access tokens
- cookies
- sensitive URLs

Public dependency/model identifiers and version strings are acceptable when needed to reproduce the runtime configuration.
