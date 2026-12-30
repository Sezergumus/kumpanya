import { describe, expect, it } from 'vitest';
import { parsePullRequests } from '../src/git/github.js';

const base = {
  number: 7,
  title: 'Add a greeting',
  url: 'https://github.com/o/r/pull/7',
  headRefName: 'kumpanya/add-a-greeting',
  isDraft: false,
  updatedAt: '2026-12-30T10:00:00Z',
  reviewDecision: '',
  statusCheckRollup: [] as object[],
};
const parse = (patch: object) => parsePullRequests(JSON.stringify([{ ...base, ...patch }]), 'p1')[0];

describe('parsePullRequests', () => {
  it('keeps what the list shows', () => {
    expect(parse({})).toEqual({
      projectId: 'p1',
      number: 7,
      title: 'Add a greeting',
      url: 'https://github.com/o/r/pull/7',
      branch: 'kumpanya/add-a-greeting',
      draft: false,
      updatedAt: '2026-12-30T10:00:00Z',
      checks: null,
      review: null,
    });
    expect(parse({ reviewDecision: 'APPROVED' })?.review).toBe('approved');
    expect(parse({ reviewDecision: 'CHANGES_REQUESTED' })?.review).toBe('changes');
    expect(parse({ reviewDecision: 'REVIEW_REQUIRED' })?.review).toBeNull();
  });

  it('sums up check runs and commit statuses', () => {
    const passed = { status: 'COMPLETED', conclusion: 'SUCCESS' };
    const skipped = { status: 'COMPLETED', conclusion: 'SKIPPED' };
    const running = { status: 'IN_PROGRESS', conclusion: '' };
    const checks = (...statusCheckRollup: object[]) => parse({ statusCheckRollup })?.checks;
    expect(checks(passed, skipped, { state: 'SUCCESS' })).toBe('passed');
    expect(checks(passed, running)).toBe('running');
    expect(checks(passed, { state: 'PENDING' })).toBe('running');
    expect(checks(running, { status: 'COMPLETED', conclusion: 'FAILURE' })).toBe('failed');
    expect(checks(passed, { state: 'ERROR' })).toBe('failed');
  });
});
