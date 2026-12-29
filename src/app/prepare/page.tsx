import { PrepareHub } from "@/components/PrepareHub";
import { WorkspaceShell } from "@/components/WorkspaceShell";

const SEEKER_NAV = [
  { label: "Home", href: "/seeker" },
  { label: "Prepare", href: "/prepare" },
  { label: "Profile", href: "/onboarding" },
  { label: "Proposals", href: "/seeker/proposals" },
  { label: "Talk", href: "/seeker/talk" },
] as const;

export default function PreparePage() {
  return (
    <WorkspaceShell
      roleLabel="Seeker · Stage 02 Prepare"
      heading="Preparation & verification"
      subtitle="Verify your preparation through one of three paths: upload a certificate, study an external course, or request an in-person knowledge check."
      navItems={SEEKER_NAV}
      onSignOutRedirect="/auth/seeker"
    >
      <PrepareHub />
    </WorkspaceShell>
  );
}
