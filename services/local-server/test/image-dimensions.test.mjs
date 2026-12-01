import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  parseImageDimensions,
  readImageDimensions,
} from '../dist/image-dimensions.js';

function pngHeader(width, height) {
  const bytes = Buffer.from(
    '89504e470d0a1a0a0000000d494844520000000000000000',
    'hex',
  );
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

test('parses common screenshot size hints and ignores malformed headers', () => {
  assert.deepEqual(parseImageDimensions(pngHeader(320, 200), '.png'), {
    width: 320,
    height: 200,
  });
  // JPEG has an optional APP1 segment before the start-of-frame dimensions.
  const jpeg = Buffer.from(
    'ffd8ffe1002245786966000049492a0008000000010012010300010000000600000000000000ffc0000b0800c8014001011100',
    'hex',
  );
  assert.deepEqual(parseImageDimensions(jpeg, '.jpg'), {
    width: 200,
    height: 320,
  });
  const webp = Buffer.from(
    '524946461600000057454250565038580a000000000000003f0100c70000',
    'hex',
  );
  assert.deepEqual(parseImageDimensions(webp, '.webp'), {
    width: 320,
    height: 200,
  });
  assert.equal(parseImageDimensions(webp.subarray(0, 25), '.webp'), undefined);
  assert.equal(parseImageDimensions(pngHeader(0, 200), '.png'), undefined);
  assert.equal(
    parseImageDimensions(Buffer.from('not a JPEG'), '.jpeg'),
    undefined,
  );
});

test('refreshes same-path replacement dimensions and refuses symlink escapes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-image-size-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'requirement');
  await mkdir(directory);
  const filename = join(directory, 'screen.png');
  await writeFile(filename, pngHeader(320, 200));
  const read = async () =>
    readImageDimensions(directory, filename, await stat(filename));
  assert.deepEqual(await read(), { width: 320, height: 200 });
  assert.deepEqual(await read(), { width: 320, height: 200 });
  const replacement = join(directory, 'replacement.png');
  await writeFile(replacement, pngHeader(480, 240));
  await rename(replacement, filename);
  assert.deepEqual(await read(), { width: 480, height: 240 });
  const outside = join(root, 'outside.png');
  await writeFile(outside, pngHeader(300, 300));
  await rm(filename);
  await symlink(outside, filename);
  assert.equal(await read(), undefined);
});
