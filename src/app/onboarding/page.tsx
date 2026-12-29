import { DevTestAccountsPanel } from "@/components/DevTestAccountsPanel";
import { OnboardingWizard } from "@/components/OnboardingWizard";
import { WorkspaceShell } from "@/components/WorkspaceShell";

const SEEKER_NAV = [
  { label: "Home", href: "/seeker" },
  { label: "Prepare", href: "/prepare" },
  { label: "Profile", href: "/onboarding" },
  { label: "Proposals", href: "/seeker/proposals" },
  { label: "Talk", href: "/seeker/talk" },
] as const;

export default function OnboardingPage() {
  return (
    <WorkspaceShell
      roleLabel="Seeker · Stage 03 Profile"
      heading="Your profile & wali"
      subtitle="Take five calm steps to share your background, preferences, and family link. Every save persists automatically."
      navItems={SEEKER_NAV}
      onSignOutRedirect="/auth/seeker"
    >
      <OnboardingWizard />
      <DevTestAccountsPanel />
    </WorkspaceShell>
  );
}
