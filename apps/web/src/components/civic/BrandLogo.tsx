
interface BrandLogoProps {
  variant?: 'lockup' | 'mark';
  inverted?: boolean;
  height?: number;
}

export function BrandLogo({ variant = 'lockup', inverted = false, height = 30 }: BrandLogoProps) {
  const markSrc = inverted ? '/brand/logo-mark-dark.svg' : '/brand/logo-mark.svg';

  if (variant === 'mark') {
    return (
      <img
        src={markSrc}
        alt="Eval Grand"
        style={{ height, width: 'auto', display: 'block' }}
      />
    );
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <img
        src={markSrc}
        alt=""
        aria-hidden="true"
        style={{ height, width: 'auto', display: 'block' }}
      />
      <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 3 }}>
        <span
          style={{
            fontFamily: 'var(--eg-font-heading)',
            fontWeight: 800,
            fontSize: Math.round(height * 0.62),
            lineHeight: 1,
            letterSpacing: '-0.025em',
            color: inverted ? '#EEF3FA' : 'var(--color-text-primary)',
          }}
        >
          Eval Grand
        </span>
        <span className="eg-dual-bar" aria-hidden="true">
          <span className="eg-dual-bar-teal" style={{ width: Math.round(height * 1.35), height: 3 }} />
          <span className="eg-dual-bar-amber" style={{ width: Math.round(height * 0.55), height: 3 }} />
        </span>
      </span>
    </span>
  );
}
