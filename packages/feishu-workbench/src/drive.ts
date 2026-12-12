import type { Feishu } from './legacy/feishu.js';

type Json = Record<string, unknown>;

function object(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function id(value: unknown, label: string): string {
  const result = text(value);
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(result))
    throw new Error(`飞书未返回有效的${label}`);
  return result;
}

function metaUrl(value: unknown, token: string): string {
  const item = array(value)
    .map(object)
    .find((entry) => entry.doc_token === token);
  if (!item) return '';
  const url = text(item.url);
  if (!url.startsWith('https://')) return '';
  return url;
}

export async function createFolder(
  client: Feishu,
  name: string,
  parentToken?: string,
): Promise<string> {
  const parent = parentToken?.trim() || (await rootFolderToken(client));
  const data = await client.json('drive/v1/files/create_folder', {}, 'POST', {
    name: name.slice(0, 100),
    folder_token: parent,
  });
  return id(data.token, '云盘文件夹 token');
}

export async function rootFolderToken(client: Feishu): Promise<string> {
  const data = await client.json('drive/explorer/v2/root_folder/meta');
  return id(data.token, '云盘根目录 token');
}

export async function uploadFile(
  client: Feishu,
  input: {
    name: string;
    bytes: Buffer;
    mime: string;
    folderToken: string;
  },
): Promise<{ token: string; url: string }> {
  const form = new FormData();
  form.set('file_name', input.name);
  form.set('parent_type', 'explorer');
  form.set('parent_node', input.folderToken);
  form.set('size', String(input.bytes.length));
  form.set(
    'file',
    new Blob([new Uint8Array(input.bytes)], { type: input.mime }),
    input.name,
  );
  const data = await client.json('drive/v1/files/upload_all', {}, 'POST', form);
  const token = id(data.file_token, '云盘文件 token');
  return { token, url: await fileUrl(client, token) };
}

export async function fileUrl(client: Feishu, token: string): Promise<string> {
  const data = await client.json('drive/v1/metas/batch_query', {}, 'POST', {
    request_docs: [{ doc_token: token, doc_type: 'file' }],
    with_url: true,
  });
  const url = metaUrl(data.metas, token);
  if (!url) throw new Error('飞书未返回云盘文件链接');
  return url;
}

function pngSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 24) return undefined;
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    return undefined;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width && height ? { width, height } : undefined;
}

function gifSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 10) return undefined;
  const signature = bytes.toString('ascii', 0, 6);
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return undefined;
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  return width && height ? { width, height } : undefined;
}

function jpegSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8)
    return undefined;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === undefined) return undefined;
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2) return undefined;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      return width && height ? { width, height } : undefined;
    }
    offset += 2 + length;
  }
  return undefined;
}

function webpSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 30) return undefined;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') return undefined;
  if (bytes.toString('ascii', 8, 12) !== 'WEBP') return undefined;
  const kind = bytes.toString('ascii', 12, 16);
  if (kind === 'VP8X') {
    const width = 1 + bytes.readUIntLE(24, 3);
    const height = 1 + bytes.readUIntLE(27, 3);
    return width && height ? { width, height } : undefined;
  }
  if (kind === 'VP8 ') {
    const width = bytes.readUInt16LE(26) & 0x3fff;
    const height = bytes.readUInt16LE(28) & 0x3fff;
    return width && height ? { width, height } : undefined;
  }
  if (kind === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width && height ? { width, height } : undefined;
  }
  return undefined;
}

/** 读取常见图片格式的像素尺寸；识别不了时返回 undefined，由调用方用默认比例。 */
export function imageDimensions(
  bytes: Buffer,
): { width: number; height: number } | undefined {
  return pngSize(bytes) ?? jpegSize(bytes) ?? gifSize(bytes) ?? webpSize(bytes);
}

export async function documentUrl(
  client: Feishu,
  documentId: string,
): Promise<string> {
  const data = await client.json('drive/v1/metas/batch_query', {}, 'POST', {
    request_docs: [{ doc_token: documentId, doc_type: 'docx' }],
    with_url: true,
  });
  const url = metaUrl(data.metas, documentId);
  if (!url) throw new Error('飞书未返回文档链接');
  return url;
}

export async function createDocument(
  client: Feishu,
  title: string,
  folderToken?: string,
): Promise<{ documentId: string; url: string }> {
  const data = await client.json('docx/v1/documents', {}, 'POST', {
    title: title.slice(0, 180),
    ...(folderToken ? { folder_token: folderToken } : {}),
  });
  const documentId = id(
    object(data.document).document_id,
    '飞书文档 document_id',
  );
  return { documentId, url: await documentUrl(client, documentId) };
}

export async function uploadDocxImage(
  client: Feishu,
  blockId: string,
  input: { name: string; bytes: Buffer; mime: string },
): Promise<string> {
  const form = new FormData();
  form.set('file_name', input.name);
  form.set('parent_type', 'docx_image');
  form.set('parent_node', blockId);
  form.set('size', String(input.bytes.length));
  form.set(
    'file',
    new Blob([new Uint8Array(input.bytes)], { type: input.mime }),
    input.name,
  );
  const data = await client.json(
    'drive/v1/medias/upload_all',
    {},
    'POST',
    form,
  );
  return id(data.file_token, '飞书图片 token');
}

export async function shareTenantReadOnly(
  client: Feishu,
  documentId: string,
): Promise<void> {
  const path = `drive/v2/permissions/${documentId}/public`;
  await client.json(path, { type: 'docx' }, 'PATCH', {
    external_access_entity: 'closed',
    link_share_entity: 'tenant_readable',
  });
  const data = await client.json(path, { type: 'docx' });
  const publicPermission = object(data.permission_public);
  if (
    publicPermission.external_access_entity !== 'closed' ||
    publicPermission.link_share_entity !== 'tenant_readable'
  )
    throw new Error('飞书未确认文档已设置为组织内只读');
}
