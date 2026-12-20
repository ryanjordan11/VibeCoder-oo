export class AudioStreamPlayer {
  private context: AudioContext;
  private nextStartTime: number = 0;
  private isPlaying: boolean = false;
  private queue: Float32Array[] = [];
  private scheduledSources: AudioBufferSourceNode[] = [];

  constructor(context: AudioContext) {
    this.context = context;
  }

  add16BitPCM(arrayBuffer: ArrayBuffer) {
    const dataView = new DataView(arrayBuffer);
    const float32 = new Float32Array(arrayBuffer.byteLength / 2);
    
    for (let i = 0; i < float32.length; i++) {
      // Convert Int16 to Float32 (-1.0 to 1.0)
      const int16 = dataView.getInt16(i * 2, true); // Little endian
      float32[i] = int16 / 32768.0;
    }

    this.queue.push(float32);
    this.scheduleNext();
  }

  private scheduleNext() {
    if (this.queue.length === 0) return;

    // Ensure we don't schedule too far in the past
    const currentTime = this.context.currentTime;
    if (this.nextStartTime < currentTime) {
      this.nextStartTime = currentTime;
    }

    // Schedule slightly ahead to prevent gaps if we're just starting or fell behind
    // But not too far ahead to keep latency low
    const bufferDelay = 0.05; // 50ms buffer
    if (this.nextStartTime < currentTime + bufferDelay && this.scheduledSources.length === 0) {
        this.nextStartTime = currentTime + bufferDelay;
    }

    while (this.queue.length > 0) {
      const chunk = this.queue.shift()!;
      const buffer = this.context.createBuffer(1, chunk.length, 24000); // Gemini output is 24kHz
      buffer.getChannelData(0).set(chunk);

      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.context.destination);
      
      source.start(this.nextStartTime);
      this.scheduledSources.push(source);

      source.onended = () => {
        const index = this.scheduledSources.indexOf(source);
        if (index > -1) {
          this.scheduledSources.splice(index, 1);
        }
      };

      this.nextStartTime += buffer.duration;
    }
  }

  reset() {
    this.queue = [];
    this.scheduledSources.forEach(source => {
      try { source.stop(); } catch (e) {}
    });
    this.scheduledSources = [];
    this.nextStartTime = 0;
  }
}

export class AudioRecorder {
  private context: AudioContext;
  private processor: ScriptProcessorNode | null = null;
  private stream: MediaStream | null = null;
  private onData: (base64: string) => void;
  private onVolume?: (volume: number) => void;

  constructor(context: AudioContext, onData: (base64: string) => void, onVolume?: (volume: number) => void) {
    this.context = context;
    this.onData = onData;
    this.onVolume = onVolume;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const source = this.context.createMediaStreamSource(this.stream);
    
    // Buffer size 4096 provides a good balance between latency and performance
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    
    source.connect(this.processor);
    this.processor.connect(this.context.destination);

    this.processor.onaudioprocess = (e) => {
      const inputData = e.inputBuffer.getChannelData(0);
      
      // Calculate volume
      if (this.onVolume) {
        let sum = 0;
        for (let i = 0; i < inputData.length; i++) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.sqrt(sum / inputData.length);
        this.onVolume(Math.min(1, rms * 5)); // Boost a bit for visual
      }

      const targetRate = 16000;
      const downsampled = this.downsampleBuffer(inputData, this.context.sampleRate, targetRate);
      const base64 = this.arrayBufferToBase64(downsampled);
      this.onData(base64);
    };
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
  }

  private downsampleBuffer(buffer: Float32Array, sampleRate: number, outSampleRate: number): Int16Array {
    if (outSampleRate === sampleRate) {
      return this.floatTo16BitPCM(buffer);
    }
    
    const sampleRateRatio = sampleRate / outSampleRate;
    const newLength = Math.round(buffer.length / sampleRateRatio);
    const result = new Int16Array(newLength);
    
    let offsetResult = 0;
    let offsetBuffer = 0;
    
    while (offsetResult < result.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);
      
      // Simple linear interpolation or averaging could go here, but for speech 
      // nearest neighbor or simple averaging is often "good enough" for 16k input
      // Let's do a simple accumulation for anti-aliasing
      let accum = 0, count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
        accum += buffer[i];
        count++;
      }
      
      const val = count > 0 ? accum / count : 0;
      
      // Clamp and convert
      const s = Math.max(-1, Math.min(1, val));
      result[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    
    return result;
  }

  private floatTo16BitPCM(input: Float32Array): Int16Array {
    const output = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      output[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return output;
  }

  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
}
