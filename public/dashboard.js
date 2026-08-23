const MEDIAMTX_PORT = 8889;

let config = null;
const widgetsByTopic = new Map(); // topic -> [ {widget, els} ]

function renderCameras(cameras) {
  cameras.forEach((cam, i) => {
    const cell = document.getElementById(`cam${i}`);
    cell.innerHTML = '';
    if (cam && cam.rtspUrl) {
      const label = document.createElement('div');
      label.className = 'cam-label';
      label.textContent = cam.name || `Camera ${i + 1}`;
      const iframe = document.createElement('iframe');
      iframe.src = `http://${location.hostname}:${MEDIAMTX_PORT}/cam${i + 1}/`;
      iframe.allow = 'autoplay';
      cell.appendChild(iframe);
      cell.appendChild(label);
    } else {
      const empty = document.createElement('div');
      empty.className = 'cam-empty';
      empty.textContent = `${cam?.name || `Camera ${i + 1}`} not configured`;
      cell.appendChild(empty);
    }
  });
}

function buildWidgetCard(widget) {
  const card = document.createElement('div');
  card.className = 'widget-card';

  if (!widget.type || widget.type === 'empty') {
    card.innerHTML = '<div class="widget-empty">+</div>';
    return { card, els: {} };
  }

  const label = document.createElement('div');
  label.className = 'widget-label';
  label.textContent = widget.label || '';
  card.appendChild(label);

  const els = {};

  if (widget.type === 'numeric') {
    const valueEl = document.createElement('div');
    valueEl.innerHTML = '<span class="numeric-value">--</span><span class="numeric-unit"></span>';
    card.appendChild(valueEl);
    els.value = valueEl.querySelector('.numeric-value');
    els.unit = valueEl.querySelector('.numeric-unit');
    els.unit.textContent = widget.unit || '';
  }

  if (widget.type === 'gauge') {
    const dial = document.createElement('div');
    dial.className = 'gauge-dial';
    dial.innerHTML = '<div class="gauge-inner">--</div>';
    card.appendChild(dial);
    els.dial = dial;
    els.inner = dial.querySelector('.gauge-inner');
  }

  if (widget.type === 'status') {
    const dot = document.createElement('div');
    dot.className = 'status-dot';
    const text = document.createElement('div');
    text.className = 'status-text';
    text.textContent = '--';
    card.appendChild(dot);
    card.appendChild(text);
    els.dot = dot;
    els.text = text;
  }

  if (widget.type === 'control') {
    const btnWrap = document.createElement('div');
    btnWrap.className = 'control-buttons';
    const onBtn = document.createElement('button');
    onBtn.textContent = widget.onLabel || 'ON';
    const offBtn = document.createElement('button');
    offBtn.textContent = widget.offLabel || 'OFF';
    onBtn.addEventListener('click', () => sendControl(widget, widget.onPayload ?? 'ON'));
    offBtn.addEventListener('click', () => sendControl(widget, widget.offPayload ?? 'OFF'));
    btnWrap.appendChild(onBtn);
    btnWrap.appendChild(offBtn);
    card.appendChild(btnWrap);
    els.onBtn = onBtn;
    els.offBtn = offBtn;
  }

  return { card, els };
}

function renderSquares(widgets) {
  const squares = [document.getElementById('square0'), document.getElementById('square1')];
  squares.forEach((el) => (el.innerHTML = ''));
  widgetsByTopic.clear();

  const sorted = [...widgets].sort((a, b) => a.slot - b.slot);
  for (const widget of sorted) {
    const { card, els } = buildWidgetCard(widget);
    squares[widget.square].appendChild(card);

    for (const topic of [widget.topic, widget.stateTopic].filter(Boolean)) {
      if (!widgetsByTopic.has(topic)) widgetsByTopic.set(topic, []);
      widgetsByTopic.get(topic).push({ widget, els });
    }
  }
}

// Pulls a single field out of a JSON payload via a dot path (e.g. "ounces",
// or "nested.field"). If jsonPath isn't set, or the payload isn't valid
// JSON, the raw payload is used as-is -- so plain non-JSON topics keep
// working unchanged.
function extractValue(payload, jsonPath) {
  if (!jsonPath) return payload;
  try {
    const obj = JSON.parse(payload);
    const val = jsonPath.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
    return val === undefined || val === null ? payload : String(val);
  } catch {
    return payload;
  }
}

function applyValue(widget, els, payload) {
  if (widget.type === 'numeric') {
    const value = extractValue(payload, widget.jsonPath);
    const num = Number(value);
    els.value.textContent = Number.isFinite(num) ? num.toFixed(widget.decimals ?? 1) : value;
  }

  if (widget.type === 'gauge') {
    const value = extractValue(payload, widget.jsonPath);
    const num = Number(value);
    const min = widget.min ?? 0;
    const max = widget.max ?? 100;
    const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, ((num - min) / (max - min)) * 100)) : 0;
    els.dial.style.setProperty('--pct', pct.toFixed(0));
    els.inner.textContent = Number.isFinite(num) ? Math.round(num) : '--';
  }

  if (widget.type === 'status') {
    const value = extractValue(payload, widget.jsonPath);
    const isOn = value === (widget.onValue ?? 'ON');
    els.dot.classList.toggle('on', isOn);
    els.dot.classList.toggle('off', !isOn);
    els.text.textContent = value;
  }

  if (widget.type === 'control' && widget.stateTopic) {
    const value = extractValue(payload, widget.stateJsonPath);
    const isOn = value === (widget.stateOnValue ?? widget.onPayload ?? 'ON');
    els.onBtn.classList.toggle('active-on', isOn);
    els.offBtn.classList.toggle('active-off', !isOn);
  }
}

function sendControl(widget, payload) {
  if (!widget.commandTopic) return;
  socket.emit('control', { topic: widget.commandTopic, payload });
}

async function loadConfig() {
  const res = await fetch('/api/config');
  config = await res.json();
  renderCameras(config.cameras);
  renderSquares(config.widgets);
}

const socket = io();

socket.on('value', ({ topic, payload }) => {
  const targets = widgetsByTopic.get(topic);
  if (!targets) return;
  for (const { widget, els } of targets) applyValue(widget, els, payload);
});

socket.on('mqttStatus', ({ status }) => {
  const indicator = document.getElementById('mqttIndicator');
  indicator.className = `mqtt-indicator ${status}`;
});

socket.on('configUpdated', (newConfig) => {
  // Only rebuild what actually changed. Cameras are live WebRTC sessions --
  // recreating their iframes on every save (e.g. for an unrelated MQTT
  // widget edit) was tearing down and reconnecting both streams on every
  // connected screen for no reason, which crashed the kiosk's browser.
  const camerasChanged = JSON.stringify(newConfig.cameras) !== JSON.stringify(config.cameras);
  const widgetsChanged = JSON.stringify(newConfig.widgets) !== JSON.stringify(config.widgets);
  config = newConfig;
  if (camerasChanged) renderCameras(config.cameras);
  if (widgetsChanged) renderSquares(config.widgets);
});

// MediaMTX's built-in WebRTC player page doesn't reconnect on its own if the
// connection drops (e.g. MediaMTX restarts, the camera reboots, a brief
// network blip). Periodically re-creating the camera iframes is a cheap,
// self-healing fix so a dropped feed doesn't stay broken indefinitely on an
// unattended kiosk screen.
setInterval(() => {
  if (config && config.cameras) renderCameras(config.cameras);
}, 5 * 60 * 1000);

loadConfig();
