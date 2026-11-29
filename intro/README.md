# Humbral intro (video asset)

Isometric depth: the arch corridor swings flat into the logo. 4.5 s, lockup complete and still from ~2.9 s.

The animation lives in `web/lib/intro/humbral-intro.js` and is shared:
- the site plays it live on the landing page (`web/components/intro.tsx`, once per session, skippable, off for reduced motion);
- this HyperFrames project seeks the same `render(t)` frame by frame for the video.

Render every deliverable (copies the engine from `web/` first):

    ./render-all.sh              # into ./renders
    ./render-all.sh ../../intro-assets

Outputs: `humbral-intro-1080p60.mp4`, `humbral-intro-4k60.mp4`, `humbral-intro-alpha-1080p60.mov` (ProRes 4444, transparent).
Preview and edit: `npx hyperframes preview`.
