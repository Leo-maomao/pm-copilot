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
