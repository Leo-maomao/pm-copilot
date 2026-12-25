import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runAgent, runtimeAvailable, runtimeModels } from '../dist/runtime.js';

const model = 'fixture-alpha';
const binary = process.env.PM_WORKBENCH_CODEX_BIN || 'codex';
const supportedCodex =
  spawnSync(binary, ['--version'], {
    encoding: 'utf8',
    timeout: 2000,
  }).stdout?.trim() === 'codex-cli 0.146.0';
const sampleImage = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQabkLAAIlAXYJm2d8AAAAAElFTkSuQmCC',
  'base64',
);
const initialMessage = '合成数据：初次消息';
const steerMessage = '合成数据：调整优先级';
const nextMessage = '合成数据：下一轮消息';
const abortMessage = '合成数据：中止请求';
const fixtureReply = '这是测试回复。';

const envKeys = [
  'PM_WORKBENCH_CODEX_ENABLED',
  'PM_WORKBENCH_CODEX_HOME',
  'PM_WORKBENCH_CODEX_BIN',
  'PM_WORKBENCH_AI_MODELS',
  'PM_WORKBENCH_AI_MODEL',
  'PM_WORKBENCH_AI_BASE_URL',
  'PM_WORKBENCH_AI_API_KEY',
];

function patchEnvironment(updates) {
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, updates);
  return () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function respond(res, n) {
  const id = `msg_fixture_${n}`;
  const initial = {
    id,
    type: 'message',
    status: 'in_progress',
    role: 'assistant',
    content: [],
    phase: 'final_answer',
  };
  const content = { type: 'output_text', text: fixtureReply, annotations: [] };
  const final = { ...initial, status: 'completed', content: [content] };
  const response = {
    id: `resp_fixture_${n}`,
    object: 'response',
    created_at: 0,
    status: 'in_progress',
    model,
    output: [],
  };
  const completed = {
    ...response,
    status: 'completed',
    output: [final],
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
  };
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const emit = (type, payload) =>
    res.write(
      `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`,
    );
  emit('response.created', { response });
  emit('response.output_item.added', { output_index: 0, item: initial });
  emit('response.content_part.added', {
    item_id: id,
    output_index: 0,
    content_index: 0,
    part: { ...content, text: '' },
  });
  emit('response.output_text.delta', {
    item_id: id,
    output_index: 0,
    content_index: 0,
    delta: fixtureReply,
  });
  emit('response.output_text.done', {
    item_id: id,
    output_index: 0,
    content_index: 0,
    text: fixtureReply,
  });
  emit('response.content_part.done', {
    item_id: id,
    output_index: 0,
    content_index: 0,
    part: content,
  });
  emit('response.output_item.done', { output_index: 0, item: final });
  emit('response.completed', { response: completed });
  res.end();
}

test('Codex runtime is opt-in and requires a secure explicit provider', () => {
  const restore = patchEnvironment({
    PM_WORKBENCH_CODEX_ENABLED: '0',
    PM_WORKBENCH_AI_MODEL: model,
    PM_WORKBENCH_AI_API_KEY: 'synthetic-only',
  });
  try {
    assert.equal(runtimeAvailable(), false);
    process.env.PM_WORKBENCH_CODEX_ENABLED = '1';
    for (const invalid of [
      'http://example.invalid/v1',
      'https://example.invalid/v1?token=unsafe',
      'https://demo@example.invalid/v1',
    ]) {
      process.env.PM_WORKBENCH_AI_BASE_URL = invalid;
      assert.equal(runtimeAvailable(), false);
    }
  } finally {
    restore();
  }
});

test('model metadata exposes only the validated configured allowlist', async () => {
  const restore = patchEnvironment({
    PM_WORKBENCH_CODEX_ENABLED: '1',
    PM_WORKBENCH_CODEX_BIN: process.execPath,
    PM_WORKBENCH_AI_MODEL: model,
    PM_WORKBENCH_AI_MODELS: ` fixture-second,${model},fixture-second `,
    PM_WORKBENCH_AI_BASE_URL: 'https://example.invalid/v1',
    PM_WORKBENCH_AI_API_KEY: 'synthetic-only',
  });
  try {
    const resolved = runtimeModels();
    assert.equal(resolved.default, model);
    assert.deepEqual(
      resolved.available.map((item) => item.id),
      [model, 'fixture-second'],
    );
    assert.deepEqual(
      resolved.available[0].efforts.map((item) => item.id),
      ['low', 'medium', 'high'],
    );
    assert.equal(resolved.available[0].defaultEffort, 'medium');
    assert.equal(resolved.available[1].defaultEffort, 'medium');
    assert.deepEqual(
      resolved.available[1].efforts.map((item) => item.id),
      ['low', 'medium', 'high'],
    );
    await assert.rejects(
      runAgent({
        model: 'unconfigured-model',
        prompt: 'test',
        cwd: '/unused',
        signal: new AbortController().signal,
      }),
      /所选模型不可用/,
    );
    process.env.PM_WORKBENCH_AI_MODELS = 'valid,invalid model';
    assert.equal(runtimeModels(), undefined);
    assert.equal(runtimeAvailable(), false);
    process.env.PM_WORKBENCH_AI_MODELS = 'valid,';
    assert.equal(runtimeModels(), undefined);
    process.env.PM_WORKBENCH_AI_MODELS = '';
    assert.deepEqual(
      runtimeModels().available.map((item) => item.id),
      [model],
    );
  } finally {
    restore();
  }
});

