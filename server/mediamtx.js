const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const BIN_PATH = path.join(__dirname, '..', 'mediamtx', 'mediamtx');
const LIVE_CONFIG_PATH = path.join(__dirname, '..', 'mediamtx', 'mediamtx.yml');

// Supervises the MediaMTX process, which pulls each configured RTSP camera
// and re-serves it as a browser-playable WebRTC (WHEP) page. MediaMTX fills
// in sane defaults for anything not present in the config file, so we write
// a minimal file with just the `paths` we need rather than round-tripping
// the full shipped default file through a YAML parser -- doing that once
// turned blank fields into literal `null`s and crashed MediaMTX with a
// "cannot unmarshal bool into Go value of type conf.alias" error.
class MediaMtxManager {
  constructor() {
    this.proc = null;
    this.available = fs.existsSync(BIN_PATH);
  }

  writeConfig(cameras) {
    const paths = {};
    (cameras || []).forEach((cam, i) => {
      if (cam && cam.rtspUrl) {
        paths[`cam${i + 1}`] = { source: cam.rtspUrl };
      }
    });

    fs.writeFileSync(LIVE_CONFIG_PATH, YAML.stringify({ paths }));
  }

  restart(cameras) {
    if (!this.available) {
      console.warn('[mediamtx] binary not found at', BIN_PATH, '- skipping camera streaming');
      return;
    }
    this.writeConfig(cameras);
    this.stop();
    this.proc = spawn(BIN_PATH, [LIVE_CONFIG_PATH], {
      cwd: path.dirname(BIN_PATH),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout.on('data', (d) => process.stdout.write(`[mediamtx] ${d}`));
    this.proc.stderr.on('data', (d) => process.stderr.write(`[mediamtx] ${d}`));
    this.proc.on('exit', (code) => {
      console.warn(`[mediamtx] exited with code ${code}`);
      this.proc = null;
    });
  }

  stop() {
    if (this.proc) {
      this.proc.removeAllListeners('exit');
      this.proc.kill();
      this.proc = null;
    }
  }
}

module.exports = MediaMtxManager;
