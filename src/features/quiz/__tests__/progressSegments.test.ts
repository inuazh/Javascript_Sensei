import { progressSegments } from '../progressSegments';
import { quizReducer, restoreQuiz, type QuizAnswer } from '../quizReducer';

const answer = (id: string, correct: boolean): QuizAnswer => ({
  questionId: id,
  lessonId: 'l',
  correct,
});

describe('progressSegments', () => {
  it('has one segment per question, all pending at the start', () => {
    expect(progressSegments(14, [])).toEqual(Array(14).fill('pending'));
  });

  it('marks each answered question right or wrong in order', () => {
    expect(progressSegments(4, [answer('a', true), answer('b', false)])).toEqual([
      'correct',
      'wrong',
      'pending',
      'pending',
    ]);
  });

  it('colours the question just checked', () => {
    const state = quizReducer(restoreQuiz([], 3, 'x'), {
      type: 'CHECK',
      correct: false,
      item: { question: { id: 'a' }, lessonId: 'l' },
    });
    expect(progressSegments(3, state.answers)).toEqual(['wrong', 'pending', 'pending']);
  });

  it('keeps the answers of a session resumed after a reload', () => {
    const state = restoreQuiz([answer('a', false), answer('b', true)], 5, null);
    expect(progressSegments(5, state.answers)).toEqual([
      'wrong',
      'correct',
      'pending',
      'pending',
      'pending',
    ]);
  });

  it('leaves the rest pending when a session stops early', () => {
    const misses = [answer('a', false), answer('b', false), answer('c', false)];
    expect(progressSegments(5, misses)).toEqual(['wrong', 'wrong', 'wrong', 'pending', 'pending']);
  });

  it('ignores answers beyond the number of questions', () => {
    expect(progressSegments(1, [answer('a', true), answer('b', false)])).toEqual(['correct']);
  });
});