test('pinned app-server streams, steers, resumes and cancels with zero model tools', {
  skip: !supportedCodex && 'Codex CLI 0.146.0 is not installed',
  timeout: 20000,
}, async () => {
  const home = await mkdtemp(join(tmpdir(), 'pm-workbench-codex-home-'));
  const cwd = await mkdtemp(join(tmpdir(), 'pm-workbench-codex-cwd-'));
  const records = [];
  const firstGate = Promise.withResolvers();
  const firstRequested = Promise.withResolvers();
  const abortRequested = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    try {
      const body = JSON.parse(
        Buffer.concat(await Array.fromAsync(req)).toString('utf8'),
      );
      const content = body.input?.flatMap((item) => item.content ?? []) ?? [];
      records.push({
        url: req.url,
        model: body.model,
        reasoning: body.reasoning,
        authenticated: req.headers.authorization === 'Bearer synthetic-only',
        tools: body.tools,
        content,
      });
      if (content.some((item) => item.text === abortMessage)) {
        abortRequested.resolve();
        return;
      }
      if (records.length === 1) {
        firstRequested.resolve();
        await firstGate.promise;
      }
      respond(res, records.length);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const restore = patchEnvironment({
    PM_WORKBENCH_CODEX_ENABLED: '1',
    PM_WORKBENCH_CODEX_HOME: home,
    PM_WORKBENCH_AI_MODEL: model,
    PM_WORKBENCH_AI_MODELS: 'fixture-second',
    PM_WORKBENCH_AI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
    PM_WORKBENCH_AI_API_KEY: 'synthetic-only',
  });
  try {
    const imagePath = join(cwd, 'example.png');
    await writeFile(imagePath, sampleImage);
    const imageLink = join(cwd, 'linked.png');
    await symlink(imagePath, imageLink);
    const signal = new AbortController().signal;
    await assert.rejects(
      runAgent({
        prompt: initialMessage,
        cwd,
        imagePaths: [imageLink],
        signal,
      }),
      /当前运行目录内/,
    );
    assert.equal(records.length, 0);
    await assert.rejects(
      runAgent({
        prompt: initialMessage,
        effort: 'unconfigured-effort',
        cwd,
        signal,
      }),
      /所选推理强度不可用/,
    );
    assert.equal(records.length, 0);

    let sessionId;
    const steering = Promise.withResolvers();
    const deltas = [];
    const first = runAgent({
      prompt: initialMessage,
      effort: 'high',
      cwd,
      imagePaths: [imagePath, imagePath],
      signal,
      onSession: (id) => {
        sessionId = id;
      },
      onText: (delta) => deltas.push(delta),
      onSteer: (handler) => steering.resolve(handler),
    });
    // Surface a session failure instead of waiting for a request that will never come.
    await Promise.race([firstRequested.promise, first]);
    const steer = await steering.promise;
    await steer(steerMessage);
    firstGate.resolve();
    assert.equal(await first, fixtureReply);
    assert.equal(records[0].reasoning?.effort, 'high');
    assert.ok(deltas.some((delta) => delta.includes(fixtureReply)));
    assert.ok(sessionId);
    const images = records[0].content.filter(
      (item) =>
        item.type === 'input_image' &&
        item.image_url.startsWith('data:image/png;base64,'),
    );
    assert.equal(images.length, 2);
    assert.ok(
      records.some((record) =>
        record.content.some((item) => item.text === steerMessage),
      ),
    );

    let resumedId;
    assert.equal(
      await runAgent({
        sessionId,
        model: 'fixture-second',
        prompt: nextMessage,
        cwd,
        signal,
        onSession: (id) => {
          resumedId = id;
        },
      }),
      fixtureReply,
    );
    assert.equal(resumedId, sessionId);
    assert.equal(records[0].model, model);
    assert.equal(records.at(-1).model, 'fixture-second');
    assert.ok(
      records.at(-1).content.some((item) => item.text === initialMessage),
    );
    await assert.rejects(steer('太迟了'), /已结束/);

    const controller = new AbortController();
    const cancel = runAgent({
      prompt: abortMessage,
      cwd,
      signal: controller.signal,
    });
    await Promise.race([abortRequested.promise, cancel]);
    controller.abort();
    await assert.rejects(cancel, { name: 'AbortError' });

    for (const record of records) {
      assert.equal(record.url, '/v1/responses');
      assert.equal(record.authenticated, true);
      assert.deepEqual(record.tools, []);
      assert.ok(
        !record.content.some((item) => item.text?.includes('synthetic-only')),
      );
      assert.ok(
        !record.content.some(
          (item) => item.text?.includes(cwd) || item.text?.includes(home),
        ),
      );
    }
  } finally {
    firstGate.resolve();
    restore();
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await rm(home, { force: true, recursive: true });
    await rm(cwd, { force: true, recursive: true });
  }
});
