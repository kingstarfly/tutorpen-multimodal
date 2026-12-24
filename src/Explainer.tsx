import { X } from 'lucide-react';

/**
 * A short animated picture of "a part of a part", on a different example from
 * both questions so it teaches the idea without giving an answer away.
 */
export function Explainer({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Animated explanation"
    >
      <div className="explainer">
        <button
          className="icon-button close"
          onClick={onClose}
          aria-label="Close explanation"
        >
          <X size={20} />
        </button>
        <h2 className="handwriting">Half of two fifths</h2>
        <svg viewBox="0 0 500 220" className="explainer-art" aria-hidden="true">
          <rect x="10" y="20" width="480" height="160" className="bar" />
          {[1, 2, 3, 4].map((i) => (
            <line
              key={i}
              x1={10 + i * 96}
              y1="20"
              x2={10 + i * 96}
              y2="180"
              className="cut"
            />
          ))}
          <rect
            x="10"
            y="20"
            width="192"
            height="160"
            className="shade step-1"
          />
          <line x1="10" y1="100" x2="490" y2="100" className="cut step-2" />
          <rect
            x="10"
            y="20"
            width="192"
            height="80"
            className="shade-strong step-3"
          />
        </svg>
        <ol className="explainer-steps">
          <li className="step-1">Shade two fifths of the bar.</li>
          <li className="step-2">
            Cut every fifth in half. Count the small parts now.
          </li>
          <li className="step-3">
            Half of the shaded piece is this many small parts.
          </li>
        </ol>
        <p className="muted">Now try the same picture for your question.</p>
      </div>
    </div>
  );
}
