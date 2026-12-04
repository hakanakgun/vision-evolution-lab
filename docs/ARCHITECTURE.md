# Architecture

## Scope

Vision Evolution Lab is a static, browser-native computer-vision application deployed on GitHub Pages. There is no application backend, account system, database, or analytics service.

The current runtime is intentionally client-side so users can compare computer-vision generations without uploading their image pixels to an application server.

## Main modules

- `index.html` — page structure, release freshness guard, diagnostic controls, and runtime script entrypoints. Within Time Machine, the always-visible timeline section precedes the image/result workspace; preserve this DOM order so experiment choice stays at the top of the activity.
- `src/models/models.js` — five general-object Model Race models, eight additional Time Machine runtimes, and separate task-specific history-experiment metadata, provenance, preprocessing contracts, pinned revisions, and labels.
- `src/core/model-runtime.js` — runtime adapter registry and contract validation shared by Time Machine, Live Camera, and Model Race.
- `src/core/model-loader.js` — raw ONNX asset loading, Cache API persistence, streamed progress, retry/fallback, cancellable transfers, and memory-bounded preallocated streaming when the expected byte size is known.
- `src/core/external-data-store.js` — large-model OPFS staging for YOLOv1: verifies one existing Pages chunk at a time, writes the canonical byte stream to Origin Private File System, validates the generated small graph, and returns an OPFS `File` for Blob-backed ONNX external data.
- `src/app.js` — Time Machine state, SSD-MobileNet runtime adapter, capability-driven Live Camera orchestration, Inside the Model rendering, and shared browser diagnostics.
- `src/models/historical-detectors.js` — adapters for YOLOv1, Faster R-CNN 2015, SSD 2016, DETR 2020, YOLOS-tiny, LW-DETR-tiny, and D-FINE-N, including model loading, preprocessing/postprocessing, Live Camera eligibility where declared, and release paths.
- `src/models/race.js` — Tiny YOLOv2, YOLOX-Nano, RT-DETR R18, and RT-DETRv2 R18 runtime adapters, Model Race benchmarking, overlap comparison, measured benchmark snapshot export, and iOS regression diagnostics.
- `src/efficiency.js` — read-only Efficiency Lab projection over model metadata plus the latest normal Model Race ×20 measurements; it does not own inference or create a composite score.
- `src/resolution-microscope.js` — source-detail stress-test surface that reuses the active Time Machine detector at original/640/320/160 px source detail while preserving the model's normal preprocessing contract.
- `src/architecture-explorer.js` — read-only cross-generation comparison built from the same Time Machine inspection contracts, runtime capabilities, and architecture-family metadata already used elsewhere in the app.
- `src/history/history-experiments.js` — Time Machine historical experiment runners for a pattern-response preview, MNIST digit crops, frontal-face cascade, HOG pedestrian detection, and AlexNet ImageNet classification.
- `src/history/classical-cv-worker.js` — lazy OpenCV.js WASM runtime, frontal-face cascade, HOG pedestrian detection, and explicit OpenCV object cleanup.
- `scripts/validate.mjs` — dependency-free repository contract checks used locally and by pull-request CI.

## Model capability and runtime adapter contract

Runnable model metadata lives in `src/models/models.js`. Each runnable model declares capabilities independently from its runtime implementation:

- `timeMachine` — boolean opt-in for Time Machine;
- `benchmark` — boolean opt-in for the warm benchmark contract;
- `live` — `false` or ordered live-camera metadata; seven detectors are currently live-capable;
- `inspection` — a truthful inspection descriptor, or `false` when no inspection surface is exposed;
- `race` — comparison group, deterministic order, UI prefix/work-canvas ownership, and timing boundary.

Runtime behavior is registered through `src/core/model-runtime.js`. Every runnable adapter exposes the same minimum lifecycle:

- `run(source, canvas, options)`
- `release()`
- `backend()`
- optional `prepare()` for pre-run initialization
- optional `runtimeInfo()`, inspection data, and diagnostic backend choices

