import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { ADMIN_NAV } from "@/lib/workspace-nav";

export default function AdminPreparePage() {
  return (
    <WorkspaceShell
      roleLabel="Admin Console · Stage 02 Oversight"
      heading="Preparation review queue"
      subtitle="Cross-gender administrative review for uploaded certificates and knowledge check requests."
      navItems={ADMIN_NAV}
      onSignOutRedirect="/auth/admin"
    >
      <ScholarPrepareReview />
    </WorkspaceShell>
  );
}
