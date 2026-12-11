# ComfyUI ↔ Photoshop Bridge

A Photoshop CEP panel that runs your local ComfyUI workflows directly from Photoshop: **capture from PS → run your workflow → write the result back**. No exporting/importing images, no manual ComfyUI web UI work.

## Features

**Local workflows**
- Lists workflows from ComfyUI's `user/default/workflows` directory
- Converts UI workflow JSON to API format on the fly (virtual nodes such as `PrimitiveNode` inlined)
- Source: whole document / active layer (alpha kept) / current selection
- Result: new document / new layer in current canvas / paste in place; original layer visibility restored
- Progress bar, cancel, cleanup on failure, free VRAM

**Node-aware controls**
- Prompt box bound to the workflow's text-encode node (dropdown or custom node ID, remembered per workflow); hidden when the workflow has no prompt node or the prompt comes from a caption/vision node
- `ImageResize+` node: type width/height in the panel and resize the PS canvas from its center; per-tab settings
- Outpaint: left/top/right/bottom padding + feather, applied to the PS canvas
- Denoise ("redraw strength") for repaint/cleanup workflows, written to the sampler denoise or the wired Scheduler/value node
- `Multiangle Camera`: horizontal / vertical angle and zoom distance written directly to the node
- Mask brush: paint the repaint region on the PS canvas (5 colors, brush size remembered, load current canvas, clear); hidden for upscale workflows
- Reference image / reference video / video resolution

**Live painting**
- Stream PS strokes to a canvas workflow and send the result back on confirm
- Independent image-resize settings per tab (default-pixel toggle and size do not leak between tabs)

**ComfyUI management**
- Start / stop ComfyUI from the panel; supports portable builds (`python\pythonw.exe` + `ComfyUI`) and Desktop (`ComfyUI.exe`)
- Auto-detects the install directory (running process → workflow dir → drive scan), validates manual input
- Auto-discovers the server endpoint after start (log line `To see the GUI go to:` + common ports); no address field needed
- Connection status refreshed every 3 s and on panel focus
- Shows `input` / `output` file count and size, with a one-click cleanup

**Extras**
- API tab for generic image APIs and a Gemini-compatible async channel
- 100+ bundled PS scripts (export, layers, canvas, typography, retouch, selection, color, smart objects)
- Six themes, custom font, editable panel name and avatar, all persisted to disk
- "Edit" buttons open the prompt in Notepad to work around CEP's IME popup limitation

## Requirements

| Item | Requirement |
|------|-------------|
| Photoshop | 2020 (21.0) or newer, CEP 9+ |
| OS | Windows 10/11 (primary, tested); macOS paths documented but not fully verified |
| ComfyUI | Portable or Desktop build, cross-origin enabled (`--enable-cors`) |
| Node | None — CEP's built-in Node is used (`--enable-nodejs` already set in the manifest) |

## Install

1. Clone/download this repository.
2. Enable CEP debug mode (required for unsigned extensions):

   **Windows** — import `enable_cep_debug.reg`, or set `PlayerDebugMode = "1"` under `HKCU\Software\Adobe\CSXS.9` (also 10/11/12).

   **macOS**
   ```bash
   for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
   ```

3. Copy the panel into the CEP extensions folder:

   ```
   Windows: %APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel
   macOS:   ~/Library/Application Support/Adobe/CEP/extensions/comfyui-ps-panel
   ```

4. Quit Photoshop completely and restart it → **Window → Extensions → ComfyUI ↔ PS Bridge**.

See [docs/INSTALL.md](docs/INSTALL.md) for details and troubleshooting.

## Quick start

1. Set **Local ComfyUI directory** to the portable root (the folder containing `python\` and `ComfyUI\`) or the Desktop install root; the 🔄 button auto-detects it.
2. Click **Start ComfyUI**, or start it yourself with `--enable-cors`; the panel finds the endpoint automatically.
3. Pick a workflow from the workflow directory.
4. Fill in prompt / camera / denoise / resize / mask as needed — only controls supported by the workflow appear.
5. Choose the source and result target, then click **Run**.

## Data locations

Settings, avatar and diagnostics live in `%APPDATA%\comfyui-ps-panel\` (`prefs.json`, `profile.json`, `avatar.*`, `diag.log`) and are never committed.

## Development

No build step. After editing `js/`, `index.html` or `css/`, close and reopen the panel window; changes to `host/script.jsx` or `manifest.xml` require a full Photoshop restart. Syntax check with `node --check js/main.js`.

## License

[MIT](LICENSE) © 2026 comfyui-ps-panel contributors
