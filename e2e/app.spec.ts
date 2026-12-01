import {
  answerQuiz,
  completeOnboarding,
  expect,
  getLesson,
  getTopicTitle,
  leaveLessonResult,
  openNextLesson,
  readXp,
  startLessonButton,
  test,
  wrongOptionAmong,
  xpChip,
} from './support';

test('fresh user goes through onboarding to home', async ({ page }) => {
  await completeOnboarding(page, 'новичок');

  await expect(page).toHaveURL(/\/$/);
  await expect(startLessonButton(page)).toBeVisible();
  await expect(page.getByText('начни отсюда')).toBeVisible();
  await expect(xpChip(page)).toHaveAttribute('aria-label', 'опыт: 0 XP');

  // Settings are persisted: a reload skips onboarding.
  await page.reload();
  await expect(startLessonButton(page)).toBeVisible();
});

test('lesson: theory, questions, result, progress on home', async ({ page }) => {
  await completeOnboarding(page);
  const lesson = await openNextLesson(page);

  const correct = await answerQuiz(page, 'correct', lesson);
  expect(correct).toBeGreaterThan(0);

  await expect(page.getByText(`${correct}/${lesson.questions.length}`)).toBeVisible();
  await expect(page.getByText(/^\+\d+$/).first()).toBeVisible(); // xp earned on the result card
  await leaveLessonResult(page);

  expect(await readXp(page)).toBeGreaterThan(0);
  const topic = getTopicTitle(lesson.topicId);
  await expect(
    page.getByRole('button', { name: new RegExp(`^${topic}, пройдено 1 из \\d+$`) }),
  ).toBeVisible();
  await expect(page.getByText('продолжить')).toBeVisible();
});

test('review: mistakes come back in the workout', async ({ page }) => {
  await completeOnboarding(page);
  const lesson = await openNextLesson(page);
  const correct = await answerQuiz(page, 'wrong', lesson);
  const mistakes = lesson.questions.length - correct;
  expect(mistakes).toBeGreaterThan(0);
  await leaveLessonResult(page);

  await expect(page.getByRole('button', { name: /пора повторить/ })).toBeVisible();

  // The tab badge counts the questions that are due.
  const reviewTab = page.getByRole('tab', { name: /повтор/ });
  await expect(reviewTab).toHaveAccessibleName(new RegExp(`\\b${mistakes}\\s+повтор`));
  await reviewTab.click();
  await expect(page).toHaveURL(/\/workout$/);
  await expect(page.getByText('на сегодня')).toBeVisible();
  await expect(page.getByText(/^вопрос\S* на повторение$/)).toBeVisible();

  await page.getByRole('button', { name: /начать тренировку/ }).click();
  await expect(page).toHaveURL(/\/review$/);
  await answerQuiz(page, 'first');

  await expect(page.getByText(/^(тренировка завершена|всё помнишь)$/)).toBeVisible();
  await page.getByRole('button', { name: /готово/ }).click();
  await expect(page).toHaveURL(/\/workout$/);
  await expect(page.getByText('тренировок')).toBeVisible();
});

test('onboarding: an experienced user skips the basic sections without a test', async ({
  page,
}) => {
  await completeOnboarding(page, 'есть опыт');

  await expect(page).toHaveURL(/\/$/);
  await expect(startLessonButton(page)).toBeVisible();
  // The course continues after the skipped sections, and no test is offered.
  // Content titles are matched case-insensitively: their case belongs to content/.
  await expect(page.getByText(/^функциональный стиль$/i).first()).toBeVisible();
  await expect(page.getByText('уже знаешь основы?')).toHaveCount(0);
});

test('onboarding: an unsure user goes straight into the placement test', async ({ page }) => {
  await completeOnboarding(page, 'не уверен');

  await expect(page).toHaveURL(/\/placement/);
  await expect(page.getByText('вводный тест')).toBeVisible();
  await expect(page.getByText(/^1\/14$/)).toBeVisible();
  // The intro is skipped from onboarding, so the first question tells the stop rule.
  await expect(page.getByText(/^после трёх ошибок подряд тест закончится/)).toBeVisible();
});

test('placement: three misses in a row end the test and say so', async ({ page }) => {
  await completeOnboarding(page, 'не уверен');
  await expect(page).toHaveURL(/\/placement/);

  for (let i = 1; i <= 3; i++) {
    await expect(page.getByText(new RegExp(`^${i}/14$`))).toBeVisible();
    const options = await page
      .getByRole('radio')
      .evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? ''));
    await page.getByRole('radio', { name: wrongOptionAmong(options), exact: true }).click();
    await page.getByRole('button', { name: 'проверить' }).click();
    if (i < 3) await page.getByRole('button', { name: 'дальше' }).click();
  }

  await expect(page.getByText('три ошибки подряд, на этом тест закончен')).toBeVisible();
  await expect(page.getByTestId('quiz-segment-wrong').filter({ visible: true })).toHaveCount(3);
  await page.getByRole('button', { name: 'завершить' }).click();

  await expect(page.getByText('0/14', { exact: true })).toBeVisible();
  await expect(page.getByText(/^тест остановился после трёх ошибок подряд/)).toBeVisible();
});

test('leaderboard: an unreachable server is not blamed on the internet', async ({ page }) => {
  // Firebase requests are blocked in every e2e test (see support.ts).
  await completeOnboarding(page);
  await page.goto('/leaderboard');
  await expect(page.getByText('рейтинг сейчас недоступен')).toBeVisible();
  await expect(
    page.getByText('уроки работают без него, а рейтинг можно открыть позже'),
  ).toBeVisible();
  await expect(page.getByText(/проверь интернет/)).toHaveCount(0);
});

