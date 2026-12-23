import { DEFAULT_MAX_RATING } from '@/features/block-library/definitions';
import type {
  DateBlock,
  InputBlock,
  MultiChoiceBlock,
  NpsBlock,
  NumberBlock,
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
  questionNumber?: number;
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
  required,
  questionNumber
}: {
  label: string;
  description?: string;
  required?: boolean;
  questionNumber?: number;
}) {
  return (
    <div className="survey-question-head">
      <div className="survey-question-title">
        {typeof questionNumber === 'number' ? (
          <span aria-hidden="true" className="survey-question-index">
            {String(questionNumber).padStart(2, '0')}
          </span>
        ) : null}
        <span className="survey-question-label-text">{label}</span>
        {required ? (
          <span aria-label="必填" className="survey-required-mark" title="必填项">
            *
          </span>
        ) : null}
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

export function InputBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<InputBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader
        description={block.description}
        label={block.label}
        questionNumber={questionNumber}
        required={block.required}
      />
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

export function TextareaBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<TextareaBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader
        description={block.description}
        label={block.label}
        questionNumber={questionNumber}
        required={block.required}
      />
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

export function SelectBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<SelectBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader
        description={block.description}
        label={block.label}
        questionNumber={questionNumber}
        required={block.required}
      />
      <div className="survey-select-wrap">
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
        <svg
          aria-hidden="true"
          className="survey-select-chevron"
          fill="none"
          height="16"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          viewBox="0 0 24 24"
          width="16"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </div>
    </section>
  );
}

export function RatingBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<RatingBlock>) {
  const isEditor = mode === 'editor-preview';
  const maxRating = block.maxRating ?? DEFAULT_MAX_RATING;
  return (
    <fieldset className={blockClass('question') + ' survey-choice-group'} data-mode={mode}>
      <legend>
        <QuestionHeader
          description={block.description}
          label={block.label}
          questionNumber={questionNumber}
          required={block.required}
        />
      </legend>
      <div className="survey-rating-wrap">
        <div className="survey-rating" role="radiogroup" aria-label={block.label}>
          {Array.from({ length: maxRating }, (_, index) => index + 1).map((score) => (
            <label className="survey-rating-star" key={score} title={`${score} 星`}>
              <input
                aria-label={`${score} 星`}
                type="radio"
                name={block.id}
                value={score}
                required={block.required}
                disabled={isEditor}
                tabIndex={isEditor ? -1 : undefined}
              />
              <svg
                aria-hidden="true"
                className="survey-rating-star-svg"
                fill="currentColor"
                height="24"
                viewBox="0 0 24 24"
                width="24"
              >
                <path d="M12 2.5l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.39 6.16 20.46l1.11-6.5-4.72-4.6 6.53-.95L12 2.5z" />
              </svg>
              <span aria-hidden="true" className="survey-rating-score">{score}</span>
            </label>
          ))}
        </div>
        <div className="survey-rating-scale" aria-hidden="true">
          <span>较低</span>
          <span>最高 {maxRating} 分</span>
        </div>
      </div>
    </fieldset>
  );
}

export function DateBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<DateBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader
        description={block.description}
        label={block.label}
        questionNumber={questionNumber}
        required={block.required}
      />
      <input
        aria-label={block.label}
        className="survey-input-control survey-date-control"
        disabled={isEditor}
        name={block.id}
        placeholder={block.placeholder}
        readOnly={isEditor}
        required={Boolean(block.required)}
        tabIndex={isEditor ? -1 : 0}
        type="date"
      />
    </section>
  );
}

export function NumberBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<NumberBlock>) {
  const isEditor = mode === 'editor-preview';
  const rangeHint =
    block.min !== undefined && block.max !== undefined
      ? `范围 ${block.min} – ${block.max}`
      : block.min !== undefined
        ? `不小于 ${block.min}`
        : block.max !== undefined
          ? `不大于 ${block.max}`
          : null;

  return (
    <section className={blockClass('question')} data-mode={mode}>
      <QuestionHeader
        description={block.description}
        label={block.label}
        questionNumber={questionNumber}
        required={block.required}
      />
      <div className="survey-number-wrap">
        <input
          aria-label={block.label}
          className={block.unit ? 'survey-input-control survey-number-input--with-unit' : 'survey-input-control'}
          disabled={isEditor}
          max={block.max}
          min={block.min}
          name={block.id}
          placeholder={block.placeholder ?? '请输入数字'}
          readOnly={isEditor}
          required={Boolean(block.required)}
          step="any"
          tabIndex={isEditor ? -1 : 0}
          type="number"
        />
        {block.unit ? <span className="survey-number-unit">{block.unit}</span> : null}
      </div>
      {rangeHint ? <p className="m-0 text-xs text-[#8c8b85]">{rangeHint}</p> : null}
    </section>
  );
}

export function NpsBlockRenderer({ block, mode, questionNumber }: BlockRendererProps<NpsBlock>) {
  const isEditor = mode === 'editor-preview';
  return (
    <fieldset className={blockClass('question') + ' survey-choice-group'} data-mode={mode}>
      <legend>
        <QuestionHeader
          description={block.description}
          label={block.label}
          questionNumber={questionNumber}
          required={block.required}
        />
      </legend>
      <div className="survey-nps-wrap">
        <div className="survey-nps-grid" role="radiogroup" aria-label={block.label}>
          {Array.from({ length: 11 }, (_, score) => {
            const band = score <= 6 ? 'detractor' : score <= 8 ? 'passive' : 'promoter';
            return (
              <label className="survey-nps-cell" data-nps-band={band} key={score}>
                <input
                  aria-label={`${score} 分`}
                  disabled={isEditor}
                  name={block.id}
                  required={Boolean(block.required)}
                  tabIndex={isEditor ? -1 : undefined}
                  type="radio"
                  value={score}
                />
                <span>{score}</span>
              </label>
            );
          })}
        </div>
        <div className="survey-nps-labels" aria-hidden="true">
          <span>{block.minLabel || '完全不愿意'}</span>
          <span>{block.maxLabel || '非常愿意'}</span>
        </div>
      </div>
    </fieldset>
  );
}

function ChoiceField({
  block,
  mode,
  type,
  questionNumber
}: {
  block: SingleChoiceBlock | MultiChoiceBlock;
  mode: RendererMode;
  type: 'radio' | 'checkbox';
  questionNumber?: number;
}) {
  const isEditor = mode === 'editor-preview';
  return (
    <fieldset className={blockClass('question') + ' survey-choice-group'} data-mode={mode}>
      <legend>
        <QuestionHeader
          description={block.description}
          label={block.label}
          questionNumber={questionNumber}
          required={block.required}
        />
      </legend>
      <div className="survey-choice-list">
        {block.options.map((option) => (
          <label
            className="survey-choice-item"
            data-choice-type={type}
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
            <span aria-hidden="true" className="survey-choice-indicator" />
            <span className="survey-choice-text">{option.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SingleChoiceRenderer({ block, mode, questionNumber }: BlockRendererProps<SingleChoiceBlock>) {
  return <ChoiceField block={block} mode={mode} questionNumber={questionNumber} type="radio" />;
}

export function MultiChoiceRenderer({ block, mode, questionNumber }: BlockRendererProps<MultiChoiceBlock>) {
  return <ChoiceField block={block} mode={mode} questionNumber={questionNumber} type="checkbox" />;
}
