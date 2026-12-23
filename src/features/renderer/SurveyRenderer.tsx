import { isQuestionBlock } from '@/features/block-library/definitions';
import { blockRegistry } from '@/features/block-library/registry';
import type { SurveyDocument } from '@/features/survey-schema/schema';
import type { RendererMode } from './renderers';

export function SurveyRenderer({
  document,
  mode
}: {
  document: SurveyDocument;
  mode: RendererMode;
}) {
  let questionIndex = 0;

  return (
    <div className="survey-stack" data-mode={mode}>
      {document.blocks.map((block) => {
        const Renderer = blockRegistry[block.type];
        const questionNumber = isQuestionBlock(block) ? ++questionIndex : undefined;
        return <Renderer key={block.id} block={block} mode={mode} questionNumber={questionNumber} />;
      })}
    </div>
  );
}
