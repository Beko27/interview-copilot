# Interview Copilot

> **Transparency:** this project was vibe coded with [Claude Code](https://claude.com/claude-code), Anthropic's AI coding agent. I described what I wanted and made the product decisions; Claude Code wrote the code, ran the tests and checked the UI. Treat it as a personal tool, not audited software.

A personal, local-only desktop app. It listens to a call, transcribes it on your GPU, detects the interviewer's question and streams a first-person answer into an overlay that screen shares do not capture. Answers are grounded in your resume, the job description and your prep notes.

AI runs through **your Claude Pro plan via the Claude Code CLI** (`claude -p`). No Anthropic API key or Console account is used. Audio and transcripts stay on this machine. The only network traffic is the Claude Code CLI talking to Anthropic, plus a one-time Whisper model download.

Personal use only. Not for distribution.

## How it works

```
system audio (WASAPI loopback) ─┐                     ┌─ Interviewer turns ─┐
                                ├─ AudioWorklet VAD ──┤                     ├─ question detector ─┐
microphone ─────────────────────┘   (16 kHz, cuts     └─ Me turns ──────────┘   (heuristic, 0 ms) │
                                     utterances)                                                   │
        faster-whisper sidecar (CUDA, large-v3-turbo) ◄── PCM utterances                           │
                                                                                                   ▼
overlay (capture-excluded, non-activating) ◄── streamed tokens ◄── warm `claude -p` process (stream-json in/out)
```

- **Desktop framework: Electron.** `BrowserWindow.setContentProtection(true)` calls `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` on Windows and sets `NSWindowSharingNone` on macOS. `focusable: false` gives the overlay `WS_EX_NOACTIVATE`, so clicks never take focus from the call. `setDisplayMediaRequestHandler({ audio: 'loopback' })` gives system-audio loopback with no virtual driver. Tauri would need custom Rust for all three.
- **Speech:** `sidecar/stt_server.py` runs faster-whisper. The renderer's AudioWorklet does energy VAD with an adaptive noise floor, so silence never reaches Whisper; Whisper's Silero `vad_filter` also trims noise. System audio is labelled "Interviewer" and the mic is labelled "Me", so speaker separation needs no diarization model.
- **Question detection:** heuristics in `src/shared/detect.ts` (question marks, interrogative openers such as "tell me about", "walk me through", "how would you") plus a type classifier (behavioral, coding, system design, case, general). No extra model call, no added latency.
- **Claude Code integration** (`src/main/claude.ts`):
  - One `claude -p` process stays warm per session with `--input-format stream-json --output-format stream-json --include-partial-messages`. Each question is one more user message, so the CLI keeps the whole interview as memory and the first token arrives in about **0.8 s** (measured on this machine). A fresh spawn per question took about 4 s.
  - Flags: `--safe-mode` (skips your hooks, plugins, CLAUDE.md and MCP servers), `--tools ""` (no tools), `--no-session-persistence`, `--effort low`, a fixed `--system-prompt`. It runs in an empty working folder.
  - The resume and JD go in as the first message, not on the command line, because of Windows' 32k command-line limit.
  - `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are **removed from the CLI's environment**, so it always uses your Pro OAuth login and never API billing. The app warns if they are set.
  - The CLI is found automatically: `where claude.exe`, the npm global install, then `~/.local/bin`. If it is missing or signed out, the overlay shows a one-line setup message with the setup link.
- **Context:** PDF (unpdf), DOCX (mammoth) and text are parsed locally. The resume and JD go to Claude whole. Prep materials are chunked, and the top 4 chunks per question are picked with BM25 (`src/shared/retrieval.ts`).

## Setup (Windows)

1. **Node.js 20+** and **uv** (`winget install astral-sh.uv`).
2. **NVIDIA driver** recent enough for CUDA 12. Without a GPU the sidecar falls back to CPU `small` on its own.
3. **Claude Code**, signed in with your Pro plan:
   ```powershell
   npm install -g @anthropic-ai/claude-code
   ```
   ```powershell
   claude
   ```
   In the session, run `/login`, choose your Claude account (Pro), then exit. Docs: https://docs.claude.com/en/docs/claude-code/setup
4. Make sure no API key is set, or the CLI would bill the API outside this app:
   ```powershell
   [Environment]::GetEnvironmentVariable('ANTHROPIC_API_KEY', 'User')
   ```
5. Install the app and the speech engine (downloads about 3 GB: CUDA libs and the Whisper model):
   ```powershell
   npm install
   ```
   ```powershell
   npm run setup:stt
   ```
6. Run it:
   ```powershell
   npm start
   ```
   Or make a desktop shortcut that starts the built app with no terminal window (run `npm run build` after any code change):
   ```powershell
   npm run shortcut
   ```

`npm run selftest` checks everything end to end and quits. It checks Claude found, Whisper ready, stealth excluded, a negative control with protection off, loopback and mic capture, a real answer and a coding answer with first-token timings, a live debrief, and a two-question practice with its debrief. It saves screenshots under `%APPDATA%\interview-copilot\` and deletes the sessions it created. It uses about 7 Claude messages from your plan. `npm run selftest:ocr` shows a fake HackerRank page and tests screen solve and region solve (2 messages). `npm run selftest:history` renders a sample session and checks path validation (no Claude calls). `npm run selftest:ui` screenshots every window into the app data folder for a UX review (no Claude, Whisper or data writes; safe while the app is open). `npm run selftest:companion` checks the phone panel's key (403 without it), live updates and a phone-size render (no Claude calls).

## Setup (macOS)

Not tested yet. The code paths exist; known gaps:
- System audio: install BlackHole and route call audio through a Multi-Output device. Electron's `loopback` audio is Windows-first.
- Whisper runs on CPU (`--device cpu`), so choose `small` or `medium` in Settings → Speech.
- Grant Screen Recording and Microphone permission to Electron in System Settings → Privacy.

## Using it

1. **Settings → Goals → New goal**: name, company, role, upload the resume, paste the JD, add notes or STAR stories. Save, then **Set active**. Changing the goal restarts the Claude session with the new context.
2. Wear headphones, otherwise your mic also hears the interviewer.
3. Press `Ctrl+Shift+1` (or click the status pill) to start listening. Answers start when a question is detected.

| Hotkey | Action |
|---|---|
| `Ctrl+Shift+1` | Start / stop listening |
| `Ctrl+Shift+Enter` | Answer the last interviewer question now |
| `Ctrl+Shift+2` | Solve the coding problem on the screen under the mouse |
| `Ctrl+Shift+3` | Solve a region: drag a rectangle over a frozen screenshot (Esc cancels) |
| `Ctrl+Shift+N` | What to say next (conversation stalled) |
| `Ctrl+Shift+S` | Cycle answer shape: concise, bulleted, STAR, code |
| `Ctrl+Shift+H` | Panic: hide / show the overlay instantly |
| `Ctrl+Shift+/` | Show / hide the full shortcut list on the overlay |

The overlay footer always shows the four main keys as key caps, the empty overlay lists them, the keyboard button opens the full list, and the tray menu shows each item's shortcut. The list lives in `src/shared/hotkeys.ts`, so every place stays in sync.

Overlay: key points first, with **Show full answer** below. Hover the card for Copy and Regenerate. Coding questions open the code sidebar. Drag the bottom edge to resize. Tray icon: start/stop, answer now, hide, settings, stealth test, quit.

**Stealth test** (Settings → Stealth, or tray): fills the screen with a checkerboard, captures it the way a share does, and checks the overlay's area. Before a real interview, also share your screen in a test meeting and look.

Sessions (transcript, answers and debrief) are saved as JSON in `%APPDATA%\interview-copilot\sessions\`.

### Phone panel

Settings → **Phone panel** → turn on, then scan the QR code with your phone (same Wi-Fi). The phone shows the live question and the answer as it streams. It is read-only: the app serves plain HTTP + Server-Sent Events on port 47821 on your LAN only, with no cloud relay. Every request needs the secret key in the link (403 without it); **New link** changes the key and disconnects every device. Windows asks once whether to allow the app on private networks; allow it. Off by default.

### History

Tray → **History** (or Settings → History) lists every live and practice session, newest first. A session shows its debrief, then the full transcript: Interviewer lines are marked in the accent color, and each suggested answer appears at the moment it was generated, with key points, the full answer and any code. **Delete** asks for a second click and removes that session's file. The History window is capture-excluded like Settings.

### Screen solve (coding)

The scan button in the overlay, or `Ctrl+Shift+2`, captures the display under the mouse. The overlay is excluded from capture, so it never covers the problem. The capture is upscaled 2× and read with the built-in Windows OCR engine (`resources/ocr.ps1`, offline), and the screenshot is deleted right after. The text goes to Claude as a coding problem, and the solution streams into the code sidebar. It matches the language and function signature on screen (measured: first token 2.1 s, including capture and OCR). `Ctrl+Shift+3` lets you pick just one region. Its picker window is also capture-excluded, so a share keeps showing your live screen.

Auto-capture: when a spoken question is a coding question, the screen is read too. If the text looks like a coding platform (HackerRank, CoderPad, CodeSignal, LeetCode, Codility…) or a problem statement, it is included. Turn this off in Settings → Answer style.

Windows OCR needs an OCR-capable language pack. English is installed by default.

### Practice and debriefs

Tray → **Practice interview** (or Settings → Practice and debriefs). A second warm Claude session plays the interviewer from your active Goal. It asks one question at a time and pushes back with follow-ups when an answer is vague. Questions are read aloud (Windows voices, offline), and your mic is muted for transcription while a question is being read. Answer out loud, then press **Enter** or **Next question**. **End and debrief** produces:

- **Next step**: one concrete thing to practise
- **What worked**
- **What stood out**

Stopping a live session also writes a debrief, generated by the session that saw the whole call. Every debrief is listed in the Practice window. The newest **Next step** feeds into the next practice: the interviewer is told to test it.

## Limits to know

- Capture exclusion needs Windows 10 2004 or later. Tools that film the physical screen (a phone camera) or capture through a hardware capture card are not affected by it.
- Each answer is one Claude message against your Pro plan's usage limits. A long interview with many questions can hit the 5-hour limit; the error then shows in the overlay.
- Question detection is heuristic. If it misses a question, press `Ctrl+Shift+Enter`. To stop auto-answers, turn off Settings → Answer style → Answer automatically.

## Project structure

```
src/shared/      detect.ts (questions, types), answer.ts (stream parser), retrieval.ts (BM25), types.ts, shared.test.ts
src/main/        index.ts (windows, tray, hotkeys, IPC, core loop, stealth test, selftest), claude.ts (CLI bridge),
                 stt.ts (sidecar bridge), practice.ts (AI interviewer + debrief), ocr.ts (capture + Windows OCR),
                 companion.ts + companion-page.ts (LAN phone panel), prompt.ts, parse.ts (PDF/DOCX),
                 store.ts (settings, goals, sessions)
src/preload/     index.ts (typed IPC bridge)
src/renderer/    overlay.html, settings.html, stealth.html, public/vad-worklet.js,
                 src/tokens.css (design tokens), src/audio.ts, src/overlay/*, src/settings/*, src/stealth/*
sidecar/         stt_server.py (faster-whisper), setup.ps1, requirements.txt
scripts/         make-icons.mjs (app + tray icon, no image deps)
resources/       icon.png (1024), tray.png, icon.ico, ocr.ps1 (Windows OCR helper)
```

`npm test` runs the shared-logic tests. `npm run typecheck` runs tsc.

## Follow-up tasks (not built yet)

1. **Phone panel extras**: a "tap to answer now" button. It needs a write channel, so it was left out of the read-only first version.
2. **Pluggable cloud STT** (Deepgram, Soniox) behind the `Stt` interface, with keys stored through Electron `safeStorage`.
3. Overlay width resize (360–560 px), macOS audio routing, and a packaged installer (electron-builder).
