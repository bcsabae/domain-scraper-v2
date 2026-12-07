import type { JsonSchema } from './jsonSchema';

export const UNREMOVABLE_WORKSPACE_SETTINGS: readonly string[] = ['packs'];

export const workspaceSettingsSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    recrawl_after_days: { type: ['integer', 'null'], minimum: 1, maximum: 9999 },
    ingest_per_minute: { type: ['integer', 'null'], minimum: 1, maximum: 99999 },
    ingest_campaign_id: { type: ['string', 'null'], pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' },
    packs: { type: 'object', additionalProperties: { type: 'integer', minimum: 1 } },
  },
};
