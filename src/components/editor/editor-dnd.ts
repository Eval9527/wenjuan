import { blockTypes } from '@/features/block-library/definitions';
import type { SurveyBlockType } from '@/features/survey-schema/schema';

export const PALETTE_BLOCK_DRAG_TYPE = 'application/x-wenjuan-block-type';

export function isPaletteBlockType(value: string): value is SurveyBlockType {
  return blockTypes.includes(value as SurveyBlockType);
}
