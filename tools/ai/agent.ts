/**
 * Runs one development task with the Claude Agent SDK (the Claude Code engine as a library),
 * billed to the API key in ANTHROPIC_API_KEY.
 *
 *   npm run agent -- "поищи баги в src/domain"
 *
 * Env: AGENT_MODEL (default claude-opus-5-5), AGENT_BUDGET in USD (default 20).
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const task = process.argv.slice(2).join(' ').trim();
if (!task) {
  console.error('напиши задачу: npm run agent -- "что сделать"');
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('не задан ANTHROPIC_API_KEY. в PowerShell: $env:ANTHROPIC_API_KEY="ключ"');
  process.exit(1);
}

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const model = process.env.AGENT_MODEL ?? 'claude-opus-5-5';
const budget = Number(process.env.AGENT_BUDGET ?? 20);

console.log(`задача: ${task}\nмодель: ${model}, лимит: $${budget}, папка: ${repo}\n`);

for await (const message of query({
  prompt: task,
  options: {
    cwd: repo,
    model,
    maxBudgetUsd: budget,
    // CLAUDE.md and the repo's .claude settings, but not the user's personal ones.
    settingSources: ['project'],
    systemPrompt: {
      type: 'preset',
      preset: 'claude_code',
      append:
        'ты работаешь без человека рядом: не задавай вопросов, решай сам по CLAUDE.md. ' +
        'работай в новой git-ветке, в конце закоммить и сделай git push, PR человек откроет сам. ' +
        'в конце коротко по-русски: что сделано, что проверено, что осталось',
    },
    // Anything not listed here is refused instead of waiting for a prompt nobody answers.
    permissionMode: 'dontAsk',
    allowedTools: [
      'Read',
      'Edit',
      'Write',
      'Glob',
      'Grep',
      'TodoWrite',
      'Bash(npm:*)',
      'Bash(npx:*)',
      'Bash(node:*)',
      'Bash(git:*)',
    ],
  },
})) {
  if (message.type === 'assistant') {
    for (const block of message.message.content) {
      if (block.type === 'text' && block.text.trim()) console.log(block.text.trim() + '\n');
      if (block.type === 'tool_use') console.log(`  → ${block.name}`);
    }
  } else if (message.type === 'result') {
    console.log(
      `\n${message.subtype === 'success' ? 'готово' : `остановлено: ${message.subtype}`}`,
    );
    console.log(`стоимость: $${message.total_cost_usd.toFixed(2)}`);
  }
}
