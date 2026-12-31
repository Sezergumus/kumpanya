import React, { useEffect, useState } from 'react';
import { PROVIDER_LABELS, type DetectedCli } from '@kumpanya/protocol';
import type { AppInfo, UpdateState } from '../env';
import { RELEASES, useUpdateState } from '../lib/updates';
import { useFlash } from '../lib/useFlash';
import { BrandMark } from './BrandMark';
import { Button } from './Button';

function describeUpdate({ status, next, percent }: UpdateState): string {
  switch (status) {
    case 'off':
      return 'This copy does not update itself';
    case 'idle':
      return 'New versions are downloaded by themselves';
    case 'checking':
      return 'Looking for a new version…';
    case 'latest':
      return 'You have the newest version';
    case 'downloading':
      return `Downloading version ${next}, ${percent ?? 0}%`;
    case 'ready':
      return `Version ${next} is ready. It is installed when you restart or close Kumpanya.`;
    case 'failed':
      return 'Could not look for a new version. Check your connection and try again.';
  }
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          {title}
        </div>
        <div className="mt-0.5 text-[12px] [overflow-wrap:anywhere]" style={{ color: 'var(--mu)' }}>
          {hint}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

export function AboutSettings({ clis }: { clis: DetectedCli[] }) {
  const host = window.kumpanyaHost;
  const update = useUpdateState();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [copied, flashCopied] = useFlash();

  useEffect(() => {
    void host?.getAppInfo().then(setInfo);
  }, [host]);

  const copyDetails = async () => {
    if (!info) return;
    const lines = [
      `Kumpanya ${info.version}`,
      info.system,
      ...clis.filter((cli) => cli.installed).map((cli) => `${PROVIDER_LABELS[cli.id]} ${cli.version ?? ''}`.trim()),
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    flashCopied();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-4 pb-5">
        <div>
          <BrandMark size={32} withWordmark />
          <div className="mt-2 text-[12px] tabular-nums" style={{ color: 'var(--mu)' }}>
            Version {info?.version ?? ''}
          </div>
        </div>
      </div>

      <div className="space-y-4 border-t py-5" style={{ borderColor: 'var(--ln)' }}>
        <Row title="Updates" hint={describeUpdate(update)}>
          {update.status === 'ready' ? (
            <Button variant="primary" onClick={() => void host?.updates.install()}>
              Restart
            </Button>
          ) : (
            update.status !== 'off' && (
              <Button
                disabled={update.status === 'checking' || update.status === 'downloading'}
                onClick={() => void host?.updates.check()}
              >
                Check for updates
              </Button>
            )
          )}
        </Row>
        <Row title="Details for a bug report" hint="Versions of Kumpanya, your system and the CLIs. Nothing from your projects.">
          <Button disabled={!info} onClick={() => void copyDetails()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </Row>
        <Row title="Your data" hint={info?.dataFolder ?? ''}>
          <Button disabled={!info} onClick={() => info && void host?.openPath(info.dataFolder)}>
            Open folder
          </Button>
        </Row>
      </div>

      <section className="border-t pt-5" style={{ borderColor: 'var(--ln)' }}>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h4 className="text-[12px] font-[550]" style={{ color: 'var(--mu)' }}>
            What's new
          </h4>
          {info?.releasesUrl && (
            <a
              href={info.releasesUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] hover:underline"
              style={{ color: 'var(--ac-fg)' }}
            >
              All versions
            </a>
          )}
        </div>
        <div className="space-y-5">
          {RELEASES.map((release) => (
            <div key={release.version} className="text-[13px] leading-[1.5]" style={{ color: 'var(--ink)' }}>
              <div className="font-medium tabular-nums">{release.version}</div>
              {release.intro && <p className="mt-1">{release.intro}</p>}
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {release.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
