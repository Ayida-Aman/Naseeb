import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { WorkspaceShell } from "@/components/WorkspaceShell";

const ADMIN_NAV = [
  { label: "Overview", href: "/admin" },
  { label: "Users", href: "/admin/users" },
  { label: "Preparation", href: "/admin/prepare" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Audit Logs", href: "/admin/audit" },
] as const;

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
