import { findRisks, getApprovalReasons } from '@kumpanya/protocol';
import { describe, expect, it } from 'vitest';

describe('risks', () => {
  it('knows risky files by their names', () => {
    expect(findRisks(['db/migrations/004.ts', 'src\\pages\\userLogin.tsx'])).toEqual(['database', 'access']);
    expect(findRisks(['src/billing/index.ts', '.env.local'])).toEqual(['payments', 'secrets']);
    expect(findRisks(['.github/workflows/ci.yml', 'Dockerfile'])).toEqual(['release']);
  });

  it('leaves everyday files alone', () => {
    const files = ['src/author.ts', 'docs/auth.md', 'src/login.test.ts', '.env.example', 'src/keys.ts', 'src/**'];
    expect(findRisks(files)).toEqual([]);
  });

  it('calls a plan big for its risks, its size or a guess, not for its bots', () => {
    const jobs = (count: number, risks?: string[]) =>
      Array.from({ length: count }, () => ({ botId: crypto.randomUUID(), risks })) as never;
    expect(getApprovalReasons({ subtasks: jobs(3), assumptions: [] }).isBig).toBe(false);
    expect(getApprovalReasons({ subtasks: jobs(4), assumptions: [] }).tooManyJobs).toBe(true);
    expect(getApprovalReasons({ subtasks: jobs(1, ['payments']), assumptions: [] }).isBig).toBe(true);
    expect(getApprovalReasons({ subtasks: jobs(1), assumptions: ['English only'] }).isBig).toBe(true);
  });
});
