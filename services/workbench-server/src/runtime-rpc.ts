import type { ChildProcessWithoutNullStreams } from 'node:child_process';

type RecordValue = Record<string, unknown>;
type Pending = {
  resolve: (value: RecordValue) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
};

export function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
}

const MAX_LINE = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT = 12_000;

export class CodexRpc {
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;
  private buffer = '';
  private disconnect: (error: Error) => void = () => {};
  private finished = false;
  readonly disconnected = new Promise<Error>((resolve) => {
    this.disconnect = resolve;
  });
  onNotify: (method: string, params: RecordValue) => void = () => {};

  constructor(private readonly child: ChildProcessWithoutNullStreams) {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.read(chunk));
    // Upstream failures may echo provider credential/URL or project context. Never expose stderr.
    child.stderr.resume();
    child.stdin.on('error', () =>
      this.close(new Error('Codex 运行时连接已断开。')),
    );
    child.on('error', () => this.close(new Error('无法启动 Codex 运行时。')));
    child.on('exit', () => this.close(new Error('Codex 运行时提前退出。')));
  }

  get closed(): boolean {
    return this.finished;
  }

  call(
    method: string,
    params: RecordValue,
    timeoutMs = DEFAULT_TIMEOUT,
  ): Promise<RecordValue> {
    if (this.finished)
      return Promise.reject(new Error('Codex 运行时连接已断开。'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Codex 运行时请求超时。'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      this.write({ id, method, params });
    });
  }

  notify(method: string): void {
    this.write({ method });
  }

  close(error = new Error('Codex 运行时已关闭。')): void {
    if (this.finished) return;
    this.finished = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pending.clear();
    this.child.stdin.end();
    const kill = setTimeout(() => this.child.kill('SIGKILL'), 500);
    kill.unref();
    this.child.once('exit', () => clearTimeout(kill));
    this.disconnect(error);
  }

  private write(message: RecordValue): void {
    if (!this.finished) this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private read(chunk: string): void {
    if (this.finished) return;
    this.buffer += chunk;
    while (true) {
      const end = this.buffer.indexOf('\n');
      if (end < 0) break;
      if (end > MAX_LINE) {
        this.close(new Error('Codex 运行时事件过大，已停止会话。'));
        return;
      }
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      if (!line.trim()) continue;
      try {
        this.receive(asRecord(JSON.parse(line)));
      } catch {
        this.close(new Error('Codex 运行时发出了无效事件。'));
        return;
      }
      if (this.finished) return;
    }
    if (this.buffer.length > MAX_LINE)
      this.close(new Error('Codex 运行时事件过大，已停止会话。'));
  }

  private receive(message: RecordValue): void {
    if (typeof message.method === 'string') {
      if (typeof message.id === 'number' || typeof message.id === 'string') {
        // Deny all inbound server requests, including tool calls, prompts for permission or auth.
        this.write({
          id: message.id,
          error: { code: -32601, message: 'Unsupported by PM Workbench' },
        });
        this.close(new Error('模型运行时请求了未授权的操作，已停止本轮会话。'));
      } else {
        this.onNotify(message.method, asRecord(message.params));
      }
      return;
    }
    if (typeof message.id !== 'number') return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pending.delete(message.id);
    if (message.error) {
      pending.reject(new Error('Codex 拒绝了会话请求，请检查模型配置后重试。'));
    } else {
      pending.resolve(asRecord(message.result));
    }
  }
}
