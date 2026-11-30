# Baba Is You WASM

Static WebAssembly browser build of Baba Is You powered by the game's original Lua scripts running in a vendored Lua 5.4 WebAssembly runtime (`wasmoon`), ready for GitHub Pages hosting and macOS browsers.

## Controls

- **Arrow keys / WASD**: Move / navigate map
- **Space / Enter**: Wait / enter level
- **Z / Backspace**: Undo
- **R**: Restart level
- **Esc / P**: Pause menu (restart, return to map, switch world, toggle music)

Append `?debug` to the URL for a level selector and status overlay.

## Regenerating game data

```bash
python3 tools/generate_data.py
python3 tools/validate_data.py
```

## Local preview

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000/` in your browser.
