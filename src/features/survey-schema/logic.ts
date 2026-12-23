import { DEFAULT_MAX_RATING, isQuestionBlock } from '@/features/block-library/definitions';
import type { SurveyResponseValue } from '@/features/persistence/contracts';
import type { SurveyBlock, SurveyDocument, VisibilityCondition } from './schema';

type Answers = Record<string, SurveyResponseValue | undefined>;

function matchesCondition(condition: VisibilityCondition, answer: SurveyResponseValue | undefined) {
  if (typeof answer === 'string') {
    if (!answer.trim()) return false;
    if (condition.operator === 'includes') return answer.includes(condition.value);
    return condition.operator === 'equals' ? answer === condition.value : answer !== condition.value;
  }
  if (!Array.isArray(answer) || !answer.some((value) => value.trim())) return false;
  const contains = answer.includes(condition.value);
  return condition.operator === 'notEquals' ? !contains : contains;
}

export function isBlockVisible(block: SurveyBlock, answers: Answers, document: SurveyDocument): boolean {
  if (!isQuestionBlock(block) || !block.visibleWhen) return true;

  // Walk strictly backwards so a hidden ancestor suppresses stale answers and
  // a deleted or reordered source cannot introduce a cycle.
  let condition: VisibilityCondition | undefined = block.visibleWhen;
  const index = document.blocks.findIndex((item) => item.id === block.id);
  for (let i = index - 1; i >= 0 && condition; i -= 1) {
    const source = document.blocks[i];
    if (source.id !== condition.blockId) continue;
    if (!matchesCondition(condition, answers[source.id])) return false;
    condition = isQuestionBlock(source) ? source.visibleWhen : undefined;
  }
  return true;
}

export function getVisibleQuestionBlocks(document: SurveyDocument, answers: Answers): SurveyBlock[] {
  return document.blocks.filter((block) => isQuestionBlock(block) && isBlockVisible(block, answers, document));
}

export function getEligibleConditionSources(document: SurveyDocument, targetBlockId: string) {
  const sources: Array<{ block: SurveyBlock; values: string[] }> = [];
  const end = document.blocks.findIndex((block) => block.id === targetBlockId);
  for (let i = 0; i < end; i += 1) {
    const block = document.blocks[i];
    if ('options' in block) {
      sources.push({ block, values: block.options.map((option) => option.text) });
    } else if (block.type === 'rating') {
      const values = Array.from({ length: block.maxRating ?? DEFAULT_MAX_RATING }, (_, index) => String(index + 1));
      sources.push({ block, values });
    } else if (block.type === 'nps') {
      sources.push({ block, values: Array.from({ length: 11 }, (_, index) => String(index)) });
    }
  }
  return sources;
}
