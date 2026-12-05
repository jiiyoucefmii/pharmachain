import { useApp } from "../lib/AppContext.jsx";
import { PageTitle, RoleNotice } from "../components/ui.jsx";
import Inventory from "../components/Inventory.jsx";
import { IncomingProposals, OutgoingProposals, ProposalHistory } from "../components/Proposals.jsx";

export default function Distributor() {
  const { account, me, hasWallet } = useApp();
  return (
    <div className="space-y-6">
      <PageTitle title="Distributor dashboard" subtitle="Inspect provenance, accept custody, and forward cartons downstream." />
      <RoleNotice role={2} me={me} wallet={hasWallet && !!account} />
      {account ? (
        <>
          <IncomingProposals account={account} />
          <Inventory account={account} allowTransfer title="Inventory (all products)" />
          <OutgoingProposals account={account} />
          <ProposalHistory account={account} />
        </>
      ) : <p className="text-sm text-slate-500">Connect a wallet to see proposals and inventory.</p>}
    </div>
  );
}
