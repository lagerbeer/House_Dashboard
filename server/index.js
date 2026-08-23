const path = require('path');
const fs = require('fs');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const MqttBridge = require('./mqttBridge');
const MediaMtxManager = require('./mediamtx');

const CONFIG_PATH = path.join(__dirname, '..', 'config.json');
const CONFIG_EXAMPLE_PATH = path.join(__dirname, '..', 'config.example.json');
const PORT = process.env.PORT || 3000;

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.copyFileSync(CONFIG_EXAMPLE_PATH, CONFIG_PATH);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}

let config = loadConfig();
const lastValues = new Map(); // topic -> latest payload string

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const server = http.createServer(app);
const io = new Server(server);

const mqttBridge = new MqttBridge();
const mediaMtx = new MediaMtxManager();

function commandTopics(cfg) {
  return new Set(
    (cfg.widgets || [])
      .filter((w) => w.type === 'control' && w.commandTopic)
      .map((w) => w.commandTopic)
  );
}

function applyMqttConfig(cfg) {
  mqttBridge.applyConfig(cfg.mqtt, cfg.widgets);
}

function applyCameraConfig(cfg) {
  mediaMtx.restart(cfg.cameras);
}

mqttBridge.on('value', (topic, payload) => {
  lastValues.set(topic, payload);
  io.emit('value', { topic, payload });
});

mqttBridge.on('status', (status, detail) => {
  io.emit('mqttStatus', { status, detail });
});

app.get('/api/config', (req, res) => {
  res.json(config);
});

app.put('/api/config', (req, res) => {
  const next = req.body;
  if (!next || !next.mqtt || !Array.isArray(next.cameras) || !Array.isArray(next.widgets)) {
    return res.status(400).json({ error: 'invalid config shape' });
  }

  // Only touch MediaMTX / MQTT / the frontend's camera iframes when the
  // relevant section actually changed. Saving MQTT-only edits used to
  // unconditionally restart MediaMTX and force every connected screen
  // (including the kiosk) to tear down and recreate both camera WebRTC
  // sessions, which is what was crashing the kiosk's Chromium.
  const camerasChanged = JSON.stringify(next.cameras) !== JSON.stringify(config.cameras);
  const mqttChanged = JSON.stringify(next.mqtt) !== JSON.stringify(config.mqtt);
  const widgetsChanged = JSON.stringify(next.widgets) !== JSON.stringify(config.widgets);

  config = next;
  saveConfig(config);

  if (mqttChanged) {
    applyMqttConfig(config);
  } else if (widgetsChanged) {
    mqttBridge.resubscribe(config.widgets);
  }
  if (camerasChanged) applyCameraConfig(config);

  io.emit('configUpdated', config);
  res.json({ ok: true });
});

app.get('/api/status', (req, res) => {
  res.json({
    mqtt: mqttBridge.status,
    mediamtx: mediaMtx.available,
  });
});

io.on('connection', (socket) => {
  socket.emit('mqttStatus', { status: mqttBridge.status });
  for (const [topic, payload] of lastValues.entries()) {
    socket.emit('value', { topic, payload });
  }

  socket.on('control', ({ topic, payload }) => {
    if (!topic || !commandTopics(config).has(topic)) return;
    mqttBridge.publish(topic, payload);
  });
});

applyMqttConfig(config);
applyCameraConfig(config);

server.listen(PORT, () => {
  console.log(`dashboard listening on http://0.0.0.0:${PORT}`);
});

process.on('SIGTERM', () => {
  mediaMtx.stop();
  process.exit(0);
});
