import React from 'react';
import type { KumpanyaPlatform } from '../env';
import { middleRef } from '../lib/middle';
import { isMac } from '../lib/shortcuts';
import { Backdrop } from './Backdrop';
import { WindowControls } from './TitleBar';

/** The empty window frame, shown while the daemon connects. Matches Sidebar and TitleBar. */
export function StartFrame({ platform }: { platform: KumpanyaPlatform }) {
  const mac = isMac(platform);
  return (
    <div className="relative flex h-screen w-screen" style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}>
      <Backdrop quiet />
      <div
        className="kumpanya-sidebar relative w-[252px] shrink-0 border-r lg:w-[288px]"
        style={{ backgroundColor: 'var(--side-bg)', borderColor: 'var(--ln)' }}
      >
        <div className={`app-drag flex h-[48px] items-center ${mac ? 'pl-[76px]' : 'pl-4'}`}>
          <span className="text-[14px] font-semibold tracking-[-0.02em] select-none">Kumpanya</span>
        </div>
      </div>
      <div ref={middleRef} className="relative min-w-0 flex-1">
        <div
          className="app-drag flex h-[48px] items-center justify-end border-b"
          style={{ background: 'var(--head-bg)', borderColor: 'var(--ln)' }}
        >
          {!mac && window.kumpanyaHost?.closeWindow && <WindowControls />}
        </div>
      </div>
    </div>
  );
}
