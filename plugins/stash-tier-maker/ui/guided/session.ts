import { gaps, refine } from './position';
import { narrow, type Opponent, type Pick, type Search, type Suggestion } from './search';

export type Step = {
  picks: Pick[];
  question?: Opponent;
  result?: Suggestion;
  slot?: number;
  manual?: boolean;
  dropped?: boolean;
};

export function compare(search: Search, picks: Pick[] = []): Step {
  const next = narrow(search, picks);
  if (!next) return { picks };
  if ('id' in next) return { picks, question: next };
  return { picks, result: next, slot: gaps(search, next.tier, picks).slot };
}

export function refineStep(search: Search, step: Step): Step {
  const { result, picks, manual } = step;
  const { range, next } = refine(search, result.tier, picks);
  if (next) return { picks, result, question: next, manual };
  return { picks, result, slot: range.slot, manual: manual || range.conflict };
}

export function answer(search: Search, step: Step, won: boolean | null) {
  const picks = [...step.picks, { ...step.question, won }];
  return step.result ? refineStep(search, { ...step, picks }) : compare(search, picks);
}
