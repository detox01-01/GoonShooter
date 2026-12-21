CUSTOM AUDIO FOLDERS — Skeeter Sniper
======================================

Drop your .mp3, .wav, .ogg, .m4a, or .webm files into these folders:

1. audio/buzz/
   - Mosquito flyby audio clips.
   - `buzz1.mp3` is ALWAYS played first at the start of every game/level
     using its exact current spike sync.
   - Add more files (e.g. buzz2.mp3, buzz3.mp3...) and the game will
     randomly pick from all files in audio/buzz/ on subsequent flybys
     (auto-detecting each clip's spike timing automatically!).

2. audio/hit/
   - Random audio played every time you successfully hit a mosquito.
   - If empty, the built-in cartoon splat + ding sound plays.

3. audio/miss/
   - Different audio played randomly whenever you miss 2 or 3 mosquitoes
     in a row (the threshold randomly switches between 2 and 3 each time).
   - Avoids repeating the same file twice in a row when 2+ files exist.
   - If empty, the built-in subtle miss blip plays.

4. audio/shoot/
   - Random audio played whenever you shoot/fire.
   - If empty, the built-in cartoon pop/pew sound plays.

HOW LOADING WORKS:
- When running on the local Python server (python -m http.server 8765),
  the game AUTOMATICALLY detects every audio file you drop into these
  folders — just refresh your browser!
- If you later deploy to a static host without directory listing
  (e.g. GitHub Pages, Netlify, Vercel), also list your filenames inside
  audio/manifest.json.
