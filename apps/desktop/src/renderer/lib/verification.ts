import type { VerificationRecord, VerificationVerdict } from '@kumpanya/protocol';

/** True only when the reviewer explicitly passed AND reported zero issues. */
export function isCleanVerificationPass(v: VerificationRecord): boolean {
  return v.verdict === 'pass' && v.issues.length === 0;
}

export function formatVerdictLabel(verdict: VerificationVerdict): string {
  switch (verdict) {
    case 'pass':
      return 'Passed';
    case 'concerns':
      return 'Concerns';
    case 'fail':
      return 'Failed';
  }
}

export function formatInspectorCheckStatus(v: VerificationRecord): string {
  if (isCleanVerificationPass(v)) return 'Passed';
  const count = v.issues.length;
  if (count === 0) {
    return formatVerdictLabel(v.verdict);
  }
  const issueText = `${count} ${count === 1 ? 'issue' : 'issues'}`;
  return v.verdict === 'fail' ? `Failed · ${issueText}` : issueText;
}

export function formatVerificationCardTitle(
  v: VerificationRecord,
  reviewerName: string,
): string {
  if (isCleanVerificationPass(v)) {
    return `${reviewerName} found no issues`;
  }
  const count = v.issues.length;
  if (count === 0) {
    return v.verdict === 'fail'
      ? `${reviewerName} review failed`
      : `${reviewerName} flagged concerns`;
  }
  const issueText = `${count} ${count === 1 ? 'issue' : 'issues'}`;
  if (v.verdict === 'fail') {
    return `${reviewerName} review failed · ${issueText}`;
  }
  return `${reviewerName} found ${issueText}`;
}

export function formatVerificationToastDetail(v: VerificationRecord): string {
  if (isCleanVerificationPass(v)) return 'passed, no issues';
  const count = v.issues.length;
  if (count === 0) {
    return v.verdict === 'fail' ? 'failed' : 'concerns';
  }
  const findingText = `${count} ${count === 1 ? 'finding' : 'findings'}`;
  if (v.verdict === 'fail') return `failed · ${findingText}`;
  if (v.verdict === 'concerns') return `concerns · ${findingText}`;
  return findingText;
}
