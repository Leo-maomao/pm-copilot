/** Geometry shared by the board layout math and the stylesheet. */
export const boardGeometry = {
  /** Width of one readable rule column. */
  measure: 720,
  /** Space between state cards in one row. */
  stateGap: 24,
  /** Space between two rows of state cards. */
  rowGap: 36,
  /** Space between two top-level sections. */
  sectionGap: 52,
  /** Space between two modules inside one section. */
  moduleGap: 32,
  /** Section heading height plus its distance to the first row. */
  headingBlock: 76,
  /** Space between two rule columns. */
  ruleGap: 48,
  /** Space between a narrow prototype and the rules card beside it. */
  sceneGap: 32,
} as const;

/** One module as rendered on the board. */
export interface MeasuredModule {
  /** Size of each state card, in document order. */
  states: { width: number; height: number }[];
  /** Rendered size of each rule-only card, in document order. */
  rules: { width: number; height: number }[];
}

export interface MeasuredSection {
  modules: MeasuredModule[];
}

export interface BoardLayout {
  /** State cards shown per row. */
  columns: number;
  /** Width the board spans at these columns. */
  width: number;
  /** Estimated board height at these columns. */
  height: number;
}

/** A candidate within this log-ratio of the best still counts as square. */
const squareTolerance = 0.12;
/** Keep the current columns unless another count is clearly better. */
const switchMargin = 0.25;

/** Width of a rule-only card with this many reading columns. */
export function ruleCardWidth(columns: number): number {
  const safe = Math.max(1, columns);
  return safe * boardGeometry.measure + (safe - 1) * boardGeometry.ruleGap;
}

/** Narrowest rule column content kept when a state card's visual leaves room. */
export const minRuleColumnWidth = 560;
/** Horizontal padding of a rules card (`22px 26px` in whiteboard.css). */
export const ruleCardPadding = 52;

/**
 * Whether a visual is narrower than the reading measure, such as a phone
 * prototype. Its rules sit beside it instead of below it, so the card uses the
 * canvas to the right and the row only grows as tall as the prototype needs.
 */
export function narrowVisual(width: number | undefined): boolean {
  return width !== undefined && width < boardGeometry.measure;
}

/**
 * How many rule columns fit within a state card of this width without making
 * the rules card wider than its prototype visual (or than the base measure).
 */
export function maxRuleColumns(width: number): number {
  const available = Math.max(boardGeometry.measure, width) - ruleCardPadding;
  return Math.max(
    1,
    Math.floor(
      (available + boardGeometry.ruleGap) /
        (minRuleColumnWidth + boardGeometry.ruleGap),
    ),
  );
}

/**
 * Whether a state rule card is capped by the width of a visual above it. Only
 * a wide visual caps it; beside a narrow prototype, and in a state with no
 * visual at all, the card widens with its reading columns.
 */
function cappedByVisual(
  prototypeWidth: number | undefined,
  beside: boolean,
): boolean {
  return !beside && prototypeWidth !== undefined;
}

/**
 * Width of a state rule card. Beside a narrow prototype, or in a state with no
 * visual, the canvas is free, so the card widens for extra columns without a
 * cap. Below a wide prototype it widens for extra columns but never grows
 * wider than the visual above it.
 */
export function stateRuleCardWidth(
  columns: number,
  prototypeWidth: number | undefined,
  beside = narrowVisual(prototypeWidth),
): number {
  if (!cappedByVisual(prototypeWidth, beside)) return ruleCardWidth(columns);
  return Math.min(
    ruleCardWidth(columns),
    Math.max(boardGeometry.measure, prototypeWidth ?? boardGeometry.measure),
  );
}

/**
 * Width of a whole state unit: beside a narrow prototype the row spans the
 * visual, the scene gap and the rules card; below a wide prototype the page
 * is as wide as its widest part.
 */
export function statePageWidth(
  columns: number,
  prototypeWidth: number | undefined,
  beside = narrowVisual(prototypeWidth),
): number {
  const card = stateRuleCardWidth(columns, prototypeWidth, beside);
  if (beside && prototypeWidth !== undefined)
    return Math.max(
      prototypeWidth + boardGeometry.sceneGap + card,
      boardGeometry.measure,
    );
  return Math.max(boardGeometry.measure, prototypeWidth ?? 0, card);
}

function boardAt(
  sections: readonly MeasuredSection[],
  columns: number,
): Omit<BoardLayout, 'columns'> {
  const stateWidth = Math.max(
    boardGeometry.measure,
    ...sections.flatMap((section) =>
      section.modules.flatMap((module) =>
        module.states.map((state) => state.width),
      ),
    ),
  );
  let width: number = boardGeometry.measure;
  let height = 0;
  for (const section of sections) {
    height += boardGeometry.headingBlock;
    section.modules.forEach((module, index) => {
      if (index) height += boardGeometry.moduleGap;
      for (const rule of module.rules) {
        width = Math.max(width, rule.width);
        height += rule.height;
      }
      if (!module.states.length) return;
      const shown = Math.min(columns, module.states.length);
      width = Math.max(
        width,
        shown * stateWidth + (shown - 1) * boardGeometry.stateGap,
      );
      for (let index = 0; index < module.states.length; index += columns)
        height += Math.max(
          ...module.states.slice(index, index + columns).map((s) => s.height),
        );
      height +=
        Math.max(0, Math.ceil(module.states.length / columns) - 1) *
        boardGeometry.rowGap;
    });
    height += boardGeometry.sectionGap;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

/** How far the board is from a square; zero is an exact square. */
function squareness(width: number, height: number) {
  return Math.abs(Math.log(width / height));
}

/**
 * Pick how many state cards share a row so the whole requirement, laid out on
 * an unbounded canvas, ends up as close to a square as its content allows.
 * There is no fixed column cap: a short requirement stays one card wide, and a
 * long one spreads out instead of becoming a narrow, very tall strip.
 *
 * `current` is the count already on screen. Editing text changes card heights,
 * so a near-tie keeps the current count instead of reflowing the whole board.
 */
export function chooseBoardLayout(
  sections: readonly MeasuredSection[],
  current?: number,
): BoardLayout {
  const mostStates = Math.max(
    1,
    ...sections.flatMap((section) =>
      section.modules.map((module) => module.states.length),
    ),
  );
  const candidates = Array.from({ length: mostStates }, (_, index) => {
    const columns = index + 1;
    const layout = boardAt(sections, columns);
    return {
      columns,
      ...layout,
      score:
        layout.width && layout.height
          ? squareness(layout.width, layout.height)
          : Number.POSITIVE_INFINITY,
    };
  });
  const bestScore = Math.min(...candidates.map((item) => item.score));
  if (!Number.isFinite(bestScore))
    return { columns: 1, ...boardAt(sections, 1) };
  if (current !== undefined) {
    const kept = candidates[current - 1];
    if (kept && kept.score <= bestScore + switchMargin) return kept;
  }
  // Among counts that are all about as square, prefer fewer columns so the
  // requirement stays compact and needs less horizontal panning.
  const chosen =
    candidates.find((item) => item.score <= bestScore + squareTolerance) ??
    candidates.reduce((best, item) => (item.score < best.score ? item : best));
  return chosen;
}
