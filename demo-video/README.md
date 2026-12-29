# Demo video

Outputs are in `out/`. Timings, crossfade, zoom, typing speed and the problem-slide numbers are in `config/scenes.json`.

    bash demo-video/scripts/servers.sh          # private app copy: own ports, throwaway database, real Groq + Sarvam (MOCK=1 for mock)
    node demo-video/scripts/record.mjs 07-schemes   # re-record one scene (no id = all)
    node demo-video/scripts/build.mjs           # rebuild clips, final video and timings.md

`.work/` holds raw frames and lossless masters (gitignored, safe to delete once you are happy with the video).
