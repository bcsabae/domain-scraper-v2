import type { JsonSchema } from './jsonSchema';

export const ENRICHER_KINDS = ['registry', 'ai_prompt', 'maps'] as const;
export const ENRICHER_TRIGGERS = ['manual', 'after_crawl', 'on_create', 'schedule'] as const;
export const AI_PROVIDERS = ['anthropic_claude', 'openai_compatible_llm'] as const;
export const MAPS_PROVIDERS = ['serpapi_maps'] as const;

const texts: JsonSchema = { type: 'array', items: { type: 'string', minLength: 1 } };

const aiConfig: JsonSchema = {
  required: ['model', 'system_prompt', 'user_template', 'response_schema'],
  properties: {
    model: { type: 'string', minLength: 1 },
    system_prompt: { type: 'string', minLength: 1 },
    user_template: { type: 'string', minLength: 1 },
    inputs: texts,
    images: texts,
    response_schema: { type: 'object' },
    effort: { enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
    max_tokens: { type: 'integer', minimum: 1, maximum: 128000 },
    fallbacks: { type: 'boolean' },
  },
};

const mapsConfig: JsonSchema = {
  properties: {
    max_results: { type: 'integer', minimum: 1, maximum: 120 },
    zoom: { type: 'integer', minimum: 3, maximum: 21 },
    hl: { type: 'string', minLength: 1 },
    country: { type: 'string', pattern: '^[A-Z]{2}$' },
  },
};

export const enricherConfigSchema: JsonSchema = {
  type: 'object',
  required: ['provider'],
  properties: { provider: { type: 'string', minLength: 1 } },
  allOf: [
    { if: { properties: { provider: { enum: [...AI_PROVIDERS] } } }, then: aiConfig },
    { if: { properties: { provider: { enum: [...MAPS_PROVIDERS] } } }, then: mapsConfig },
  ],
};

export const enricherWritesSchema: JsonSchema = {
  type: 'array',
  uniqueItems: true,
  items: { type: 'string', pattern: '^[a-z][a-z0-9_]*$' },
};
