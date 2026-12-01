import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Colors } from '../../ui';
import type { QuizAnswer } from './quizReducer';
import { progressSegments, type SegmentState } from './progressSegments';

const COLORS: Record<SegmentState, string> = {
  correct: Colors.textPrimary,
  wrong: Colors.danger,
  pending: Colors.dotOff,
};

interface QuizProgressProps {
  total: number;
  answers: QuizAnswer[];
  style?: ViewStyle;
}

/** Quiz progress: one segment per question, a wrong answer shows in red. */
export function QuizProgress({ total, answers, style }: QuizProgressProps) {
  const segments = progressSegments(total, answers);
  const answered = Math.min(answers.length, total);
  const wrong = segments.filter(s => s === 'wrong').length;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`отвечено ${answered} из ${total}, ошибок ${wrong}`}
      accessibilityValue={{ min: 0, max: total, now: answered }}
      testID="quiz-progress"
      style={[styles.row, style]}
    >
      {segments.map((state, i) => (
        <View
          key={i}
          testID={`quiz-segment-${state}`}
          style={[styles.segment, { backgroundColor: COLORS[state] }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 3, height: 6 },
  segment: { flex: 1, minWidth: 2, borderRadius: 3 },
});
