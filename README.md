# pi-dashboard

Fullscreen kiosk dashboard for a Raspberry Pi + HDMI monitor: two RTSP camera
feeds on the left, two squares of user-configurable MQTT widgets (numeric,
gauge, status, control) on the right. Everything is configured from a web
settings page — no camera URLs, broker credentials, or widget topics are
hardcoded.

![Kiosk dashboard: camera tiles (hidden here for privacy) beside live sensor tiles with trend lines](docs/dashboard.png)

## Architecture

- **`server/`** — Node/Express + Socket.IO backend. Bridges the browser to an
  external MQTT broker (mqtt.js) and supervises a [MediaMTX](https://github.com/bluenviron/mediamtx)
  child process that pulls each RTSP camera and re-serves it as a
  browser-playable WebRTC page.
- **`public/`** — static frontend: `index.html`/`dashboard.js` is the kiosk
  view, `settings.html`/`settings.js` is the config page (tabs for MQTT
  broker, cameras, and each widget square).
- **`config.json`** (gitignored, not committed) — holds the MQTT broker
  connection, both cameras, and all 8 widget definitions. Created
  automatically from `config.example.json` on first run.
- **`deploy/`** — `dashboard.service` (systemd unit for the backend) and
  `kiosk-autostart.sh` (labwc autostart script that launches Chromium in
  kiosk mode once the backend is up).

## Setup (Raspberry Pi OS, Debian trixie or similar)

```bash
sudo apt-get install -y nodejs npm
git clone <this repo> ~/dashboard
cd ~/dashboard
npm install --omit=dev
```

Download MediaMTX (match the arch — `linux_arm64` for Pi 4/5) into
`mediamtx/`, and rename its bundled `mediamtx.yml` out of the way since the
app writes its own minimal one:

```bash
mkdir -p mediamtx && cd mediamtx
curl -sL -o mediamtx.tar.gz https://github.com/bluenviron/mediamtx/releases/latest/download/mediamtx_v1.20.1_linux_arm64.tar.gz
tar -xzf mediamtx.tar.gz && rm mediamtx.tar.gz
cd ..
```

Install the backend as a systemd service:

```bash
sudo cp deploy/dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dashboard.service
```

Enable kiosk autostart (assumes an autologin desktop session using labwc):

```bash
mkdir -p ~/.config/labwc
cp deploy/kiosk-autostart.sh ~/.config/labwc/autostart
chmod +x ~/.config/labwc/autostart
```

Reboot, then open `http://<pi-ip>:3000/settings.html` from any device on
your network to configure the MQTT broker, camera RTSP URLs, and widgets.

## Notes

- Chromium is launched with `--password-store=basic` — without it, its first
  attempt to touch the OS keyring pops a blocking "choose password for new
  keyring" dialog that covers the kiosk with no way to dismiss it remotely.
- The kiosk page refreshes its camera iframes every 5 minutes as a
  self-healing measure, since MediaMTX's built-in WebRTC player page doesn't
  reconnect on its own if the connection drops.

## License

[MIT](LICENSE) © 2026 lagerbeer
