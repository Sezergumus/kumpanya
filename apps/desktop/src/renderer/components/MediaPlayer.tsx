import React, { useRef, useState } from 'react';
import { Maximize2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { IconButton } from './Button';
import { Slider } from './Slider';

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return '0:00';
  const whole = Math.floor(seconds);
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const shown = parts[0]! > 0 ? parts : parts.slice(1);
  return shown.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join(':');
}

/** Plays a video or a sound with our own buttons. */
export function MediaPlayer({ kind, src, onError }: { kind: 'video' | 'audio'; src: string; onError: () => void }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);

  const toggle = () => {
    const media = ref.current;
    if (!media) return;
    // A file that cannot be played reports it through onError.
    if (media.paused) void media.play().catch(() => undefined);
    else media.pause();
  };
  const events = {
    ref,
    src,
    muted,
    onError,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onTimeUpdate: () => setTime(ref.current?.currentTime ?? 0),
    onDurationChange: () => setLength(ref.current?.duration ?? 0),
  };
  const canSeek = Number.isFinite(length) && length > 0;

  return (
    <div className={`flex min-h-0 w-full flex-col items-center gap-2 ${kind === 'audio' ? 'max-w-[460px]' : 'h-full justify-center'}`}>
      {kind === 'video' ? (
        <video {...events} onClick={toggle} className="min-h-0 max-w-full rounded-[8px]" />
      ) : (
        <audio {...events} />
      )}
      <div
        className="flex w-full max-w-[560px] shrink-0 items-center gap-2 rounded-[12px] border px-2 py-1.5"
        style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)' }}
      >
        <IconButton aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? <Pause size={16} strokeWidth={1.7} /> : <Play size={16} strokeWidth={1.7} />}
        </IconButton>
        <Slider
          aria-label="Position"
          aria-valuetext={formatSeconds(time)}
          min={0}
          max={canSeek ? length : 1}
          step={0.1}
          value={time}
          disabled={!canSeek}
          onChange={(at) => {
            setTime(at);
            if (ref.current) ref.current.currentTime = at;
          }}
          className="min-w-0 flex-1"
        />
        <span className="shrink-0 text-[12px] tabular-nums" style={{ color: 'var(--mu)' }}>
          {formatSeconds(time)} / {formatSeconds(length)}
        </span>
        <IconButton aria-label={muted ? 'Sound on' : 'Sound off'} onClick={() => setMuted(!muted)}>
          {muted ? <VolumeX size={16} strokeWidth={1.7} /> : <Volume2 size={16} strokeWidth={1.7} />}
        </IconButton>
        {kind === 'video' && (
          <IconButton aria-label="Full screen" onClick={() => void ref.current?.requestFullscreen()}>
            <Maximize2 size={14} strokeWidth={1.7} />
          </IconButton>
        )}
      </div>
    </div>
  );
}
