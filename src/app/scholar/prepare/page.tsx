import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SCHOLAR_NAV } from "@/lib/workspace-nav";

export default function ScholarPreparePage() {
  return (
    <WorkspaceShell
      roleLabel="Scholar Desk · Stage 02 Review"
      heading="Preparation reviews"
      subtitle="Manually review uploaded certificates and schedule or assess same-gender knowledge checks at approved public venues."
      navItems={SCHOLAR_NAV}
      onSignOutRedirect="/auth/scholar"
    >
      <ScholarPrepareReview />
    </WorkspaceShell>
  );
}