SSD registers its adapter in `src/app.js`; Tiny YOLOv2, YOLOX-Nano, RT-DETR R18, and RT-DETRv2 R18 register in `src/models/race.js`; YOLOv1, Faster R-CNN 2015, SSD 2016, DETR 2020, YOLOS-tiny, LW-DETR-tiny, and D-FINE-N register in `src/models/historical-detectors.js`. Time Machine and Model Race resolve runtimes through this registry instead of selecting implementations with model-name branches.

Model Race presentation is also capability-driven. Each `race` capability declares deterministic order, DOM prefix, work-canvas ownership, timing boundary, card/metric presentation, and architecture summary. `src/models/race.js` generates result cards, benchmark rows, pairwise-overlap cells, unmatched counters, architecture cards, and hidden work canvases from that metadata. Adding another model to the `general-object` comparison group no longer requires adding another static result card or pairwise overlap cell to `index.html`.

Efficiency Lab is deliberately downstream of Model Race. A normal ×20 benchmark records only its measured backend plus p50/p90/p50-end-to-end/CV values in page-session memory and emits `vision:racebenchmark`. `src/efficiency.js` combines that snapshot with the same model registry to render footprint and latency as separate normalized bars. Diagnostic benchmarks are excluded from the snapshot, no inference is started from Efficiency Lab, and no energy, accuracy, composite-efficiency, or winner metric is inferred.

Resolution Microscope is downstream of the Time Machine selection but owns its own sequential run. It reads the selected runnable detector, source image and current Time Machine confidence through the public `VisionLab` bridge, creates aspect-preserved source-detail canvases at original/640/320/160 px, and passes each source to the registered adapter without changing the model's native tensor/preprocessing contract. It compares each degraded-source result with the original-source detections by same canonical class and IoU ≥ 0.50. Historical task experiments are excluded. Models with a large-download policy must already be cached, so the microscope cannot bypass Time Machine's explicit consent/cancel flow.

## Architecture Explorer

Architecture Explorer does not own a model runtime and does not perform inference. It enumerates runnable Time Machine models that expose an `inspection` contract and renders two selected models side by side.

Each profile is assembled from existing declared evidence:

- timeline date and model title;
- model family or the Model Race architecture summary when available;
- the Inside the Model input, resize/tensor preparation, detector-path, and observable-output descriptions;
- the declared intermediate-evidence status and note;
- execution-provider/runtime metadata;
- capability membership such as Time Machine, ×20 benchmark, Model Race, and Live Camera.

The explorer initializes its native model selectors once and preserves both selections when returning to the tab in the current page session. Its comparison status names the selected pair. Each profile reuses the model registry's existing paper, pinned checkpoint, implementation, and provenance links; it does not fetch or maintain a second research catalog.

The explorer intentionally does not infer unexported backbones/layers, reconstruct hidden tensors, or synthesize feature maps. Its “Select in Time Machine” action delegates back to the normal Time Machine selector so runtime ownership remains unchanged.

