# Third-party acknowledgements

This project is an independent implementation. No upstream source files are copied verbatim in the initial 0.1.0 release. The following MIT/Apache-2.0 projects were inspected for design patterns, API field mapping, and interoperability considerations:

- `Liber1917/bilibili-watch-mcp` (MIT): subtitle acquisition workflow using yt-dlp, timestamp-preserving transcript handling, and video-learning-oriented tool design. https://github.com/Liber1917/bilibili-watch-mcp
- `Iseenope/bilibili-mcp-server` (MIT): Bilibili API endpoint mapping and the public DanmakuElem Protobuf field schema used to independently implement the Python parser in this project. https://github.com/Iseenope/bilibili-mcp-server
- `lesir831/bilibili-video-info-mcp` (MIT): initial subtitle/player API workflow and minimal Bilibili metadata extraction patterns. https://github.com/lesir831/bilibili-video-info-mcp
- `risingjerry/social-media-toolkit` (Apache-2.0): normalized content/transcript data-model ideas for future multi-platform adapters. https://github.com/risingjerry/social-media-toolkit

All upstream projects retain their own ownership and licenses. This project is not affiliated with or endorsed by Bilibili or the upstream authors. If future releases copy or adapt upstream source files, the corresponding license text and per-file attribution will be added before distribution.

This Sites edition adapts the supplied bilibili-learning-mcp 0.1.0 reference, Copyright (c) 2026 07xh, under the MIT License. See LICENSE.

The account QR page uses `qrcode-generator`, Copyright (c) 2009 Kazuhiko Arase, under the MIT terms reproduced in LICENSE.