test('persisted v0 state is migrated on load', async ({ page }) => {
  await page.addInitScript(() => {
    const KEY = 'js-sensei-user';
    if (localStorage.getItem(KEY)) return; // seed only before the first load
    const pad = (n: number) => String(n).padStart(2, '0');
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 0,
        state: {
          userProgress: {
            totalXp: 5000,
            currentStreak: 7,
            longestStreak: 9,
            lastActiveDate: today,
            dailyGoalMinutes: 10,
          },
          topicsProgress: { variables: { completedLessons: ['variables-01'], bestStars: 3 } },
          lessonResults: [
            {
              lessonId: 'variables-01',
              completedAt: now.toISOString(),
              correctAnswers: 5,
              totalQuestions: 5,
            },
          ],
          isOnboarded: true,
          unlockedAchievements: [],
        },
      }),
    );
  });

  await page.goto('/');

  await expect(page).toHaveURL(/\/$/);
  await expect(startLessonButton(page)).toBeVisible();
  await expect(page.getByLabel('стрик: 7 дней')).toBeVisible();
  await expect(page.getByText('стрик 7 дней · сегодня засчитан')).toBeVisible();
  await expect(page.getByText(/\/100 XP$/)).toBeVisible(); // 10 minutes → 100 XP goal
  expect(await readXp(page)).toBeGreaterThan(0);
  await expect(
    page.getByRole('button', { name: /^переменные, пройдено 1 из \d+$/i }),
  ).toBeVisible();

  // The migrated state is written back in the current format.
  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(localStorage.getItem('js-sensei-user') ?? '{}').version),
    )
    .toBe(1);
});

test('profile: statistics by section open the weakest topic', async ({ page }) => {
  await page.addInitScript(() => {
    const KEY = 'js-sensei-user';
    if (localStorage.getItem(KEY)) return; // seed only before the first load
    const iso = new Date().toISOString();
    const lesson = (bestCorrect: number) => ({
      bestCorrect,
      total: 5,
      stars: bestCorrect === 5 ? 3 : 1,
      attempts: 1,
      firstCompletedAt: iso,
      lastCompletedAt: iso,
    });
    const item = (questionId: string, box: number, lapses: number) => ({
      questionId,
      lessonId: questionId.replace(/-q\d+$/, ''),
      box,
      due: '2099-01-01',
      lapses,
    });
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        state: {
          settings: { onboarded: true, placementDone: true },
          progress: {
            totalXp: 120,
            lessons: {
              'variables-01': lesson(5),
              'variables-02': lesson(5),
              'data-types-01': lesson(4),
              'event-loop-01': lesson(5),
              'promises-01': lesson(3),
            },
            review: {
              'variables-01-q1': item('variables-01-q1', 4, 0),
              'promises-01-q2': item('promises-01-q2', 0, 2),
              'promises-01-q3': item('promises-01-q3', 1, 1),
            },
          },
        },
      }),
    );
  });

  await page.goto('/profile');

  await expect(page.getByText('по разделам')).toBeVisible();
  await expect(page.getByLabel(/^сильнее всего: основы, 93%$/i)).toBeVisible();
  await expect(page.getByText(/^ещё не начато: \d+ раздел/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^основы: пройдено 3 из 15 уроков, точность 93%/i }),
  ).toBeVisible();
  // Async: 8 of 10 answers right; promises (3/5) is the weakest topic.
  const asyncRow = page.getByRole('button', {
    name: /^асинхронность: пройдено 2 из 15 уроков, точность 80%, в повторении 2, выучено 0, ошибок 3$/i,
  });
  await asyncRow.click();
  await expect(page).toHaveURL(/\/topic\/promises$/);

  // Weak spots in the workout name their section.
  await page.goto('/workout');
  await expect(page.getByText('слабые места')).toBeVisible();
  await expect(page.getByText(/^\d{2} · асинхронность$/i).first()).toBeVisible();
});

test('reference: search the theory and open a lesson', async ({ page }) => {
  await completeOnboarding(page);

  await page.getByRole('button', { name: /справочник/ }).click();
  await expect(page).toHaveURL(/\/reference$/);
  const search = page.getByRole('textbox', { name: 'поиск по теории' });
  await search.fill('qwertyzzz');
  await expect(page.getByText('ничего не нашлось')).toBeVisible();

  await search.fill('замыкани');
  await expect(page.getByText(/^найдено: \d+ урок/)).toBeVisible();
  // Lessons titled «замыкания…» are ranked first.
  const first = page
    .getByRole('button', { name: /^теория: / })
    .filter({ visible: true })
    .first();
  await expect(first).toHaveAccessibleName(/^теория: замыкания/i);
  await first.click();

  await expect(page).toHaveURL(/\/reference\/[\w-]+$/);
  const lesson = getLesson(new URL(page.url()).pathname.split('/').pop()!);
  expect(lesson.title).toMatch(/^замыкания/i);
  const visible = (text: string) => page.getByText(text).filter({ visible: true }).first();
  await expect(visible(lesson.title)).toBeVisible();
  const text = lesson.theory!.blocks.find(b => b.type === 'text')!.text!;
  await expect(visible(text.replace(/\*\*|`/g, '').slice(0, 40))).toBeVisible();
  await expect(page.getByRole('button', { name: 'запустить код' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'пройти урок' }).click();
  await expect(page).toHaveURL(new RegExp(`/lesson/${lesson.id}$`));
  await expect(page.getByRole('button', { name: /к практике/ })).toBeVisible();
});

test('the page CSP only lets the app talk to its own origin and Firebase', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  const result = await page.evaluate(() =>
    fetch('https://example.com/csp-probe').then(
      () => 'reached',
      () => 'blocked',
    ),
  );
  expect(result).toBe('blocked');
});