Live Camera keeps independent model selection and confidence state backed by the same runtime registry. The `live` capability marks eligible detectors and orders the native model picker. Camera start calls the selected adapter's optional `prepare()` hook before requesting camera access, and each frame goes through `adapter.run(...)` with generic live runtime options that include the Live confidence value plus any capability-declared backend constraint. The Time Machine slider is not read by Live Camera. The loop processes one frame at a time without queuing. When the user changes models while the camera is running, the frame loop is paused, the in-flight inference is allowed to settle, the previous runtime is released, and the new runtime is prepared while the existing `MediaStream` stays open. If preparation fails, the previous runtime is prepared again and resumed when possible; if rollback also fails, the camera is stopped. Front/rear camera switching uses the same transition lock but intentionally stops the active video track before requesting the opposite `facingMode`; the selected model runtime remains loaded, and failure attempts to reacquire the previous facing mode before stopping Live Camera. After camera acquisition, the app reads the active track's settings and capabilities. Rear-camera zoom UI is exposed only when `getCapabilities().zoom` supplies a finite range. The `−/+` controls derive clean levels from that capability range (0.5× when available, then whole-number zoom levels) rather than dividing the range into arbitrary fractions. Changes are applied to that same track through `applyConstraints()`; the displayed value is refreshed from `getSettings().zoom` when available and rounded to one decimal for presentation. No physical lens names or lens-switch thresholds are inferred. Time Machine selection is independent and does not silently change the Live Camera model. Tiny YOLOv2, SSD-MobileNetV1 INT8, YOLOX-Nano, RT-DETR R18, RT-DETRv2 R18, D-FINE-N, and LW-DETR-tiny are enabled. D-FINE-N and LW-DETR-tiny reuse their existing historical-detector adapters; the selected one is retained while the Live Camera panel is active and the other historical runtimes are released. Sustained physical-iOS camera testing remains pending.

## Historical experiments in Time Machine

Historical experiments consume the current Time Machine source image and render their task-specific output onto the same image canvas. Selecting one does not replace the active general-object model, so Inside the Model continues to follow the selected runnable AI model.

Selecting a historical milestone runs its task automatically when a source image is available; otherwise the interface prompts for an image and leaves the explicit “Run selected experiment” control disabled until one is chosen. The experiment keeps its own output type and is never presented as a detector or accuracy result. The timeline's research-only milestones are reference cards with no execution handler.

These experiments are registered under `models.js:historyExperiments`, outside `VisionRuntimeRegistry`. Each history experiment declares an image input, its task, and an output type such as a response map or labeled boxes. A future image-and-prompt VLM can add a text or grounded-text output adapter without changing the general-object race contract; no VLM runtime is loaded now.

Before a history experiment runs, the registered AI adapters are released. The 2001 face cascade, 2005 HOG detector, and 1998 digit-region proposal stage use a dedicated worker that lazily imports pinned OpenCV.js. The worker receives an aspect-preserving image capped at 640 px on its longest side and returns only region boxes and timings. It deletes OpenCV objects within each run.

For the digit experiment, the OpenCV worker is terminated after candidate extraction and before the pinned MNIST-12 ONNX opset-12 session is initialized. The model is SHA-256 checked and uses ONNX Runtime Web's WASM provider. This avoids intentionally keeping OpenCV WASM and the digit-model runtime resident together.

Leaving Time Machine, pressing **Release historical runtime**, or navigating away terminates the OpenCV worker and releases the digit ONNX session. Worker termination defines the JavaScript ownership boundary; it does not prove the browser has already returned native/WASM pages to the operating system.

The 1980 feature response is an educational approximation using fixed orientation filters and local max pooling. It is not a trained Neocognitron checkpoint. The 1998 checkpoint illustrates the handwritten-digit task from the LeNet era; it is not original 1998 LeNet-5 weights. The 2012 checkpoint illustrates ImageNet classification through a BVLC AlexNet-family export, not the exact original paper weights. It returns class labels and scores, never object boxes. Face and pedestrian outputs retain their own tasks and are not compared to each other as accuracy evidence.

See [CLASSICAL_CV.md](CLASSICAL_CV.md) for method details and provenance.

## Runtime entrypoints

### ONNX Runtime Web

Direct ORT models no longer use one bundle on every platform.

`src/core/runtime-bootstrap.js` selects exactly one ONNX Runtime Web 1.30.0 classic bundle before `src/models/models.js`, `src/app.js`, and `src/models/race.js` execute:

- iOS / iPadOS default: `ort.wasm.min.js` — standard non-JSEP WASM distribution.
- Other platforms default: `ort.webgpu.min.js` — native WebGPU / Asyncify distribution so YOLOX can retain its WebGPU-first path.
- Diagnostic override: `?ort=wasm` forces the standard WASM bundle.
- Diagnostic override: `?ort=webgpu` forces the WebGPU / Asyncify bundle. The old `?ort=jsep` URL is a compatibility alias for the same bundle, not a true JSEP baseline.

