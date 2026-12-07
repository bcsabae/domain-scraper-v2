import { conditionSchema } from './condition';
import type { JsonSchema } from './jsonSchema';

export const WEBHOOK_EVENTS = [
  'company.created',
  'company.merged',
  'contact.picked',
  'fields.changed',
  'enrollment.created',
  'enrollment.stage_changed',
  'message.drafted',
  'message.sent',
  'message.received',
  'task.due',
  'deal.created',
  'deal.stage_changed',
  'deal.closed',
  'crawl.finished',
  'job.dead',
  'manual',
] as const;

export const webhookFilterSchema: JsonSchema = conditionSchema;

export const webhookOptionsSchema: JsonSchema = { type: 'object' };
