import type { PipelineStage, StageKind } from '../pipeline';

export type StagePredicate = (stage: PipelineStage) => boolean;

export interface StageMatch {
  readonly keys?: readonly string[];
  readonly kinds?: readonly StageKind[];
  readonly automatic?: boolean;
}

export type StageFilter = StageMatch | StagePredicate;

export const isTriageStage: StagePredicate = (stage) => stage.isStart || stage.is_automatic;

export const isInProgressStage: StagePredicate = (stage) => stage.kind === 'open' && !stage.isStart && !stage.is_automatic;

function matches(stage: PipelineStage, match: StageMatch): boolean {
  if (match.keys && !match.keys.includes(stage.key ?? '')) return false;
  if (match.kinds && !(match.kinds as readonly string[]).includes(stage.kind)) return false;
  if (match.automatic !== undefined && stage.is_automatic !== match.automatic) return false;
  return true;
}

export function selectStages(stages: readonly PipelineStage[], filter: StageFilter): PipelineStage[] {
  const test: StagePredicate = typeof filter === 'function' ? filter : (stage) => matches(stage, filter);
  return stages.filter(test);
}

export function stageKeys(stages: readonly PipelineStage[]): string[] {
  return stages.flatMap((stage) => (stage.key ? [stage.key] : []));
}

export function sumCounts(counts: Readonly<Record<string, number>>, keys: readonly string[]): number {
  return keys.reduce((total, key) => total + (counts[key] ?? 0), 0);
}
