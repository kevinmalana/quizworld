/* A turning world with the four live-game answer shapes in orbit.
   Each ellipse is a pair of meridians; scaling it by the cosine of its angle
   turns the globe, so every loop ends exactly where it began. Decorative. */
const MERIDIANS = [0, 1, 2, 3, 4, 5];
const PARALLELS = [-60, -30, 0, 30, 60];
const RADIUS = 250;

const ORBITERS = [
  ["triangle", <path key="s" d="M0-30 32 26H-32Z" />],
  ["diamond", <path key="s" d="M0-34 34 0 0 34-34 0Z" />],
  ["circle", <circle key="s" r="29" />],
  ["square", <rect key="s" x="-27" y="-27" width="54" height="54" rx="7" />],
] as const;

export function StageGlobe() {
  return (
    <svg className="stage-globe" viewBox="-400 -330 800 660" aria-hidden="true" focusable="false">
      <g transform="rotate(-16)">
        <circle className="globe-body" r={RADIUS} />
        {PARALLELS.map((degrees) => {
          const angle = (degrees * Math.PI) / 180;
          const half = Math.round(RADIUS * Math.cos(angle));
          const y = Math.round(RADIUS * Math.sin(angle));
          return <path key={degrees} className="globe-line" d={`M${-half} ${y}H${half}`} />;
        })}
        {MERIDIANS.map((index) => (
          <ellipse key={index} className="globe-line globe-meridian" rx={RADIUS} ry={RADIUS}
            style={{ animationDelay: `${index * -4}s` }} />
        ))}
        {ORBITERS.map(([name, shape], index) => {
          const delay = index * -7;
          return (
            <g key={name} className="orbit-x" style={{ animationDelay: `${delay}s` }}>
              <g className="orbit-y" style={{ animationDelay: `${delay - 7}s` }}>
                <g className={`orbit-shape orbit-shape--${name}`} transform="rotate(16)">{shape}</g>
              </g>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
