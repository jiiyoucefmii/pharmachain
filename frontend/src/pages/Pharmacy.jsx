import { useApp } from "../lib/AppContext.jsx";
import { PageTitle, RoleNotice } from "../components/ui.jsx";
import Inventory from "../components/Inventory.jsx";
import DispensePanel from "../components/DispensePanel.jsx";
import { IncomingProposals, ProposalHistory } from "../components/Proposals.jsx";

export default function Pharmacy() {
  const { account, me, hasWallet } = useApp();
  return (
    <div className="space-y-6">
      <PageTitle title="Pharmacy dashboard" subtitle="Accept custody after inspecting provenance, then dispense individual boxes." />
      <RoleNotice role={3} me={me} wallet={hasWallet && !!account} />
      {account ? (
        <>
          <IncomingProposals account={account} />
          <Inventory account={account} showRemaining title="Inventory (remaining undispensed boxes)" />
          <DispensePanel account={account} />
          <ProposalHistory account={account} />
        </>
      ) : <p className="text-sm text-slate-500">Connect a wallet to see proposals and inventory.</p>}
    </div>
  );
}
