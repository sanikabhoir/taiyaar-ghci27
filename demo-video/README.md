# Demo video

Recorded from the live site with made-up demo accounts, which are deleted after each scene. Outputs are in `out/` (gitignored). Scene lengths, crossfade, zoom, typing speed and the problem-slide numbers are in `config/scenes.json`; the narration is in `config/voiceover.json`.

    node demo-video/scripts/record.mjs scene-07-schemes   # re-record one scene (no id = all)
    python3 demo-video/scripts/clean.py                   # leave out loading frames
    node demo-video/scripts/build.mjs                     # rebuild clips, final video and timings.md
    node demo-video/scripts/voiceover.mjs                 # rebuild docs/VOICEOVER.md and check that it fits

Record while the computer is otherwise idle: a busy one gives choppy scenes. Set `WEB` and `API` to record another copy of the app; `scripts/servers.sh` starts a private local one.

`.work/` holds raw frames and lossless masters (gitignored, safe to delete once you are happy with the video).
