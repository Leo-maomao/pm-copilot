import type { Feishu } from './legacy/feishu.js';
import type { FeishuRecord, TableKey } from './types.js';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function bitableText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value))
    return value
      .map((item) => bitableText(object(item).text ?? item))
      .filter(Boolean)
      .join('');
  const record = object(value);
  // 超链接单元格返回 { link, text }，URL 优先，避免把展示文案当成链接
  if (typeof record.link === 'string') return record.link;
  if (typeof record.text === 'string') return record.text;
  if (typeof record.name === 'string') return record.name;
  return '';
}

export function bitableNumber(value: unknown): number {
  const text = bitableText(value);
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function record(value: unknown): FeishuRecord {
  const item = object(value);
  const recordId = typeof item.record_id === 'string' ? item.record_id : '';
  if (!recordId) throw new Error('飞书多维表格返回了没有 record_id 的记录');
  return { recordId, fields: object(item.fields) };
}

export class Bitable {
  constructor(
    private readonly client: Feishu,
    private readonly appToken: string,
  ) {}

  private path(tableId: string) {
    return `bitable/v1/apps/${this.appToken}/tables/${tableId}/records`;
  }

  async list(tableId: string): Promise<FeishuRecord[]> {
    const output: FeishuRecord[] = [];
    const seen = new Set<string>();
    let pageToken = '';
    for (let page = 0; page < 100; page++) {
      const data = await this.client.json(this.path(tableId), {
        page_size: 500,
        ...(pageToken ? { page_token: pageToken } : {}),
      });
      output.push(...array(data.items).map(record));
      if (data.has_more !== true) return output;
      const next = typeof data.page_token === 'string' ? data.page_token : '';
      if (!next || seen.has(next))
        throw new Error('飞书多维表格分页未完整返回');
      seen.add(next);
      pageToken = next;
    }
    throw new Error('飞书多维表格记录过多，未读取不完整数据');
  }

  /** 按单个字段等值筛选记录，避免为了刷新一篇文档而读取整张表。 */
  async listByField(
    tableId: string,
    fieldName: string,
    value: string,
  ): Promise<FeishuRecord[]> {
    const output: FeishuRecord[] = [];
    const seen = new Set<string>();
    let pageToken = '';
    for (let page = 0; page < 20; page++) {
      const data = await this.client.json(
        `${this.path(tableId)}/search`,
        { page_size: 500, ...(pageToken ? { page_token: pageToken } : {}) },
        'POST',
        {
          filter: {
            conjunction: 'and',
            conditions: [
              { field_name: fieldName, operator: 'is', value: [value] },
            ],
          },
        },
      );
      output.push(...array(data.items).map(record));
      if (data.has_more !== true) return output;
      const next = typeof data.page_token === 'string' ? data.page_token : '';
      if (!next || seen.has(next))
        throw new Error('飞书多维表格筛选分页未完整返回');
      seen.add(next);
      pageToken = next;
    }
    throw new Error('单篇文档的段落索引过多，未读取不完整数据');
  }

  async create(
    tableId: string,
    fields: Record<string, unknown>,
  ): Promise<FeishuRecord> {
    const data = await this.client.json(this.path(tableId), {}, 'POST', {
      fields,
    });
    return record(data.record);
  }

  async update(
    tableId: string,
    recordId: string,
    fields: Record<string, unknown>,
  ): Promise<FeishuRecord> {
    const data = await this.client.json(
      `${this.path(tableId)}/${recordId}`,
      {},
      'PUT',
      { fields },
    );
    return record(data.record);
  }

  async remove(tableId: string, recordId: string): Promise<void> {
    await this.client.json(`${this.path(tableId)}/${recordId}`, {}, 'DELETE');
  }

  /** 批量创建记录（飞书单次上限 500 条），用于段落索引这类成百上千条的写入。 */
  async batchCreate(
    tableId: string,
    rows: Record<string, unknown>[],
  ): Promise<void> {
    for (let index = 0; index < rows.length; index += 500) {
      const batch = rows.slice(index, index + 500);
      await this.client.json(`${this.path(tableId)}/batch_create`, {}, 'POST', {
        records: batch.map((fields) => ({ fields })),
      });
    }
  }

  /** 批量删除记录（飞书单次上限 500 条）。 */
  async batchDelete(tableId: string, recordIds: string[]): Promise<void> {
    for (let index = 0; index < recordIds.length; index += 500) {
      await this.client.json(`${this.path(tableId)}/batch_delete`, {}, 'POST', {
        records: recordIds.slice(index, index + 500),
      });
    }
  }

  async createTable(name: string, fields: string[]): Promise<string> {
    const data = await this.client.json(
      `bitable/v1/apps/${this.appToken}/tables`,
      {},
      'POST',
      {
        table: {
          name,
          default_view_name: '全部',
          fields: fields.map((field_name) => ({ field_name, type: 1 })),
        },
      },
    );
    const id = typeof data.table_id === 'string' ? data.table_id : '';
    if (!id) throw new Error(`创建多维表格数据表失败：${name}`);
    return id;
  }

  async listTables(): Promise<{ tableId: string; name: string }[]> {
    const data = await this.client.json(
      `bitable/v1/apps/${this.appToken}/tables`,
      { page_size: 100 },
    );
    return array(data.items).flatMap((raw) => {
      const item = object(raw);
      const tableId = typeof item.table_id === 'string' ? item.table_id : '';
      const name = typeof item.name === 'string' ? item.name : '';
      return tableId ? [{ tableId, name }] : [];
    });
  }

  /**
   * 在已有数据表里补一个字段（幂等调用方先查重）。
   * 省略 type 时按文本字段创建，保持旧调用方的行为。
   */
  async createField(
    tableId: string,
    name: string,
    options: { type?: number; property?: unknown } = {},
  ): Promise<void> {
    await this.client.json(
      `bitable/v1/apps/${this.appToken}/tables/${tableId}/fields`,
      {},
      'POST',
      {
        field_name: name,
        type: options.type ?? 1,
        ...(options.property ? { property: options.property } : {}),
      },
    );
  }

  /** 修改字段定义：用于把文本字段升级成单选、或给旧字段补类型。 */
  async updateField(
    tableId: string,
    fieldId: string,
    input: { name?: string; type: number; property?: unknown },
  ): Promise<void> {
    await this.client.json(
      `bitable/v1/apps/${this.appToken}/tables/${tableId}/fields/${fieldId}`,
      {},
      'PUT',
      {
        field_name: input.name,
        type: input.type,
        ...(input.property ? { property: input.property } : {}),
      },
    );
  }

  /** 读取字段定义，用于把逻辑字段键解析为实际的界面字段名。 */
  async listFields(
    tableId: string,
  ): Promise<{ fieldId: string; name: string; type: number }[]> {
    const data = await this.client.json(
      `bitable/v1/apps/${this.appToken}/tables/${tableId}/fields`,
      { page_size: 100 },
    );
    return array(data.items).flatMap((raw) => {
      const item = object(raw);
      const fieldId =
        typeof item.field_id === 'string' ? item.field_id : '';
      const name = typeof item.field_name === 'string' ? item.field_name : '';
      const type = typeof item.type === 'number' ? item.type : 1;
      return name ? [{ fieldId, name, type }] : [];
    });
  }
}

export function tableConfigFor(
  tables: Record<TableKey, string>,
  key: TableKey,
): string {
  return tables[key];
}
