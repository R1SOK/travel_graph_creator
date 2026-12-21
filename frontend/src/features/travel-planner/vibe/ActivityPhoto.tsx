import { useState } from 'react';
import { Info } from 'lucide-react';
import type { Activity } from '@/domain/travel-graph/vibe';
import { activityPhoto } from './activityPhotos';
import css from './activityPhoto.module.css';

export function ActivityPhoto({ activity, eager }: { activity: Activity; eager?: boolean }) {
  const photo = activityPhoto(activity);
  const [failedFile, setFailedFile] = useState<string>();
  if (failedFile === photo.file) return null;
  return (
    <figure className={css.photo}>
      <img
        src={'/travel-images/activities/' + photo.file}
        alt={photo.illustration ? '' : activity.place}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setFailedFile(photo.file)}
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
          <span>Миниатюра с кадрированием</span>
        </div>
      </details>
    </figure>
  );
}