The bootstrap uses a parser-ordered script insertion. It intentionally avoids loading both ORT distributions into one page/process because that would add another WASM/native runtime and contaminate the memory question.

Tiny YOLOv2, YOLOv1, SSD-MobileNetV1 INT8, Faster R-CNN 2015, SSD 2016, and LW-DETR-tiny request WASM for their direct-ORT paths. Faster R-CNN uses WASM deliberately for operator coverage and follows the upstream 800/1333 resize plus 32-pixel padding contract; it remains Time Machine-only because the upstream export has a documented dynamic-shape portability issue. YOLOX requests WebGPU first only when the selected direct-ORT bundle supports WebGPU; under the standard WASM bundle its provider list is WASM-only.

The application pins `ort.env.wasm.wasmPaths` to the matching 1.30.0 distribution directory. When the page is not cross-origin isolated, `ort.env.wasm.numThreads` is forced to 1. With cross-origin isolation, the app may use up to four threads based on `navigator.hardwareConcurrency`.

This policy is an iOS memory-safety mitigation based on upstream ONNX Runtime evidence that Safari/WebKit can exhibit persistent CPU/memory growth in JSEP mode even when the requested execution provider is WASM. It is not evidence that the reload bug is fixed.

#### YOLOv1 JSPI external-data path

YOLOv1 is the exception to the classic direct-ORT startup path. When the browser exposes WebAssembly JSPI, OPFS, and Web Crypto, the adapter dynamically imports the pinned ONNX Runtime Web 1.30.0 `ort.jspi.min.mjs` entrypoint only for YOLOv1. The rest of the page keeps the normal platform-selected ORT bundle.

The canonical 541,358,513-byte INT8 model remains the same checksum-pinned artifact and the six existing Pages chunks remain its delivery source. The browser verifies one chunk at a time and writes it into one OPFS file; it does not reconstruct the entire model as one JavaScript `Uint8Array`. CI generates a small ONNX protobuf whose large initializer entries use external-data offsets into those canonical bytes. The JSPI session receives that small graph plus the OPFS `File` as Blob-backed `externalData`, with one WASM thread and the existing low-memory session options.

This changes peak JavaScript-memory behavior, not model semantics. CI must verify the canonical full-file SHA-256, generated graph SHA-256/size, externalized coverage, CPU-ORT output equality, and an ONNX Runtime Web external-data smoke before the graph/manifest are committed. On iOS, if JSPI or OPFS is unavailable, the known-crashing 516 MiB full-buffer fallback is intentionally rejected rather than retried. On 2026-09-27, this JSPI + OPFS path passed the physical-device acceptance test on the tested iPhone / Brave-WebKit / iOS 18.7 environment: inference and Benchmark ×20 completed without a page recreation, and a page refresh reused the persistent OPFS external-data cache without another model transfer. Broader Safari/iPhone/iOS coverage remains unverified.


### Transformers.js

YOLOS-tiny is loaded through pinned Transformers.js 4.3.0 from a pinned `Xenova/yolos-tiny` q4 conversion and runs on WASM only. It is staged at up to 640 px before the YOLOS processor applies its own 512/1333 resize and ImageNet normalization contract. It remains Time Machine-only pending broader browser and physical-device validation.

RT-DETR R18 is loaded through pinned Transformers.js 4.3.0 using the pinned `onnx-community/rtdetr_r18vd` revision declared in `src/models/models.js`.

RT-DETRv2 R18 uses the same pipeline contract with its separate pinned ONNX Community revision. On 2026-09-23, a user-reported iOS 18.7 / Brave-WebKit run completed WebGPU fp16 inference and a 20-run warm benchmark. It remains a research preview while multi-image and broader-device validation are pending.

