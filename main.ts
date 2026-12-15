import { createStrategy } from './strategy.ts';
import { runBot } from './vendor/makefun-bot.ts';

await runBot(createStrategy());
