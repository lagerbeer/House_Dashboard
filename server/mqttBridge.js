const mqtt = require('mqtt');
const { EventEmitter } = require('events');

// Bridges the dashboard to the user's external MQTT broker. Browsers never
// speak MQTT directly -- they get live values over Socket.IO, and control
// widgets publish commands back through this bridge. This keeps the frontend
// broker-agnostic regardless of whether the real broker exposes websockets.
class MqttBridge extends EventEmitter {
  constructor() {
    super();
    this.client = null;
    this.subscribed = new Set();
    this.status = 'disconnected';
  }

  applyConfig(mqttConfig, widgets) {
    this.widgets = widgets;
    this._closeClient();

    if (!mqttConfig || !mqttConfig.host) {
      this.status = 'unconfigured';
      this.emit('status', this.status);
      return;
    }

    const protocol = mqttConfig.tls ? 'mqtts' : 'mqtt';
    const url = `${protocol}://${mqttConfig.host}:${mqttConfig.port || 1883}`;

    this.status = 'connecting';
    this.emit('status', this.status);

    this.client = mqtt.connect(url, {
      username: mqttConfig.username || undefined,
      password: mqttConfig.password || undefined,
      clientId: mqttConfig.clientId || `pi-dashboard-${Math.random().toString(16).slice(2, 8)}`,
      reconnectPeriod: 5000,
      connectTimeout: 10000,
    });

    this.client.on('connect', () => {
      this.status = 'connected';
      this.emit('status', this.status);
      this._subscribeAll(this.widgets);
    });

    this.client.on('reconnect', () => {
      this.status = 'connecting';
      this.emit('status', this.status);
    });

    this.client.on('close', () => {
      this.status = 'disconnected';
      this.emit('status', this.status);
    });

    this.client.on('error', (err) => {
      this.status = 'error';
      this.emit('status', this.status, err.message);
    });

    this.client.on('message', (topic, payload) => {
      this.emit('value', topic, payload.toString());
    });
  }

  _subscribeAll(widgets) {
    this.subscribed.clear();
    if (!this.client || !widgets) return;
    for (const w of widgets) {
      const topics = [w.topic, w.stateTopic].filter(Boolean);
      for (const t of topics) {
        if (!this.subscribed.has(t)) {
          this.client.subscribe(t, { qos: 0 });
          this.subscribed.add(t);
        }
      }
    }
  }

  // Updates subscriptions in place without dropping the broker connection --
  // used when only widget topics changed, so camera streams and everything
  // else on the page stay untouched.
  resubscribe(widgets) {
    this.widgets = widgets;
    if (!this.client || this.status !== 'connected') return;

    const nextTopics = new Set();
    for (const w of widgets || []) {
      for (const t of [w.topic, w.stateTopic].filter(Boolean)) nextTopics.add(t);
    }

    for (const t of this.subscribed) {
      if (!nextTopics.has(t)) {
        this.client.unsubscribe(t);
        this.subscribed.delete(t);
      }
    }
    for (const t of nextTopics) {
      if (!this.subscribed.has(t)) {
        this.client.subscribe(t, { qos: 0 });
        this.subscribed.add(t);
      }
    }
  }

  publish(topic, payload) {
    if (!this.client || this.status !== 'connected') return false;
    this.client.publish(topic, String(payload));
    return true;
  }

  _closeClient() {
    if (this.client) {
      this.client.removeAllListeners();
      this.client.end(true);
      this.client = null;
    }
  }
}

module.exports = MqttBridge;