RT-DETR R18 and RT-DETRv2 R18 prefer WebGPU fp16 with WASM q8 fallback. Diagnostic runs can explicitly lock the requested device.

Both RT-DETR variants have a broader timing boundary than the direct ORT models: the measured pipeline call includes Transformers.js processor/model/postprocessor work. The 2026-09-23 user-reported RT-DETRv2 iOS 18.7 / Brave-WebKit ×20 run measured p50 178 ms, p90 183 ms, p50 end-to-end 178.5 ms, and CV 3.2% on WebGPU fp16.

## Runtime ownership

Normal Model Race and the benchmark both use sequential runtime ownership. Before a race starts, registered race runtimes are released. Each normal race adapter is released after its result has been retained for drawing/comparison; benchmark runs likewise release between models. The shared `src/core/model-runtime.js` registry owns group release semantics. This prevents model count from turning into resident-runtime count.

1. initialize one model runtime,
2. execute one unmeasured warm-up,
3. execute 20 measured warm runs,
4. render/store benchmark results,
5. release that runtime before moving to the next model.

Raw ONNX `ArrayBuffer` references are dropped after ORT session construction and the model loader's in-memory entry is evicted. This reduces retained JavaScript references but is not evidence that browser-native, WASM, GPU, or allocator memory has already been reclaimed.

Both RT-DETR variants use an aspect-preserving staging canvas capped at 640 px on the longest side so the race does not retain a second full-resolution source image.

## Model selection and UI state

Live Camera startup is owned by an attempt token. Leaving its panel, changing the selected live model during startup, Stop, or `pagehide` invalidates that attempt. A late permission, playback, or device-metadata result can close only its own stream and cannot clear the busy state or detach the stream of a newer attempt. The camera tests exercise these async boundaries with controlled media promises; physical-device behavior still requires separate validation.

Time Machine owns the active runnable model. Selecting a generation does not navigate to Model Race. If a source image is already selected, choosing any runnable generation clears the stale overlay, waits for the prior runtime-release transition, and automatically runs the same image through the newly active adapter. The explicit Run button remains a rerun control rather than a required second step.

The timeline itself is registry-driven and remains expanded during model loading, inference, benchmarking, and historical experiments. `src/models/models.js` owns chronological entries, their short `evolution` explanations, the default Time Machine AI model, and a separate `historyExperiments` table. Time Machine opens with YOLOX-Nano as a lightweight fast-inference starting point. Live Camera also defaults to YOLOX-Nano but keeps an independent selection state. General-object model entries reference runtime model keys; earlier task-specific experiments reference their own runner metadata. Selecting an experiment does not change the active AI model or collapse the timeline. “Change experiment” scrolls to and focuses the timeline's horizontal region. `src/app.js` renders the timeline and derives selection eligibility from the `timeMachine` capability instead of a model-name allow-list.

Inside the Model follows the same active model through the `inspection` capability contract. The contract declares the native input/preprocessing presentation, tensor shape/layout, pipeline explanation, comparison-table values, preview strategy, intermediate-data policy, and result note. `src/app.js` renders these fields generically.

- YOLOv1 declares its fixed 448×448 stretch preprocessing and real decoded `[1,24,98]` export contract; internal grid/backbone activations are not fabricated.
- Tiny YOLOv2 declares preprocessing plus its final-grid contract, but no simulated backbone activations.
- SSD declares native preprocessing and no deeper exported activations.
- Faster R-CNN declares the verified 800/1333 resize + ×32 padding path and the two-stage RPN → RoI-head architecture. The pinned graph exports final boxes/labels/scores but not RPN proposal coordinates, so proposals are described but never synthesized.
- YOLOS-tiny declares its processor, patch/detection-token transformer sequence and final detection pipeline. Patch-token, detection-token and attention tensors are not exposed by the production Transformers.js pipeline.
- YOLOX declares real adapter-supplied pre-NMS detection-head objectness maps at strides 8/16/32; these are not backbone feature maps.
- DETR, RT-DETR and RT-DETRv2 expose their verified processor and query-based set-prediction contracts while explicitly stating that per-query logits/boxes, decoder states and attention tensors are not exposed by the active production pipelines.
- LW-DETR documents the real ONNX `logits` / `pred_boxes` query-output contract; the current adapter consumes those tensors without retaining copies for visualization.
- D-FINE documents its verified processor and end-to-end query/regression pipeline without fabricating internal query or regression tensors.

