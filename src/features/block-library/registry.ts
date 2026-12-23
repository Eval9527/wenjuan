import type { ReactElement } from 'react';
import type { SurveyBlock } from '@/features/survey-schema/schema';
import {
  InputBlockRenderer,
  MultiChoiceRenderer,
  ParagraphBlockRenderer,
  RatingBlockRenderer,
  SelectBlockRenderer,
  SingleChoiceRenderer,
  TextareaBlockRenderer,
  TitleBlockRenderer,
  type RendererMode
} from '@/features/renderer/renderers';

type BlockRendererComponent = (props: {
  block: SurveyBlock;
  mode: RendererMode;
  questionNumber?: number;
}) => ReactElement;

export const blockRegistry: Record<SurveyBlock['type'], BlockRendererComponent> = {
  title: TitleBlockRenderer as BlockRendererComponent,
  paragraph: ParagraphBlockRenderer as BlockRendererComponent,
  input: InputBlockRenderer as BlockRendererComponent,
  textarea: TextareaBlockRenderer as BlockRendererComponent,
  singleChoice: SingleChoiceRenderer as BlockRendererComponent,
  multiChoice: MultiChoiceRenderer as BlockRendererComponent,
  select: SelectBlockRenderer as BlockRendererComponent,
  rating: RatingBlockRenderer as BlockRendererComponent
};
