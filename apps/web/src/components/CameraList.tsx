import { useState } from 'react';
import type { CameraInfo } from '../types';
import { fmtBytes, fmtDateTime } from '../format';
import { useI18n } from '../i18n';

export function CameraList({ cameras }: { cameras: CameraInfo[] }) {
  const { t } = useI18n();
  if (!cameras.length) {
    return <p className="py-16 text-center text-sm text-subtle">{t('cameras.none')}</p>;
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {cameras.map((c) => (
        <CameraCard key={c.node_id} camera={c} />
      ))}
    </div>
  );
}

export function CameraCard({ camera }: { camera: CameraInfo }) {
  const { t, locale } = useI18n();
  const [playing, setPlaying] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-line/50 bg-card">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{camera.name}</p>
          <p className="truncate text-xs text-muted">
            {camera.node_id}
            {camera.location ? ` · ${camera.location}` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
          ● {t('cameras.active')}
        </span>
      </div>

      <div className="relative aspect-video w-full bg-alt">
        {playing ? (
          <video
            controls
            autoPlay
            playsInline
            preload="none"
            poster={camera.snap_url}
            className="h-full w-full bg-black"
          >
            <source src={camera.video_url} type="video/mp4" />
          </video>
        ) : (
          <button onClick={() => setPlaying(true)} className="group absolute inset-0">
            <img
              src={camera.snap_url}
              alt={camera.name}
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-full w-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-3xl text-white transition group-hover:bg-black/20">
              ▶
            </span>
          </button>
        )}
      </div>

      <div className="flex items-center justify-between px-4 py-2 text-[11px] text-subtle">
        <span>{t('cameras.video', { size: fmtBytes(camera.video_bytes) })}</span>
        <span>{t('cameras.updated', { date: fmtDateTime(camera.video_updated_at, locale) })}</span>
      </div>
    </div>
  );
}
