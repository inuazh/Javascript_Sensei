/**
 * Interactive chat with the Claude Agent SDK (the Claude Code engine as a library),
 * billed to the API key in ANTHROPIC_API_KEY. Works in any folder, not only this repo.
 *
 *   npm run chat                          # this repo
 *   npm run chat -- "D:/projects/other"   # any other folder
 *
 * Env: AGENT_MODEL (default claude-opus-5-5), AGENT_BUDGET in USD for the whole chat (default 20).
 */
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

if (!process.env.ANTHROPIC_API_KEY) {
  console.error(
    'не задан ANTHROPIC_API_KEY\n' +
      '  PowerShell: $env:ANTHROPIC_API_KEY="ключ"\n' +
      '  Git Bash:   read -rs ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY',
  );
  process.exit(1);
}

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const target = process.argv.slice(2).join(' ').trim();
// npm sets INIT_CWD to the folder the command was typed in, even with --prefix.
const cwd = target ? resolve(process.env.INIT_CWD ?? process.cwd(), target) : repo;
if (!existsSync(cwd)) {
  console.error(`нет такой папки: ${cwd}`);
  process.exit(1);
}
const model = process.env.AGENT_MODEL ?? 'claude-opus-5-5';
const budget = Number(process.env.AGENT_BUDGET ?? 20);

// One reader for both chat lines and permission answers. Lines are queued,
// so piped input works the same as typing.
const rl = createInterface({ input: process.stdin, output: process.stdout });
const lines: string[] = [];
let waiting: ((line: string | null) => void) | null = null;
let closed = false;
rl.on('line', line => {
  if (waiting) {
    const give = waiting;
    waiting = null;
    give(line);
  } else lines.push(line);
});
rl.on('close', () => {
  closed = true;
  waiting?.(null);
});

function nextLine(prompt: string): Promise<string | null> {
  process.stdout.write(prompt);
  const queued = lines.shift();
  if (queued !== undefined) return Promise.resolve(queued);
  if (closed) return Promise.resolve(null);
  return new Promise(give => {
    waiting = give;
  });
}

// Tools that only read or search: allowed without a question.
const NO_ASK = new Set(['Read', 'Glob', 'Grep', 'TodoWrite', 'WebSearch', 'WebFetch']);

let midLine = false;
function say(text: string) {
  if (midLine) process.stdout.write('\n');
  midLine = false;
  console.log(text);
}

let turnRunning = false;
let endTurn: () => void = () => {};

async function* userTurns(): AsyncGenerator<SDKUserMessage> {
  for (;;) {
    const line = await nextLine('\n> ');
    if (line === null || line.trim() === '/exit') return;
    if (!line.trim()) continue;
    const done = new Promise<void>(finish => {
      endTurn = finish;
    });
    turnRunning = true;
    yield {
      type: 'user',
      message: { role: 'user', content: line },
      parent_tool_use_id: null,
    };
    await done;
    turnRunning = false;
  }
}

function describe(input: Record<string, unknown>): string {
  const detail = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query;
  return typeof detail === 'string' ? detail.split('\n')[0].slice(0, 120) : '';
}

console.log(
  `модель: ${model}, лимит на весь чат: $${budget}, папка: ${cwd}\n` +
    'пиши сообщение и жми Enter. /exit или Ctrl+C: выйти, Ctrl+C во время ответа: прервать ответ',
);

const chat = query({
  prompt: userTurns(),
  options: {
    cwd,
    model,
    maxBudgetUsd: budget,
    // CLAUDE.md and the folder's .claude settings, but not the user's personal ones.
    settingSources: ['project'],
    systemPrompt: { type: 'preset', preset: 'claude_code' },
    includePartialMessages: true,
    // File edits inside the folder go through, everything else not listed below asks first.
    permissionMode: 'acceptEdits',
    allowedTools: ['Bash(npm:*)', 'Bash(npx:*)', 'Bash(node:*)', 'Bash(git:*)'],
    canUseTool: async (toolName, input, { suggestions }) => {
      if (NO_ASK.has(toolName)) return { behavior: 'allow' };
      say(`\nнужно разрешение: ${toolName} ${describe(input)}`);
      const answer = (await nextLine('разрешить? y: да, a: всегда, n: нет > '))
        ?.trim()
        .toLowerCase();
      if (answer === 'a') return { behavior: 'allow', updatedPermissions: suggestions };
      if (answer === 'y' || answer === 'д') return { behavior: 'allow' };
      return { behavior: 'deny', message: 'пользователь не разрешил' };
    },
  },
});

rl.on('SIGINT', () => {
  if (turnRunning) void chat.interrupt();
  else rl.close();
});

let cost = 0;
for await (const message of chat) {
  if (message.type === 'stream_event') {
    // Text of the main agent as it is typed; subagents stay quiet.
    const event = message.event;
    if (
      message.parent_tool_use_id === null &&
      event.type === 'content_block_delta' &&
      event.delta.type === 'text_delta'
    ) {
      process.stdout.write(event.delta.text);
      midLine = !event.delta.text.endsWith('\n');
    }
  } else if (message.type === 'assistant') {
    for (const block of message.message.content) {
      if (block.type === 'tool_use') {
        say(`  → ${block.name} ${describe(block.input as Record<string, unknown>)}`);
      }
    }
  } else if (message.type === 'result') {
    cost = message.total_cost_usd;
    if (message.subtype !== 'success') say(`остановлено: ${message.subtype}`);
    say(`[потрачено за чат: $${cost.toFixed(2)}]`);
    endTurn();
  }
}

rl.close();
say(`итого: $${cost.toFixed(2)}`);
process.exit(0);
