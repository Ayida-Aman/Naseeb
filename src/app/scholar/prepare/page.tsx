import { ScholarPrepareReview } from "@/components/ScholarPrepareReview";
import { WorkspaceShell } from "@/components/WorkspaceShell";

const SCHOLAR_NAV = [
  { label: "Overview", href: "/scholar" },
  { label: "Preparation", href: "/scholar/prepare" },
  { label: "Seekers", href: "/scholar/seekers" },
  { label: "Proposals", href: "/scholar/proposals" },
] as const;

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
