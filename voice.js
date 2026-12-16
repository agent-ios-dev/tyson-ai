function friendlyError(error) {
  if (error.name === "NotAllowedError") return "Разреши доступ к микрофону в браузере.";
  if (error.name === "NotFoundError") return "Микрофон не найден.";
  if (error.name === "NotReadableError") return "Микрофон сейчас недоступен.";
  return error.message || "Голосовой чат недоступен.";
}

export class TysonVoice {
  constructor({ endpoint, update, caption }) {
    this.endpoint = endpoint;
    this.update = update;
    this.caption = caption;
    this.awaiting = false;
    this.closed = false;
  }

  async start() {
    this.update("Подключается…", "thinking");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
        throw new Error("Для голосового чата нужен HTTPS и браузер с доступом к микрофону.");
      }
      this.context = new AudioContext();
      await this.context.resume();
      if (this.closed) return;

      const health = await fetch(this.endpoint("health"), { signal: AbortSignal.timeout(6000) })
        .then(response => response.ok ? response.json() : null)
        .catch(() => null);
      if (this.closed) return;
      if (!health?.ready) throw new Error("Голосовой сервер пока недоступен.");

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (this.closed) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      await this.context.audioWorklet.addModule(new URL("./pcm-worklet.js", import.meta.url));
      if (this.closed) return;

      const url = this.endpoint("live");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      this.socket = new WebSocket(url);
      this.socket.binaryType = "arraybuffer";
      this.connectionTimer = setTimeout(() => this.fail("Тайсон не успел подключиться."), 12000);
      this.socket.addEventListener("message", event => this.receive(event.data));
      this.socket.addEventListener("close", event => {
        if (event.code === 4000) this.fail("Разговор завершён. Можно начать новый.");
        else this.fail("Связь с голосовым сервером прервалась.");
      });
    } catch (error) {
      this.fail(friendlyError(error));
    }
  }

  connectMicrophone() {
    clearTimeout(this.connectionTimer);
    this.input = this.context.createMediaStreamSource(this.stream);
    this.worklet = new AudioWorkletNode(this.context, "tyson-pcm");
    // Keep the worklet in the running graph without monitoring the microphone.
    const silent = this.context.createGain();
    silent.gain.value = 0;
    this.input.connect(this.worklet).connect(silent).connect(this.context.destination);
    this.worklet.port.onmessage = event => {
      if (!this.awaiting && !this.source && this.socket.readyState === WebSocket.OPEN && this.socket.bufferedAmount < 250000) {
        this.socket.send(event.data);
      }
    };
    for (const track of this.stream.getAudioTracks()) {
      track.addEventListener("ended", () => this.fail("Доступ к микрофону прерван."), { once: true });
    }
    this.update("Слушает", "listening");
  }

  receive(data) {
    if (this.closed) return;
    try {
      if (data instanceof ArrayBuffer) {
        this.play(data).catch(() => this.fail("Не удалось воспроизвести ответ Тайсона."));
        return;
      }
      const message = JSON.parse(data);
      if (message.type === "ready") this.connectMicrophone();
      if (message.type === "thinking") {
        this.awaiting = true;
        this.update("Думает", "thinking");
      }
      if (message.type === "caption") this.caption(message.text);
      if (message.type === "turn-end" && this.awaiting !== "decoding") this.listen();
      if (message.type === "error") this.fail(message.text);
    } catch {
      this.fail("Не удалось воспроизвести ответ Тайсона.");
    }
  }

  listen() {
    this.awaiting = false;
    if (!this.closed && !this.source) this.update("Слушает", "listening");
  }

  async play(bytes) {
    this.awaiting = "decoding";
    const buffer = await this.context.decodeAudioData(bytes);
    if (this.closed) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => {
      source.disconnect();
      this.source = undefined;
      this.listen();
    };
    this.source = source;
    this.awaiting = false;
    this.update("Говорит", "speaking");
    source.start();
  }

  fail(message) {
    if (this.closed) return;
    this.stop();
    this.update(message, "idle", true);
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.connectionTimer);
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = undefined;
    }
    this.worklet?.port.close();
    this.stream?.getTracks().forEach(track => track.stop());
    this.socket?.close();
    if (this.context && this.context.state !== "closed") this.context.close().catch(() => {});
  }
}
