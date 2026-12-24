export type AiModelCatalogModel = {
  id: string;
  alias?: string;
  primary?: boolean;
  timeoutMs?: number;
  autoTimeoutMs?: number;
  singleTimeoutMs?: number;
  // The model reliably supports streamed function calling, so it can emit editor
  // operations directly. Models without it produce a whole draft that is diffed.
  toolCalling?: boolean;
};

export type AiProviderApi = 'openai-completions' | 'google-generate-content';

export type AiModelCatalogProvider = {
  id: string;
  alias?: string;
  api?: AiProviderApi;
  baseUrl?: string;
  baseUrlEnv?: string;
  apiKeyEnv: string;
  headers?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  autoTimeoutMs?: number;
  singleTimeoutMs?: number;
  models: readonly AiModelCatalogModel[];
};

export type AiModelCatalog = readonly AiModelCatalogProvider[];

export const aiModelCatalog = [
  {
    id: 'magpie',
    alias: 'AI 网关',
    api: 'openai-completions',
    baseUrlEnv: 'WENJUAN_AI_MAGPIE_BASE_URL',
    apiKeyEnv: 'WENJUAN_AI_MAGPIE_API_KEY',
    models: [
      { id: 'group/wenjuan-free', alias: 'Wenjuan AI', primary: true, toolCalling: true }
    ]
  }
] as const satisfies AiModelCatalog;
