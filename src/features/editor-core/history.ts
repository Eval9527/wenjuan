export type HistoryState<T> = {
  past: T[];
  present: T;
  future: T[];
  // Identifies the edit that produced `present`, so a burst of the same edit
  // (typing in one field) collapses into a single undo step.
  coalesce?: { key: string; at: number };
};

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 1000;

// Entries are immutable documents, so history shares structure instead of cloning.
export function createHistoryState<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: []
  };
}

export function commitHistory<T>(
  history: HistoryState<T>,
  next: T,
  options: { coalesceKey?: string; now?: number } = {}
): HistoryState<T> {
  const now = options.now ?? Date.now();
  const coalesce = options.coalesceKey ? { key: options.coalesceKey, at: now } : undefined;
  const continuesLastEdit =
    coalesce !== undefined &&
    history.coalesce?.key === coalesce.key &&
    now - history.coalesce.at <= COALESCE_WINDOW_MS;

  if (continuesLastEdit) {
    return { ...history, present: next, future: [], coalesce };
  }

  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    coalesce
  };
}

export function undoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  const previous = history.past.at(-1);
  if (previous === undefined) {
    return history;
  }

  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future]
  };
}

export function redoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  const [next, ...rest] = history.future;
  if (next === undefined) {
    return history;
  }

  return {
    past: [...history.past, history.present],
    present: next,
    future: rest
  };
}