A model may set `inspection:false`; the inspector then reports that no inspection surface is registered rather than inventing one. Adapter-backed intermediate data requires an explicit `inspectionData()` runtime hook. The native-preprocessing comparison table is generated from the same inspection metadata, so adding another Time Machine model does not require another static HTML column.

## Benchmark contract

Model Race locks the source image, model order, and confidence for the duration of a benchmark.

Each model performs one unmeasured warm-up and 20 measured warm runs. Initialization is outside the measured warm-run timing. YOLOX feature-map rendering is excluded from benchmark timing.

The Time Machine UI confidence threshold filters retained outputs for Time Machine and normal Model Race presentation. Live Camera passes its own independent confidence threshold into the same adapters. Runtime retention must not regress to using either display threshold as the model's retention floor.

The optional accuracy sanity suite is separate from latency benchmarking. It runs the five `race`-capable general-object detectors sequentially over four fixed COCO 2017 validation images at confidence 0.40 and same-class IoU ≥ 0.50, releases each model before the next one, aggregates TP/FP/FN, and derives precision/recall/F1. It reports no timing metric and is explicitly not COCO AP or a model ranking.

Pairwise overlap uses same-class IoU >= 0.35. It is a disagreement/overlap diagnostic, not an accuracy metric.

See [BENCHMARK_METHODOLOGY.md](BENCHMARK_METHODOLOGY.md) for the stable benchmark contract.

## Model assets, cache, and provenance

Most model binaries are fetched at runtime. LW-DETR-tiny is the deliberate same-origin exception: a verified derived ONNX export is committed as `assets/models/lw-detr-tiny.onnx`. YOLOv1 is another derived export. Its canonical 516.3 MiB dynamic-INT8 artifact stays checksum-pinned in a GitHub Release, while six sub-100-MB byte chunks are committed under `assets/models/yolov1/` only for same-origin Pages delivery because browser fetches of GitHub Release assets fail CORS.

`src/core/model-loader.js` distinguishes:

- in-memory reuse,
- application Cache API hit/miss,
- network fetch,
- retry,
- streamed transfer progress,
- `AbortSignal` cancellation without falling through to retry/fallback,
- fixed-buffer streaming for known-size large assets to avoid a second full merged-buffer allocation.

The browser's HTTP-cache hit/miss is not inferred when the Fetch API does not expose it. Models that declare a large-download policy are checked against the application cache before transfer; uncached runs require explicit user consent. Connection-type messaging uses the Network Information API only when the browser exposes it. Lack of that API, including on current iOS/Safari paths, is treated as unknown rather than guessed. During the network transfer the same `AbortSignal` is passed to the model loader so **Cancel download** terminates the fetch.

Model implementation license, checkpoint terms, dataset terms, runtime license, pinned revision, provenance, redistribution status, and attribution are documented separately in [MODEL_SOURCES.md](MODEL_SOURCES.md) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Privacy boundaries

User image pixels are processed in the browser and are not intentionally persisted to diagnostic storage.

Temporary diagnostics may persist bounded runtime metadata such as timestamps, stage names, dimensions, backend labels, estimated allocation sizes, and lifecycle state. They must not persist image pixels, local file paths, tokens, or sensitive asset URLs.

## Release freshness

GitHub Pages does not provide repository-level control over response headers such as `Cache-Control`. The application therefore uses a small client-side freshness guard:

