import { Bike, Camera, MountainSnow, Plane, Sailboat, TrainFront, TreePine } from 'lucide-react';
import type { CSSProperties } from 'react';
import css from './travelIcon.module.css';

function Parasol() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g transform="rotate(19 12 11)">
        <path d="M2 11a10.5 10.5 0 0 1 20 0Q19 9 16 11Q12 9 8 11Q5 9 2 11ZM8 11q0-5 4-7.3Q16 6 16 11M12 4V2m0 8v10" />
      </g>
      <path d="M3 22q6-3 13-1l5 1" />
    </svg>
  );
}

const symbols = [Sailboat, Plane, Parasol, MountainSnow, TreePine, TrainFront, Bike, Camera];

export function TravelIcon({ size = 20, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span aria-hidden="true" className={css.icon} data-busy={busy} style={{ width: size, height: size }}>
      {symbols.map((Symbol, index) => (
        <i key={index} style={{ '--slot': index } as CSSProperties}>
          <Symbol />
        </i>
      ))}
    </span>
  );
}

export function TravelWait({ label }: { label: string }) {
  return (
    <span className={css.wait}>
      <TravelIcon busy size={23} />
      <span key={label}>{label.replace(/…$/, '')}…</span>
    </span>
  );
}
