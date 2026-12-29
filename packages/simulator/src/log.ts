import type { Issue } from './types';

/** Where the program is, and everything found wrong so far. */
export class Log {
  /** Seconds into the job. */
  time = 0;
  /** Line of the program, counted from 1. 0 for what shows only at the end. */
  line = 0;
  private readonly issues = new Map<string, Issue>();

  /** The same thing is kept once, with where it first happened and how often. */
  report(level: Issue['level'], code: Issue['code'], more: Partial<Issue> = {}, when = this.time): void {
    const key = [code, more.moving, more.obstacle, more.detail].join('|');
    const seen = this.issues.get(key);
    if (seen) seen.count++;
    else this.issues.set(key, { level, code, line: this.line, time: when, count: 1, ...more });
  }

  /** Problems first. */
  all(): Issue[] {
    return [...this.issues.values()].sort((a, b) => a.level.localeCompare(b.level));
  }
}
