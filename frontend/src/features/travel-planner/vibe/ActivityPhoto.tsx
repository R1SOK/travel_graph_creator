import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { Info } from 'lucide-react';
import type { Activity } from '@/domain/travel-graph/vibe';
import { photoOptions, type Photo } from './activityPhotos';
import css from './activityPhoto.module.css';

export function ActivityPhoto({ activity, eager }: { activity: Activity; eager?: boolean }) {
  const { city, place } = activity;
  const { theme, fallback } = photoOptions(activity);
  const figure = useRef<HTMLElement>(null);
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    if (eager || nearby || !figure.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearby(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNearby(true);
      },
      { rootMargin: '400px' },
    );
    observer.observe(figure.current);
    return () => observer.disconnect();
  }, [eager, nearby]);
  const { data, isPending } = useQuery({
    queryKey: ['activity-photo', city, place, theme],
    enabled: !!eager || nearby,
    queryFn: async ({ signal }) => {
      const result = await apiClient.get<Photo | null>('/v1/travel/activity-photo', {
        params: { city, place, theme },
        signal,
        timeout: 50000,
      });
      return result.data;
    },
    networkMode: 'always',
    staleTime: (query) =>
      query.state.data?.url && !query.state.data.illustration ? 6 * 60 * 60 * 1000 : 60000,
    retry: false,
  });
  const [failedUrl, setFailedUrl] = useState<string>();
  if (isPending)
    return (
      <figure ref={figure} className={css.photo} aria-hidden>
        <span className={css.loading}>Подбираем фото…</span>
      </figure>
    );
  const photo: Photo = data?.url && data.url !== failedUrl ? data : fallback;
  if (photo.url === failedUrl) return null;
  return (
    <figure ref={figure} className={css.photo}>
      <img
        src={photo.url}
        referrerPolicy="no-referrer"
        alt={photo.illustration ? '' : activity.place}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setFailedUrl(photo.url)}
      />
      {photo.illustration && <span className={css.label}>Иллюстрация</span>}
      <details className={css.credit}>
        <summary aria-label={'Источник фото — ' + activity.place}>
          <Info size={16} />
        </summary>
        <div>
          <a href={photo.source} target="_blank" rel="noopener noreferrer">
            {photo.author} · Wikimedia Commons
          </a>
          <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">
            {photo.license}
          </a>
          {photo.selectedByVision && <span>Фото выбрал GigaChat · </span>}
          <span>Миниатюра с кадрированием</span>
        </div>
      </details>
    </figure>
  );
}
