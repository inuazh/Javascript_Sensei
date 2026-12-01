/** State of one question in the quiz progress bar. */
export type SegmentState = 'correct' | 'wrong' | 'pending';

/**
 * One segment per question: answered ones right or wrong, the current and
 * the next ones pending. Answers come in question order (see quizReducer).
 */
export function progressSegments(
  total: number,
  answers: readonly { correct: boolean }[],
): SegmentState[] {
  return Array.from({ length: total }, (_, i) => {
    const a = answers[i];
    if (!a) return 'pending';
    return a.correct ? 'correct' : 'wrong';
  });
}
