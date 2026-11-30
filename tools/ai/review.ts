/**
 * Checks every lesson question with Claude through the Message Batches API (half price)
 * and writes a report of the problems it finds. Billed to the API key in ANTHROPIC_API_KEY.
 *
 *   npm run review                         all sections
 *   npm run review -- --section async      one section (content/async.json)
 *   npm run review -- --limit 5            only the first 5 questions, for a cheap test
 *
 * A batch usually finishes within an hour. If you stop the script, run it again:
 * it picks up the batch it started (out/batch.json). --new starts a fresh one.
 */
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODEL = process.env.REVIEW_MODEL ?? 'claude-opus-5-5';
// Batch prices are half the standard ones (Claude Opus 5.5: $4 / $20 per million tokens).
const PRICE_IN = 2 / 1e6;
const PRICE_OUT = 10 / 1e6;

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const outDir = join(here, 'out');
const stateFile = join(outDir, 'batch.json');

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const section = flag('--section');
const limit = flag('--limit') ? Number(flag('--limit')) : undefined;
const fresh = args.includes('--new');

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('не задан ANTHROPIC_API_KEY. в PowerShell: $env:ANTHROPIC_API_KEY="ключ"');
  process.exit(1);
}
const client = new Anthropic();

interface Item {
  id: string;
  file: string;
  lessonTitle: string;
  question: Record<string, unknown>;
}

function loadQuestions(): Item[] {
  const contentDir = join(repo, 'content');
  const files = readdirSync(contentDir).filter(
    f => f.endsWith('.json') && !['sections.json', 'published-ids.json'].includes(f),
  );
  const items: Item[] = [];
  for (const file of files) {
    if (section && file !== `${section}.json`) continue;
    const data = JSON.parse(readFileSync(join(contentDir, file), 'utf8'));
    for (const lesson of data.lessons) {
      for (const question of lesson.questions) {
        items.push({ id: question.id, file, lessonTitle: lesson.title, question });
      }
    }
  }
  return limit ? items.slice(0, limit) : items;
}

const SYSTEM = `ты редактор заданий в приложении для изучения JavaScript. тебе дают одно задание в JSON. найди в нём настоящие проблемы, которые помешают ученику:
- неверный ответ или неверное пояснение (проверь код в голове внимательно)
- больше одного защитимого правильного варианта, или задание можно понять двумя способами
- варианты, которые отличаются только пробелами, кавычками или регистром, если это не суть вопроса
- пояснение не объясняет, почему ответ такой, или противоречит вариантам
- ошибки в русском языке
- нарушение стиля: всё со строчной буквы (кроме терминов и кода), без длинных тире «—», без точки в конце абзаца

не придирайся к мелочам вкуса. если проблем нет, верни пустой список. варианты в приложении перемешиваются, поле correct это индекс правильного.

правила формата заданий из репозитория:

${readFileSync(join(repo, 'content', 'README.md'), 'utf8')}`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['issues'],
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'problem', 'fix'],
        properties: {
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          problem: { type: 'string' },
          fix: { type: 'string' },
        },
      },
    },
  },
};

async function createBatch(items: Item[]): Promise<string> {
  const batch = await client.messages.batches.create({
    requests: items.map(item => ({
      custom_id: item.id,
      params: {
        model: MODEL,
        max_tokens: 16000,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [
          {
            role: 'user',
            content: `урок «${item.lessonTitle}» (${item.file})\n\n${JSON.stringify(item.question, null, 2)}`,
          },
        ],
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      },
    })),
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ id: batch.id, items }, null, 2));
  return batch.id;
}

async function main() {
  let state: { id: string; items: Item[] } | null =
    !fresh && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
  if (state) {
    console.log(`продолжаю батч ${state.id} (${state.items.length} заданий). новый: --new`);
  } else {
    const items = loadQuestions();
    if (items.length === 0) throw new Error('заданий не найдено, проверь --section');
    const id = await createBatch(items);
    state = { id, items };
    console.log(`отправил ${items.length} заданий, батч ${id}. обычно это занимает до часа`);
  }

  for (;;) {
    const batch = await client.messages.batches.retrieve(state.id);
    if (batch.processing_status === 'ended') break;
    const c = batch.request_counts;
    console.log(
      `${new Date().toLocaleTimeString()} в работе ${c.processing}, готово ${c.succeeded}`,
    );
    await new Promise(r => setTimeout(r, 60_000));
  }

  const byId = new Map(state.items.map(i => [i.id, i]));
  const found: { item: Item; severity: string; problem: string; fix: string }[] = [];
  const failed: string[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  for await (const result of await client.messages.batches.results(state.id)) {
    const item = byId.get(result.custom_id);
    if (!item) continue;
    if (result.result.type !== 'succeeded') {
      failed.push(result.custom_id);
      continue;
    }
    const message = result.result.message;
    tokensIn +=
      message.usage.input_tokens +
      (message.usage.cache_creation_input_tokens ?? 0) +
      (message.usage.cache_read_input_tokens ?? 0) * 0.1;
    tokensOut += message.usage.output_tokens;
    const text = message.content.find(b => b.type === 'text');
    if (message.stop_reason === 'refusal' || !text || text.type !== 'text') {
      failed.push(result.custom_id);
      continue;
    }
    try {
      for (const issue of JSON.parse(text.text).issues) found.push({ item, ...issue });
    } catch {
      failed.push(result.custom_id);
    }
  }

  const order = { high: 0, medium: 1, low: 2 } as Record<string, number>;
  found.sort((a, b) => order[a.severity] - order[b.severity] || a.item.id.localeCompare(b.item.id));
  const lines = [
    `# проверка заданий`,
    '',
    `проверено: ${state.items.length}, проблем: ${found.length}, не удалось проверить: ${failed.length}`,
    '',
    ...found.map(
      f =>
        `- **${f.severity}** \`${f.item.id}\` (${f.item.file}): ${f.problem}\n  исправить: ${f.fix}`,
    ),
    ...(failed.length ? ['', `не удалось проверить: ${failed.join(', ')}`] : []),
    '',
  ];
  const report = join(outDir, `review-${state.id}.md`);
  writeFileSync(report, lines.join('\n'));
  console.log(`\nпроблем: ${found.length}. отчёт: ${report}`);
  console.log(`примерная стоимость: $${(tokensIn * PRICE_IN + tokensOut * PRICE_OUT).toFixed(2)}`);
  console.log(
    'дальше можно отдать отчёт агенту: npm run agent -- "исправь задания по отчёту tools/ai/out/..."',
  );
}

main().catch(error => {
  console.error(
    error instanceof Anthropic.APIError ? `ошибка API ${error.status}: ${error.message}` : error,
  );
  process.exit(1);
});
