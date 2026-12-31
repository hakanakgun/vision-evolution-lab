# MicroVision

Open [the demo](index.html) over HTTPS or localhost. The Turkish interface supports still photos, video files, and live camera input. From the repository root run `python3 -m http.server 8000` and visit `http://localhost:8000/microvision/`. No runtime download, analytics, cloud inference or storage of user media. The first image is the existing [Kitchen sample](../docs/BENCHMARK_SAMPLES.md). This page is independent of the model registry and benchmarks.

## Detector and limits

The multi-scale JavaScript implementation uses 64 × 128 windows, 8-pixel cells, overlapping 16 × 16 blocks, 9 unsigned orientations, L2-Hys normalization and IoU suppression. It approximates the OpenCV descriptor. From [OpenCV 4.10.0](https://github.com/opencv/opencv/blob/4.10.0/modules/objdetect/src/hog.cpp), take the first 3,780 values of getDefaultPeopleDetector, multiply by 294 and round to the nearest integer. The final bias is stored separately. See [notices](NOTICE.txt). The 3,780 bytes refer only to the signed coefficient array in memory. The decimal JS, bias, detector, settings and UI are additional. No model training on user inputs.

The threshold is an SVM margin, not a probability. Frames are downscaled and sampled sequentially. Temporary IDs use greedy overlap matching between adjacent analyzed frames. A missed frame, fast movement, crossings or occlusion can break tracks. The count is per frame, not a count of unique visitors. This is an experimental full-body pedestrian detector. Small, seated and partially visible people are difficult. No accuracy benchmark or safety claims.

## Checks

Run `node microvision/check.cjs` from the repository root for core checks. For browser QA, load the sample, change the threshold, open a photo, drag in a video, pause and resume it, then start and stop camera capture. Confirm capture stops on tab hide and that no user media is sent over the network.
