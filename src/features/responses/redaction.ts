import { getAnswerKind } from '@/features/block-library/definitions';
import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import type { SurveyDocument } from '@/features/survey-schema/schema';

// Free-text answers are written by anonymous respondents, so they are only shown to
// the survey owner. Samples expose structured answers from known questions only.
export function redactTextAnswers(document: SurveyDocument, responses: SurveyResponseRecord[]) {
  const publicBlockIds = new Set(
    document.blocks
      .filter((block) => {
        const kind = getAnswerKind(block);
        return kind === 'single' || kind === 'multiple' || kind === 'rating'
          || kind === 'date' || kind === 'number' || kind === 'nps';
      })
      .map((block) => block.id)
  );

  return responses.map((response) => ({
    ...response,
    answers: Object.fromEntries(Object.entries(response.answers).filter(([blockId]) => publicBlockIds.has(blockId)))
  }));
}
