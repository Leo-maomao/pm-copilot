import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type {
  ModelEffortOption,
  ModelOption,
} from '@pm-copilot/workbench-domain';

const effortCatalog: Record<string, ModelEffortOption> = {
  none: {
    id: 'none',
    label: '无',
    description: '不启用扩展推理，优先响应速度。',
  },
  low: {
    id: 'low',
    label: '低',
    description: '快速响应，使用较轻量的推理。',
  },
  medium: {
    id: 'medium',
    label: '中',
    description: '平衡响应速度与推理深度。',
  },
  high: {
    id: 'high',
    label: '高',
    description: '为复杂问题提供更深入的推理。',
  },
  xhigh: {
    id: 'xhigh',
    label: '极高',
    description: '为复杂问题提供额外推理深度。',
  },
  max: {
    id: 'max',
    label: '最高',
    description: '为最难的问题使用最大推理深度。',
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    description: '最大推理深度，并允许自动任务委派。',
  },
};

function efforts(ids: string[]): ModelEffortOption[] {
  return ids.map((id) => {
    const option = effortCatalog[id];
    if (!option) throw new Error(`未定义推理强度：${id}`);
    return option;
  });
}

/**
 * The model catalog is a per-machine setting, not source: which models an
 * account can reach differs for everyone. It is read from
 * `PM_WORKBENCH_MODEL_CATALOG` or `~/.config/pm-copilot/workbench-models.json`
 * as `{ "models": [{ "id", "label", "description", "defaultEffort",
 * "efforts": ["low", ...], "supportsImages" }] }`.
 */
const catalogPath = () =>
  process.env.PM_WORKBENCH_MODEL_CATALOG?.trim() ||
  join(homedir(), '.config', 'pm-copilot', 'workbench-models.json');

let cached: { path: string; catalog: Record<string, ModelOption> } | undefined;

function catalog(): Record<string, ModelOption> {
  const path = catalogPath();
  if (cached?.path === path) return cached.catalog;
  const empty: Record<string, ModelOption> = {};
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    const models = (raw as { models?: unknown })?.models;
    if (!Array.isArray(models)) throw new Error('models 不是数组');
    for (const entry of models) {
      const item = entry as Record<string, unknown>;
      if (typeof item.id !== 'string' || !item.id.trim()) continue;
      const effortIds = Array.isArray(item.efforts)
        ? item.efforts.filter(
            (value): value is string => typeof value === 'string',
          )
        : [];
      const supported = effortIds.filter((id) => id in effortCatalog);
      const defaultEffort =
        typeof item.defaultEffort === 'string' &&
        supported.includes(item.defaultEffort)
          ? item.defaultEffort
          : (supported[0] ?? 'medium');
      empty[item.id] = {
        id: item.id,
        label:
          typeof item.label === 'string' && item.label.trim()
            ? item.label
            : item.id,
        description:
          typeof item.description === 'string' ? item.description : '',
        defaultEffort,
        efforts: efforts(
          supported.length ? supported : ['low', 'medium', 'high'],
        ),
        supportsImages: item.supportsImages !== false,
      };
    }
  } catch {
    // No catalog configured: callers fall back to generic metadata.
  }
  cached = { path, catalog: empty };
  return empty;
}

export function modelOption(id: string): ModelOption | undefined {
  return catalog()[id];
}

export function fallbackModelOption(id: string): ModelOption {
  return {
    id,
    label: id,
    description: '',
    defaultEffort: 'medium',
    efforts: efforts(['low', 'medium', 'high']),
    supportsImages: true,
  };
}
