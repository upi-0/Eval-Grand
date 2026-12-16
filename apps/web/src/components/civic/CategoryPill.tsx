import type { IncidentCategory } from '../../types/core';

const HAZARD_SET = new Set<IncidentCategory>(['Bencana Alam', 'Tanah Longsor', 'Banjir']);
const WORKS_SET = new Set<IncidentCategory>(['Kerusakan Infrastruktur', 'Kecelakaan']);
const LEGAL_SET = new Set<IncidentCategory>(['Kriminalitas', 'Sosial']);

function getDotColor(cat: IncidentCategory): string {
  if (HAZARD_SET.has(cat)) return 'var(--color-error)';
  if (WORKS_SET.has(cat)) return 'var(--color-warning)';
  if (LEGAL_SET.has(cat)) return 'var(--color-info)';
  return 'var(--eg-teal-ink)';
}

interface CategoryPillProps {
  category: IncidentCategory;
  variant?: 'inline' | 'chip';
}

export function CategoryPill({ category, variant = 'inline' }: CategoryPillProps) {
  if (variant === 'chip') {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '3px 8px',
          borderRadius: 'var(--radius-inner)',
          background: 'var(--color-background-muted)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text-primary)',
          fontSize: 12,
          fontWeight: 500,
          whiteSpace: 'nowrap',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: 9999,
            background: getDotColor(category),
            flexShrink: 0,
          }}
        />
        {category}
      </span>
    );
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        color: 'var(--color-text-secondary)',
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: 9999,
          background: getDotColor(category),
          flexShrink: 0,
        }}
      />
      {category}
    </span>
  );
}
