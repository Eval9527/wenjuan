import { isQuestionBlock } from '@/features/block-library/definitions';
import { blockRegistry } from '@/features/block-library/registry';
import type { SurveyResponseValue } from '@/features/persistence/contracts';
import { isBlockVisible } from '@/features/survey-schema/logic';
import type { SurveyDocument } from '@/features/survey-schema/schema';
import type { RendererMode } from './renderers';

export function SurveyRenderer({
  document,
  mode,
  answers
}: {
  document: SurveyDocument;
  mode: RendererMode;
  answers?: Record<string, SurveyResponseValue | undefined>;
}) {
  let questionIndex = 0;
  const shouldFilterVisibility = mode !== 'editor-preview' && answers !== undefined;

  return (
    <div className="survey-stack" data-mode={mode}>
      {document.blocks.map((block) => {
        if (shouldFilterVisibility && !isBlockVisible(block, answers, document)) {
          return null;
        }
        const Renderer = blockRegistry[block.type];
        const questionNumber = isQuestionBlock(block) ? ++questionIndex : undefined;
        return <Renderer key={block.id} block={block} mode={mode} questionNumber={questionNumber} />;
      })}
    </div>
  );
}
