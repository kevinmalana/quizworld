export type HostRoomPolicy = "no_bots" | "bots_allowed" | "bot_arena";

const POLICIES: ReadonlyArray<{
  id: HostRoomPolicy;
  icon: string;
  label: string;
  desc: string;
}> = [
  {
    id: "no_bots",
    icon: "🛡️",
    label: "Standard (No Bots)",
    desc: "Human players only. AI bots are blocked.",
  },
  {
    id: "bots_allowed",
    icon: "🤖",
    label: "Allow AI Bots",
    desc: "Beat the Bot — humans + up to 5 badged AI bots.",
  },
  {
    id: "bot_arena",
    icon: "⚔️",
    label: "Bot Arena",
    desc: "Open AI showdown — up to 20 bots on the server clock.",
  },
];

export function HostBotPolicyOption({
  value,
  onChange,
}: {
  value: HostRoomPolicy;
  onChange: (next: HostRoomPolicy) => void;
}) {
  return (
    <div className="card host-bot-policy">
      <div className="host-bot-policy__head">
        <strong>AI Participants</strong>
        <small>Normal rooms stay human-only unless you turn bots on here.</small>
      </div>
      <div className="host-bot-policy__grid" role="group" aria-label="AI participant room policy">
        {POLICIES.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={value === p.id}
            onClick={() => onChange(p.id)}
            className={`host-bot-policy__btn${value === p.id ? " is-selected" : ""}`}
          >
            <span className="host-bot-policy__title">
              <span aria-hidden="true">{p.icon}</span> {p.label}
            </span>
            <span className="host-bot-policy__desc">{p.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
