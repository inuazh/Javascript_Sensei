import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getSectionLessons, getSections } from '../src/content/repository';
import type { Question } from '../src/content/schema';
import {
  PLACEMENT_MINUTES,
  passedUnits,
  placementStoppedEarly,
  planPlacement,
  shouldStopPlacement,
} from '../src/domain/placement';
import { plural } from '../src/domain/reminders';
import { QuizSession } from '../src/features/quiz/QuizSession';
import type { QuizAnswer } from '../src/features/quiz/quizReducer';
import { useUserStore } from '../src/stores/useUserStore';
import { Button, Colors, Fonts, Icon, Radius, Screen, Spacing, Type } from '../src/ui';

type Phase = 'intro' | 'quiz' | 'result';

// The miss rule of shouldStopPlacement (STOP_AFTER_MISSES = 3) in words.
const STOP_RULE = 'после трёх ошибок подряд тест закончится, остальные разделы пройдёшь по порядку';
const STOPPED_NOW = 'три ошибки подряд, на этом тест закончен';
const STOPPED_RESULT =
  'тест остановился после трёх ошибок подряд, остальные разделы пройдёшь по порядку';

/** Placement test: marks sections the learner already knows as done. */
export default function PlacementScreen() {
  const router = useRouter();
  // Onboarding already explained the test, so it starts right away from there.
  const { start } = useLocalSearchParams<{ start?: string }>();
  const applyPlacement = useUserStore(s => s.applyPlacement);
  const updateSettings = useUserStore(s => s.updateSettings);
  const [phase, setPhase] = useState<Phase>(start === '1' ? 'quiz' : 'intro');
  const [passed, setPassed] = useState<string[]>([]);
  const [stoppedEarly, setStoppedEarly] = useState(false);

  const items = useMemo(
    () =>
      planPlacement<Question>(
        getSections().map(section => ({ id: section.id, lessons: getSectionLessons(section.id) })),
      ),
    [],
  );
  const sectionTitles = useMemo(() => new Map(getSections().map(s => [s.id, s.title])), []);

  const leave = () => router.replace('/(tabs)');
  const decline = () => {
    updateSettings({ placementDone: true });
    leave();
  };

  if (phase === 'intro') {
    return (
      <Screen
        edges={['top', 'bottom']}
        contentStyle={styles.center}
        footer={
          <View style={styles.footer}>
            <Button title="пройти тест" icon="arrow-right" onPress={() => setPhase('quiz')} />
            <Button title="начать с первого урока" variant="ghost" onPress={decline} />
          </View>
        }
      >
        <View style={styles.iconBox}>
          <Icon name="compass" size={32} color={Colors.accent} />
        </View>
        <Text style={Type.h1}>вводный тест</Text>
        <Text style={[Type.body, styles.muted]}>
          {`${items.length} ${plural(items.length, 'вопрос', 'вопроса', 'вопросов')}, по одному на раздел. займёт около ${PLACEMENT_MINUTES}\u00a0минут`}
        </Text>
        <Text style={[Type.body, styles.muted]}>
          ответишь верно, и раздел засчитается, а ты начнёшь с того, чего ещё не знаешь
        </Text>
        <Text style={[Type.body, styles.muted]}>{STOP_RULE}</Text>
        <Text style={Type.small}>засчитанные разделы можно пройти позже, за них тоже дадут XP</Text>
      </Screen>
    );
  }

  if (phase === 'result') {
    return (
      <Screen
        edges={['top', 'bottom']}
        footer={
          <View style={styles.footer}>
            <Button title="к урокам" icon="arrow-right" onPress={leave} />
          </View>
        }
      >
        <Text style={styles.score}>{`${passed.length}/${items.length}`}</Text>
        <Text style={Type.h1}>
          {passed.length > 0
            ? `${plural(passed.length, 'засчитан', 'засчитаны', 'засчитано')} ${passed.length} ${plural(passed.length, 'раздел', 'раздела', 'разделов')}`
            : 'начнём с основ'}
        </Text>
        <Text style={Type.small}>
          {passed.length > 0
            ? 'эти разделы отмечены как знакомые. курс продолжится с первого незнакомого'
            : 'ничего страшного: основы быстро пролетят, а повторения закрепят знания'}
        </Text>
        {stoppedEarly ? <Text style={Type.small}>{STOPPED_RESULT}</Text> : null}
        {passed.map(sectionId => (
          <View key={sectionId} style={styles.row}>
            <Icon name="check" size={16} color={Colors.success} />
            <Text style={Type.h3}>{sectionTitles.get(sectionId)}</Text>
          </View>
        ))}
      </Screen>
    );
  }

  const finish = (answers: QuizAnswer[]) => {
    const sections = passedUnits(items, answers);
    const lessonIds = sections.flatMap(id => getSectionLessons(id).map(l => l.id));
    applyPlacement(lessonIds);
    setPassed(sections);
    setStoppedEarly(placementStoppedEarly(answers, items.length));
    setPhase('result');
  };

  return (
    <QuizSession
      items={items.map(i => ({ question: i.question, lessonId: i.lessonId }))}
      label="вводный тест"
      onExit={decline}
      onFinish={finish}
      shouldStop={shouldStopPlacement}
      rulesNote={STOP_RULE}
      stopNote={STOPPED_NOW}
    />
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, justifyContent: 'center' },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  muted: { color: Colors.textSecondary },
  score: {
    fontFamily: Fonts.display,
    fontSize: 72,
    lineHeight: 80,
    color: Colors.textPrimary,
    marginTop: Spacing.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  footer: {
    padding: Spacing.xl,
    paddingTop: Spacing.md,
    gap: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
});
