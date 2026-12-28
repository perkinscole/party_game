import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Content { prompts: string[]; botAnswers: string[] }

function lines(file: string): string[] {
  return readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

export function loadContent(dir: string): Content {
  return {
    prompts: lines(join(dir, 'prompts.txt')),
    botAnswers: lines(join(dir, 'bot-answers.txt')),
  };
}
