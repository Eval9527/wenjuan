import { describe, expect, it } from 'vitest';
import { surveyToolDefinitions } from '@/features/ai-assistant/tools';
import {
  blockDefinitions,
  blockTypes,
  createDefaultBlock,
  getAnswerKind,
  getBlockDisplayText,
  getBlockTypesWithField
} from '@/features/block-library/definitions';
import { blockRegistry } from '@/features/block-library/registry';
import { surveyBlockSchema } from '@/features/survey-schema/schema';

describe('block definitions', () => {
  it('cover exactly the block types of the schema and the renderer registry', () => {
    expect([...blockTypes].sort()).toEqual([...surveyBlockSchema.optionsMap.keys()].sort());
    expect(Object.keys(blockRegistry).sort()).toEqual([...blockTypes].sort());
  });

  it.each(blockTypes)('%s creates a valid default block with display text', (type) => {
    const block = createDefaultBlock(type);

    expect(surveyBlockSchema.safeParse(block).success).toBe(true);
    expect(block.type).toBe(type);
    expect(getBlockDisplayText(block)).not.toBe('');
  });

  it.each(blockTypes)('%s only declares AI fields that exist in its schema', (type) => {
    const schemaFields = Object.keys(surveyBlockSchema.optionsMap.get(type)?.shape ?? {});

    expect(schemaFields).toEqual(expect.arrayContaining([...blockDefinitions[type].ai.fields]));
  });

  it('marks which blocks collect answers', () => {
    expect(blockTypes.map((type) => [type, getAnswerKind(createDefaultBlock(type))])).toEqual([
      ['title', 'none'],
      ['paragraph', 'none'],
      ['input', 'text'],
      ['textarea', 'text'],
      ['singleChoice', 'single'],
      ['multiChoice', 'multiple'],
      ['select', 'single'],
      ['rating', 'rating'],
      ['date', 'date'],
      ['number', 'number'],
      ['nps', 'nps']
    ]);
  });

  it('feeds the AI tools: block types and per-field applicability come from the definitions', () => {
    const addBlock = surveyToolDefinitions.find((tool) => tool.name === 'add_block');
    const properties = addBlock?.parameters.properties as Record<string, { enum?: string[]; description?: string }>;

    expect(properties.type.enum).toEqual(blockTypes);
    expect(getBlockTypesWithField('options')).toEqual(['singleChoice', 'multiChoice', 'select']);
    expect(properties.options.description).toContain('适用题型：singleChoice、multiChoice、select。');
    expect(properties.placeholder.description).toContain('适用题型：input、textarea、select、date、number。');
    expect(getBlockTypesWithField('visibleWhen')).toEqual(blockTypes.filter((type) => blockDefinitions[type].answer !== 'none'));
    expect(getBlockTypesWithField('unit')).toEqual(['number']);
    expect(getBlockTypesWithField('minLabel')).toEqual(['nps']);
    expect(properties.maxRating.description).toContain('适用题型：rating。');
    expect(properties.maxRating).toMatchObject({ type: 'integer', minimum: 3, maximum: 10 });
  });
});
