export const CLOUD_PROVIDER_IDS = ['openai', 'anthropic', 'gemini', 'openrouter', 'deepseek', 'groq', 'custom'] as const
export type CloudProviderId = (typeof CLOUD_PROVIDER_IDS)[number]

export interface CloudProviderPreset {
  id: CloudProviderId
  label: string
  protocol: 'openai' | 'anthropic'
  defaultUrl: string
  defaultModel: string
  placeholderModel: string
  keyPlaceholder: string
  docsUrl: string
  note: string
}

export const CLOUD_PROVIDERS: readonly CloudProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    placeholderModel: 'e.g. gpt-4o-mini, gpt-4.1-mini, gpt-4.1',
    keyPlaceholder: 'sk-…',
    docsUrl: 'https://platform.openai.com/api-keys',
    note: 'Official OpenAI API. Uses /v1/chat/completions.'
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    protocol: 'anthropic',
    defaultUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    placeholderModel: 'e.g. claude-sonnet-4-20250514, claude-3-5-haiku-latest',
    keyPlaceholder: 'sk-ant-…',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    note: 'Uses Anthropic’s native /v1/messages API with x-api-key.'
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'openai',
    defaultUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    placeholderModel: 'e.g. gemini-2.5-flash, gemini-2.5-pro',
    keyPlaceholder: 'AIza…',
    docsUrl: 'https://aistudio.google.com/apikey',
    note: 'Uses Google’s OpenAI-compatible Gemini endpoint.'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    defaultUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    placeholderModel: 'e.g. openai/gpt-4o-mini, anthropic/claude-3.5-sonnet',
    keyPlaceholder: 'sk-or-…',
    docsUrl: 'https://openrouter.ai/keys',
    note: 'Single key across OpenAI, Claude, Gemini, DeepSeek, and open models.'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    defaultUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    placeholderModel: 'e.g. deepseek-chat, deepseek-reasoner',
    keyPlaceholder: 'sk-…',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    note: 'Official DeepSeek OpenAI-compatible API.'
  },
  {
    id: 'groq',
    label: 'Groq',
    protocol: 'openai',
    defaultUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    placeholderModel: 'e.g. llama-3.3-70b-versatile, gemma2-9b-it',
    keyPlaceholder: 'gsk_…',
    docsUrl: 'https://console.groq.com/keys',
    note: 'Very fast OpenAI-compatible inference for open models.'
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    protocol: 'openai',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: '',
    placeholderModel: 'Enter exact model ID (or Test connection to load list)',
    keyPlaceholder: 'sk-…',
    docsUrl: '',
    note: 'Works with gateways like OneAPI / NewAPI, Together, Fireworks, and proxies. Dashboard URLs ending in /keys normalize to /v1.'
  }
] as const

export function getCloudPreset(id: CloudProviderId): CloudProviderPreset {
  return CLOUD_PROVIDERS.find((p) => p.id === id) ?? CLOUD_PROVIDERS[CLOUD_PROVIDERS.length - 1]
}
