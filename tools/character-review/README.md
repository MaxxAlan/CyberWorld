# Local character review

This tool is not part of the public Pages deploy. It does not upload or fetch model files.
Put the same offline Three.js vendor tree used by the CyberWorld preview next to this page:
`vendor/three/build/{three.module.js,three.core.js}`,
`vendor/three/examples/jsm/loaders/GLTFLoader.js`,
`vendor/three/examples/jsm/utils/BufferGeometryUtils.js`, and `vendor/three/LICENSE`.
Use the copies from a CyberWorld preview archive; no CDN is required.

The import map resolves the example loader’s bare `three` import locally.

Run `python -m http.server 8767 --bind 127.0.0.1` in this directory and open
`http://127.0.0.1:8767/` in Chrome or Edge. Pick up to two self-contained GLBs
(64 MiB each), select embedded clips if present, then record and save WebM.
Without clips, this records geometry in its bind pose, not character animation.
The camera fit is normalized per candidate; use separately calibrated scale tests
for actual height and foot contact. For an MP4 deliverable:
`ffmpeg -i CyberWorld-GLB-review.webm -c:v libx264 -pix_fmt yuv420p -movflags +faststart review.mp4`.
