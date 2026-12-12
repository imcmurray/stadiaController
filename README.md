# 🎮 Stadia Controller Inspector

A local web app for Linux that shows everything a Bluetooth-connected Google Stadia controller reports: connection status, device details, live button presses and combos, stick accuracy, button timing, battery history, rumble, and the raw HID reports underneath.

![Stadia Controller Inspector showing the live controller diagram with held buttons, current and last combos, stick and trigger values, and Bluetooth device details](docs/screenshot.png)

## ✨ Features

- **Combo actions**: turn button combos into desktop actions. Hold the Stadia button with another button (or a combo, a long hold or a double-tap) to press keyboard shortcuts, control media players, show notifications, run programs, rumble, or switch between profiles such as Desktop and Gaming
- **Live input**: a diagram of the controller that lights up as you press, with moving sticks and filling triggers
- **On-screen controller**: click or tap the diagram to press buttons (Shift-click latches one so a mouse can hold combos) and drag the sticks; it feeds the same pipeline as the real controller, so combos and actions fire even with no controller connected
- **Combos**: the buttons currently held, in press order, plus the last full combination (e.g. `L1 + R1 + A`)
- **Event log**: every press, release, d-pad change and combo, with optional stick/trigger movement and HID scan codes
- **Device information**: name, MAC address, battery, services, plus every GATT characteristic decoded (manufacturer, model, firmware, PnP ID, HID info, connection parameters)
- **Rumble test**: strong/weak motor sliders, timed rumble, pulse pattern and stop (capped at 10 s, stopped automatically when the page closes)
- **Stick accuracy**: outer reach in every direction, resting offset (drift) and raw range for both sticks
- **Button timing**: press counts, hold durations and peak taps per second
- **Battery history**: level over time with disconnects shaded
- **Raw HID**: live report bytes decoded via the controller's own report descriptor, plus the full descriptor
- **Session export**: download all input frames and raw reports as JSON

## 📋 Requirements

- Linux with BlueZ (`bluetoothd`) and a Bluetooth adapter
- Node.js 22.18 or newer (runs the TypeScript server directly)
- Rust (cargo) to build the small input helper that types keyboard shortcuts through `/dev/uinput`
- A Stadia controller switched to **Bluetooth mode** (the firmware update Google offered until the end of 2024)
- A Firefox- or Chromium-based browser

## 🚀 Setup

1. Start Bluetooth:

   ```sh
   sudo systemctl enable --now bluetooth
   ```

2. Pair the controller: hold **Stadia + Y** until the light flashes orange, then:

   ```sh
   bluetoothctl
   scan on
   # wait for "StadiaXXXX-XXXX", then:
   pair <MAC>
   trust <MAC>
   connect <MAC>
   ```

3. Let your user read raw HID reports, drive rumble and create the virtual keyboard for combo actions (input events are already readable by the logged-in user):

   ```sh
   sudo install -m 644 udev/70-stadia-controller.rules /etc/udev/rules.d/
   echo uinput | sudo tee /etc/modules-load.d/uinput.conf
   sudo modprobe uinput
   sudo udevadm control --reload
   sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=misc
   ```

   Loading the `uinput` module matters: until it is loaded, `/dev/uinput` is only a placeholder that udev cannot grant access to. `getfacl -p /dev/uinput` should list your user with `rw-`.

4. Install and run:

   ```sh
   npm install
   npm start
   ```

   Then open <http://127.0.0.1:5177>. Set `PORT` or `HOST` to change where it listens.

## 🎬 Combo actions

The default **Desktop** profile uses the Stadia button as a modifier, so normal play never triggers anything:

| Combo | Action |
|---|---|
| Stadia + A | Play / pause the current media player |
| Stadia + → / ← | Next / previous track |
| Stadia + ↑ / ↓ | Volume up / down |
| Stadia + Capture | Screenshot (Print key) |
| Stadia + Y | Open the app menu (Super) |
| Stadia + double-tap X | Open a terminal (Ctrl+Alt+T) |
| Stadia + hold Assistant | Toggle the microphone |
| Stadia + Options | Switch to the **Gaming** profile and back |

Add, edit, test and record rules in the **Combo actions** panel. Rules are saved to `~/.config/stadia-controller/actions.json`, a plain JSON file you can share. Key presses go through a virtual keyboard, so they work on Wayland and X11 alike.

The page talks to the server over a WebSocket that only accepts its own page (Host and Origin checks plus a per-run token), because rules can run programs.

## 🛠️ Development

```sh
npm test         # unit tests (node:test)
npm run typecheck
npm run check    # typecheck + tests (TypeScript and Rust) + build
```

- `src/server/`: reads `/proc/bus/input/devices`, evdev (`/dev/input/event*`) and hidraw nodes without blocking, parses HID report descriptors, and queries BlueZ over D-Bus
- `src/shared/`: the WebSocket protocol and pure logic shared with the browser
- `src/client/`: the browser UI, bundled with esbuild into `public/app.js`
- `helper/`: a small Rust program that owns uinput devices, driven by JSON lines on stdin

### 🔍 Notes on the Stadia over Bluetooth LE

- On first connection BlueZ may register the HID device as `0000:0000` before it reads the PnP ID, so the app also recognises the controller by its `Stadia…` name. The real ids (`18D1:9400`) appear in BlueZ's `Modalias` and the GATT PnP ID.
- The controller sets digital L2/R2 bits (`BTN_TRIGGER_HAPPY4`/`HAPPY3`) at about 25% trigger travel; the app counts a trigger as held from half travel instead.
- Rumble uses HID output report 5: two 16-bit magnitudes, strong then weak.

## 📄 License

[MIT](LICENSE)
