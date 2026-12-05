import { Pill } from "./ui.jsx";
import { BATCH_STATUS_NAMES, PROPOSAL_STATUS_NAMES, STATUS_NAMES, batchTone, cartonBadges, statusTone } from "../lib/format.js";

export const StatusPill = ({ status }) => <Pill tone={statusTone(status)}>{STATUS_NAMES[status]}</Pill>;
export const BatchPill = ({ status }) => <Pill tone={batchTone(status)}>{BATCH_STATUS_NAMES[status]}</Pill>;
export const ProposalPill = ({ status }) => (
  <Pill tone={["blue", "green", "amber", "slate"][status]}>{PROPOSAL_STATUS_NAMES[status]}</Pill>
);
export function CartonPills({ carton, batch, mfr }) {
  return (
    <span className="flex flex-wrap gap-1">
      {cartonBadges(carton, batch, mfr).map((b) => <Pill key={b.label} tone={b.tone}>{b.label}</Pill>)}
    </span>
  );
}
