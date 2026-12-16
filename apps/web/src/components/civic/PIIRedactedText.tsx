import React from 'react';

interface PIIRedactedTextProps {
  text: string;
  clampLines?: number;
}

const REDACT_REGEX = /(\[[A-Z0-9.\s_-]*(?:TEREDAKSI|REDACTED)[A-Z0-9.\s_-]*\])/g;

export function PIIRedactedText({ text, clampLines }: PIIRedactedTextProps) {
  const parts = (text || '').split(REDACT_REGEX);

  return (
    <span
      style={
        clampLines
          ? {
              display: '-webkit-box',
              WebkitLineClamp: clampLines,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }
          : undefined
      }
    >
      {parts.map((part, idx) => {
        if (REDACT_REGEX.test(part)) {
          REDACT_REGEX.lastIndex = 0;
          return (
            <span
              key={idx}
              className="eg-mono"
              title="Identitas pribadi disamarkan sesuai standar redaksi PII Eval Grand"
              style={{
                display: 'inline-block',
                fontSize: '0.82em',
                padding: '1px 6px',
                margin: '0 2px',
                borderRadius: 'var(--radius-inner)',
                background: 'var(--color-background-muted)',
                border: '1px solid var(--color-border-emphasized)',
                color: 'var(--color-text-secondary)',
                fontWeight: 500,
              }}
            >
              {part}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}
