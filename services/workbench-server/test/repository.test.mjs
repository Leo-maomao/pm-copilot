import assert from 'node:assert/strict';
import test from 'node:test';
import { readPublicRepository } from '../dist/repository.js';

const api = 'https://api.github.com/repos/sample/story';
const sha = (digit) => digit.repeat(40);
const entry = (path, digit, source, mode = '100644') => ({
  path,
  sha: sha(digit),
  size: Buffer.byteLength(source),
  mode,
  type: 'blob',
});

function stubFetch(callback) {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(init.redirect, 'error');
    assert.equal(init.signal.aborted, false);
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(new Headers(init.headers).has('authorization'), false);
    seen.push(url);
    return callback(url);
  };
  return {
    seen,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

test('only an ordinary GitHub repository URL is eligible', async () => {
  const mock = stubFetch(() => {
    throw new Error('network not expected');
  });
  try {
    for (const url of [
      'https://github.com.evil.invalid/sample/story',
      'https://sample@github.com/sample/story',
      'https://github.com/sample/story?access_token=something',
      'http://github.com/sample/story',
      'https://github.com/sample/story/tree/main',
      'https://github.com/sample/story%2F../private',
      'git@github.com:sample/story.git',
    ])
      assert.equal(await readPublicRepository(url), undefined);
    assert.deepEqual(mock.seen, []);
  } finally {
    mock.restore();
  }
});

test('public repository digest requests only approved blob hashes and redacts secrets', async () => {
  const files = {
    1: 'Details about simulated checkout.\nAPI_KEY = "fake-must-not-leak"',
    2: 'export default function Page() { return "Browse orders"; }',
    3: 'not a safe path',
    4: 'an invalid symlink',
    5: 'ghp_somesamplefakeverylongsecretabcdefghijklmnopqrstuvwxyz',
  };
  const mock = stubFetch((url) => {
    if (url === api)
      return Response.json({ private: false, default_branch: 'release/main' });
    if (url === `${api}/git/trees/release%2Fmain?recursive=1`) {
      return Response.json({
        tree: [
          entry('README.md', '1', files[1]),
          entry('src/pages/history.tsx', '2', files[2]),
          entry('src/keys/pages/index.tsx', '3', files[3]),
          entry('src/page.tsx', '4', files[4], '120000'),
          entry('docs/architecture.md', '5', files[5]),
        ],
      });
    }
    const hex = url.split('/').at(-1);
    const source = files[hex[0]];
    return Response.json({
      encoding: 'base64',
      size: Buffer.byteLength(source),
      content: Buffer.from(source).toString('base64'),
    });
  });
  try {
    const result = await readPublicRepository(
      'https://github.com/sample/story.git',
    );
    assert.match(result, /Details about simulated checkout/);
    assert.match(result, /Browse orders/);
    assert.match(result, /已略去疑似凭据的一行/);
    assert.doesNotMatch(
      result,
      /fake-must-not-leak|ghp_|src\/keys|src\/page\.tsx/,
    );
    assert.deepEqual(mock.seen, [
      api,
      `${api}/git/trees/release%2Fmain?recursive=1`,
      `${api}/git/blobs/${sha('1')}`,
      `${api}/git/blobs/${sha('5')}`,
      `${api}/git/blobs/${sha('2')}`,
    ]);
  } finally {
    mock.restore();
  }
});

test('private repositories and oversized tree responses stop at the boundary', async () => {
  let shouldBePublic = false;
  const mock = stubFetch((url) => {
    if (url === api)
      return Response.json({
        private: !shouldBePublic,
        default_branch: 'main',
      });
    return new Response('{}', {
      headers: {
        'content-length': String(2 * 1024 * 1024),
        'content-type': 'application/json',
      },
    });
  });
  try {
    assert.equal(
      await readPublicRepository('https://github.com/sample/story'),
      undefined,
    );
    assert.deepEqual(mock.seen, [api]);
    shouldBePublic = true;
    assert.equal(
      await readPublicRepository('https://github.com/sample/story'),
      undefined,
    );
    assert.deepEqual(mock.seen, [
      api,
      api,
      `${api}/git/trees/main?recursive=1`,
    ]);
  } finally {
    mock.restore();
  }
});
