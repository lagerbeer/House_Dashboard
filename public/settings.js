let config = null;

const WIDGET_TYPES = ['empty', 'numeric', 'gauge', 'status', 'control'];

const FIELDS_BY_TYPE = {
  empty: [],
  numeric: [
    { key: 'label', label: 'Label', type: 'text' },
    { key: 'topic', label: 'MQTT Topic', type: 'text', full: true },
    { key: 'jsonPath', label: 'JSON field (optional, e.g. ounces)', type: 'text', full: true },
    { key: 'unit', label: 'Unit (e.g. °C)', type: 'text' },
    { key: 'decimals', label: 'Decimals', type: 'number' },
  ],
  gauge: [
    { key: 'label', label: 'Label', type: 'text' },
    { key: 'topic', label: 'MQTT Topic', type: 'text', full: true },
    { key: 'jsonPath', label: 'JSON field (optional, e.g. ounces)', type: 'text', full: true },
    { key: 'min', label: 'Min', type: 'number' },
    { key: 'max', label: 'Max', type: 'number' },
    { key: 'unit', label: 'Unit', type: 'text' },
  ],
  status: [
    { key: 'label', label: 'Label', type: 'text' },
    { key: 'topic', label: 'MQTT Topic', type: 'text', full: true },
    { key: 'jsonPath', label: 'JSON field (optional)', type: 'text', full: true },
    { key: 'onValue', label: 'Payload meaning "on"', type: 'text' },
  ],
  control: [
    { key: 'label', label: 'Label', type: 'text' },
    { key: 'commandTopic', label: 'Command Topic', type: 'text', full: true },
    { key: 'onPayload', label: 'ON payload', type: 'text' },
    { key: 'offPayload', label: 'OFF payload', type: 'text' },
    { key: 'onLabel', label: 'ON button text', type: 'text' },
    { key: 'offLabel', label: 'OFF button text', type: 'text' },
    { key: 'stateTopic', label: 'State topic (optional)', type: 'text', full: true },
    { key: 'stateJsonPath', label: 'State JSON field (optional)', type: 'text', full: true },
    { key: 'stateOnValue', label: 'State payload meaning "on"', type: 'text' },
  ],
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.appendChild(c);
  return node;
}

function renderCameras() {
  const list = document.getElementById('cameraList');
  list.innerHTML = '';
  config.cameras.forEach((cam, i) => {
    const block = el('div', { className: 'camera-block' });
    const grid = el('div', { className: 'form-grid' });

    const nameInput = el('input', { value: cam.name || '', placeholder: `Camera ${i + 1}` });
    nameInput.addEventListener('input', () => (cam.name = nameInput.value));

    const urlInput = el('input', {
      value: cam.rtspUrl || '',
      placeholder: 'rtsp://user:pass@192.168.0.x:554/stream',
    });
    urlInput.addEventListener('input', () => (cam.rtspUrl = urlInput.value));

    grid.appendChild(el('label', {}, [document.createTextNode('Name'), nameInput]));
    grid.appendChild(el('label', {}, [document.createTextNode('RTSP URL'), urlInput]));

    block.appendChild(el('h3', { textContent: `Camera ${i + 1}` }));
    block.appendChild(grid);

    if (cam.rtspUrl) {
      const preview = el('a', {
        href: `http://${location.hostname}:8889/cam${i + 1}/`,
        target: '_blank',
        rel: 'noopener',
        textContent: 'Open live preview ↗',
        style: 'display:inline-block;margin-top:8px;color:#4f8cff;font-size:0.85rem;text-decoration:none;',
      });
      block.appendChild(preview);
    }

    list.appendChild(block);
  });
}

function renderWidgetBlock(widget, index) {
  const block = el('div', { className: 'widget-block' });
  block.appendChild(el('h3', { textContent: `Slot ${widget.slot + 1}` }));

  const typeSelect = el('select');
  for (const t of WIDGET_TYPES) {
    typeSelect.appendChild(el('option', { value: t, textContent: t, selected: t === (widget.type || 'empty') }));
  }
  typeSelect.addEventListener('change', () => {
    widget.type = typeSelect.value;
    refreshSquare(widget.square);
  });
  block.appendChild(el('label', { className: 'full' }, [document.createTextNode('Type'), typeSelect]));

  const fieldsWrap = el('div', { className: 'widget-fields' });
  const fields = FIELDS_BY_TYPE[widget.type] || [];
  for (const f of fields) {
    const input = el('input', {
      type: f.type === 'number' ? 'number' : 'text',
      value: widget[f.key] ?? '',
    });
    input.addEventListener('input', () => {
      widget[f.key] = f.type === 'number' ? Number(input.value) : input.value;
    });
    const label = el('label', { className: f.full ? 'full' : '' }, [
      document.createTextNode(f.label),
      input,
    ]);
    fieldsWrap.appendChild(label);
  }
  block.appendChild(fieldsWrap);

  return block;
}

function refreshSquare(squareIndex) {
  const listEl = document.getElementById(`square${squareIndex}List`);
  listEl.innerHTML = '';
  const widgets = config.widgets
    .filter((w) => w.square === squareIndex)
    .sort((a, b) => a.slot - b.slot);
  for (const w of widgets) listEl.appendChild(renderWidgetBlock(w));
}

function renderMqtt() {
  document.getElementById('mqttHost').value = config.mqtt.host || '';
  document.getElementById('mqttPort').value = config.mqtt.port || 1883;
  document.getElementById('mqttUser').value = config.mqtt.username || '';
  document.getElementById('mqttPass').value = config.mqtt.password || '';
  document.getElementById('mqttTls').checked = !!config.mqtt.tls;
}

function collectMqtt() {
  config.mqtt.host = document.getElementById('mqttHost').value.trim();
  config.mqtt.port = Number(document.getElementById('mqttPort').value) || 1883;
  config.mqtt.username = document.getElementById('mqttUser').value;
  config.mqtt.password = document.getElementById('mqttPass').value;
  config.mqtt.tls = document.getElementById('mqttTls').checked;
}

async function loadConfig() {
  const res = await fetch('/api/config');
  config = await res.json();
  renderMqtt();
  renderCameras();
  refreshSquare(0);
  refreshSquare(1);
}

async function saveConfig() {
  collectMqtt();
  const statusEl = document.getElementById('saveStatus');
  statusEl.textContent = 'Saving...';
  const res = await fetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (res.ok) {
    statusEl.textContent = 'Saved.';
    renderCameras();
  } else {
    statusEl.textContent = 'Save failed.';
  }
  setTimeout(() => (statusEl.textContent = ''), 3000);
}

document.getElementById('saveBtn').addEventListener('click', saveConfig);

function switchTab(tabName) {
  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.classList.toggle('active', panel.dataset.panel === tabName);
  }
}

for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
}

const socket = io();
socket.on('mqttStatus', ({ status, detail }) => {
  document.getElementById('mqttStatusLine').textContent = `status: ${status}${detail ? ' (' + detail + ')' : ''}`;
});

loadConfig();
