import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import type { SurveyDocument } from '@/features/survey-schema/schema';

// Free-text answers are written by anonymous respondents, so they are only shown to
// the survey owner. Publicly readable sample surveys expose choice answers only.
export function redactTextAnswers(document: SurveyDocument, responses: SurveyResponseRecord[]) {
  const choiceBlockIds = new Set(
    document.blocks
      .filter((block) => block.type === 'singleChoice' || block.type === 'multiChoice')
      .map((block) => block.id)
  );

  return responses.map((response) => ({
    ...response,
    answers: Object.fromEntries(Object.entries(response.answers).filter(([blockId]) => choiceBlockIds.has(blockId)))
  }));
}
