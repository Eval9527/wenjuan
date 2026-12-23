import { DEFAULT_MAX_RATING } from '@/features/block-library/definitions';
import type {
  InputBlock,
  MultiChoiceBlock,
  ParagraphBlock,
  RatingBlock,
  SelectBlock,
  SingleChoiceBlock,
  SurveyBlock,
  TextareaBlock,
  TitleBlock
} from '@/features/survey-schema/schema';

export type RendererMode = 'editor-preview' | 'published-desktop' | 'published-mobile';

type BlockRendererProps<T extends SurveyBlock> = {
  block: T;
  mode: RendererMode;
};

function blockClass(type: 'title' | 'paragraph' | 'question') {
  if (type === 'title') {
    return 'survey-block survey-block--title';
  }

  if (type === 'paragraph') {
    return 'survey-block survey-block--paragraph';
  }

  return 'survey-block';
}

function QuestionHeader({
  label,
  description,
  required
}: {
  label: string;
  description?: string;
  required?: boolean;
}) {
  return (
    <div className="survey-question-head">
      <div className="survey-question-title">
        <span>{label}</span>
        {required ? <span className="survey-required-mark">*</span> : null}
      </div>
      {description ? <p className="survey-question-desc">{description}</p> : null}
    </div>
  );
}

export function TitleBlockRenderer({ block, mode }: BlockRendererProps<TitleBlock>) {
  const Tag = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';

  return (
    <section className={blockClass('title')} data-mode={mode} style={{ textAlign: block.align ?? 'left' }}>
      <Tag className="survey-title-heading" data-level={String(block.level)} data-align={block.align ?? 'left'}>
        {block.label}
      </Tag>
    </section>
  );
}

function ParagraphText({ content }: { content: string }) {
  const paragraphs = content
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <>
      {(paragraphs.length ? paragraphs : ['']).map((paragraph, paragraphIndex) => {
        const lines = paragraph.split(/\n/);

        return (
          <p key={`${paragraphIndex}-${paragraph.slice(0, 16)}`}>
            {lines.map((line, lineIndex) => (
              <span key={`${lineIndex}-${line.slice(0, 12)}`}>
                {lineIndex > 0 ? <br /> : null}
                <span>{line}</span>
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}

export function ParagraphBlockRenderer({ block, mode }: BlockRendererProps<ParagraphBlock>) {
  return (
    <section
      className={blockClass('paragraph')}
      data-mode={mode}
      style={{ textAlign: block.align ?? 'left' }}
    >
      <div className="survey-paragraph-content" data-align={block.align ?? 'left'}>
        <ParagraphText content={block.content} />
      </div>
    </section>
  );
}

export function InputBlockRenderer({ block, mode }: BlockRendererProps<InputBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader description={block.description} label={block.label} required={block.required} />
      <input
        aria-label={block.label}
        className="survey-input-control"
        name={block.id}
        placeholder={block.placeholder}
        required={Boolean(block.required)}
        disabled={isEditor}
        readOnly={isEditor}
        tabIndex={isEditor ? -1 : 0}
      />
    </section>
  );
}

export function TextareaBlockRenderer({ block, mode }: BlockRendererProps<TextareaBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader description={block.description} label={block.label} required={block.required} />
      <textarea
        aria-label={block.label}
        className="survey-input-control survey-textarea"
        name={block.id}
        placeholder={block.placeholder}
        rows={4}
        required={block.required}
        disabled={isEditor}
        readOnly={isEditor}
        tabIndex={isEditor ? -1 : 0}
      />
    </section>
  );
}

export function SelectBlockRenderer({ block, mode }: BlockRendererProps<SelectBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader description={block.description} label={block.label} required={block.required} />
      <select
        aria-label={block.label}
        className="survey-input-control survey-select"
        name={block.id}
        defaultValue=""
        required={block.required}
        disabled={isEditor}
        tabIndex={isEditor ? -1 : 0}
      >
        <option value="">{block.placeholder || '请选择'}</option>
        {block.options.map((option) => (
          <option key={option.id} value={option.text}>{option.text}</option>
        ))}
      </select>
    </section>
  );
}

export function RatingBlockRenderer({ block, mode }: BlockRendererProps<RatingBlock>) {
  const isEditor = mode === 'editor-preview';
  const maxRating = block.maxRating ?? DEFAULT_MAX_RATING;
  return (
    <fieldset className={blockClass('question') + ' survey-choice-group'} data-mode={mode}>
      <legend>
        <QuestionHeader description={block.description} label={block.label} required={block.required} />
      </legend>
      <div className="survey-rating">
        {Array.from({ length: maxRating }, (_, index) => index + 1).map((score) => (
          <label className="survey-rating-star" key={score}>
            <input
              aria-label={`${score} 星`}
              type="radio"
              name={block.id}
              value={score}
              required={block.required}
              disabled={isEditor}
              tabIndex={isEditor ? -1 : undefined}
            />
            <span aria-hidden="true">★</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ChoiceField({
  block,
  mode,
  type
}: {
  block: SingleChoiceBlock | MultiChoiceBlock;
  mode: RendererMode;
  type: 'radio' | 'checkbox';
}) {
  const isEditor = mode === 'editor-preview';
  return (
    <fieldset className={blockClass('question') + ' survey-choice-group'} data-mode={mode}>
      <legend>
        <QuestionHeader description={block.description} label={block.label} required={block.required} />
      </legend>
      <div className="survey-choice-list">
        {block.options.map((option) => (
          <label
            className="survey-choice-item"
            key={option.id}
            onClick={(event) => {
              if (isEditor) {
                event.preventDefault();
              }
            }}
          >
            <input
              aria-label={option.text}
              disabled={isEditor}
              name={block.id}
              required={type === 'radio' ? Boolean(block.required) : false}
              tabIndex={isEditor ? -1 : 0}
              type={type}
              value={option.text}
            />
            <span>{option.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SingleChoiceRenderer({ block, mode }: BlockRendererProps<SingleChoiceBlock>) {
  return <ChoiceField block={block} mode={mode} type="radio" />;
}

export function MultiChoiceRenderer({ block, mode }: BlockRendererProps<MultiChoiceBlock>) {
  return <ChoiceField block={block} mode={mode} type="checkbox" />;
}