1. each published release updates `version.json`,
2. on `pageshow` and when the tab becomes visible, the page requests `version.json` with `cache: "no-store"` and a unique freshness query,
3. if the manifest build differs from the build embedded in loaded HTML, the page replaces the current URL with a unique build/freshness URL,
4. CSS and JavaScript files use release-version query strings.

This cannot make a release visible before GitHub Pages finishes deploying it. It only reduces the risk of an already-open mobile tab remaining indefinitely stale after the new deployment exists.

A service worker is intentionally not used solely for cache invalidation because a misconfigured service worker would add another persistent cache layer.

## Temporary diagnostics

Only `?diag=3` activates bounded deep, crash-safe telemetry. The earlier `diag=1`, `diag=2`, and R1–R4 reclamation matrix were retired in `24a6e47`; their historical evidence remains in the diagnostics document. The independent `?ort=wasm` and `?ort=webgpu` bundle controls remain supported, with `?ort=jsep` retained as a legacy alias. Diagnostics must not change the normal benchmark contract.

See [IOS_WEBKIT_DIAGNOSTICS.md](IOS_WEBKIT_DIAGNOSTICS.md).

## Repository validation

Run `node scripts/validate.mjs` before opening a pull request. The same command runs in the `validate` GitHub Actions workflow.

The validation currently checks JavaScript syntax, inline scripts, static and generated DOM IDs, version/build/cache references, script order, timeline/default-model integrity, per-generation evolution copy, independent Live Camera confidence, runnable model capability/presentation contracts, truthful inspection preview/pipeline/comparison contracts, adapter-backed inspection hooks, fixed sanity-suite assets/metadata, unique race order/prefixes, adapter registration and group-release ownership, dynamic Time Machine/Inside the Model/Model Race/Efficiency Lab/Resolution Microscope/Architecture Explorer scaffolding, measured-race snapshot isolation, source-detail sweep and large-download guardrails, architecture-evidence reuse, diagnostic isolation, iOS/desktop ORT bootstrap policy, 20-run benchmark invariants, confidence-retention guardrails, and local Markdown links.

## Model Storage

The Model Storage tab uses `src/core/model-storage.js` and `src/model-cache.js`. Inventory checks persistent files independently of the loader's in-memory status. Direct ONNX sources reuse the existing loader and abort/progress behavior; external-data models use the existing verified OPFS preparation when supported; large-model pre-download requires OPFS and never uses a full-buffer fallback. Transformers.js plans use pinned repository revisions, config/preprocessor files and each declared WASM/WebGPU dtype, stored at canonical Hugging Face resolve URLs in `transformers-cache`. No inference session is initialized by pre-download.

Downloads are sequential and explicitly user initiated. Large transfers ask for confirmation; cancellation preserves completed files while incomplete streamed writes are removed. Per-model deletion removes only registered model URLs / the pinned Transformers.js repository revision / declared OPFS data and marker. It does not clear whole shared caches, delete user images, release active sessions, or claim native memory reclamation. Runtime adapter runs reject while a storage operation is active; storage actions require idle Time Machine and camera.

The inventory covers the 13 AI models, not historical experiment assets. It refreshes on the shared tab-activation event, including keyboard and activity-group navigation. Direct ONNX downloads enforce their declared exact byte size and configured SHA-256 before accepting network/cache/memory data; malformed cached files are evicted so retries can recover. YOLOv1 retains per-part verification without an additional full-model digest. Invalid cached external-data chunks are replaced from the network and verified before OPFS writes. Cancellation is checked after asynchronous verification, persistence and inventory work, so a late cancellation still rejects the operation; fully saved files can remain reusable.

Transformers.js model sizes are estimates, not exact config/weight validation contracts. StorageManager estimates cover the whole origin. Cache access or writes can fail due to policy or quota. A saved-files status is not an inference-success or offline-ready status: CDN runtime scripts, WASM, OPFS manifests and other application assets may still need the network. Browser eviction remains possible.
