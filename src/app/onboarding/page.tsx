import { JourneyRail } from "@/components/JourneyRail";
import { OnboardingWizard } from "@/components/OnboardingWizard";
import { DevTestAccountsPanel } from "@/components/DevTestAccountsPanel";
import { StageReveal } from "@/components/StageReveal";

export default function OnboardingPage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 03 Onboarding
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Complete your profile
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Take five calm steps to record your background, marriage preferences,
          and wali link. Every save persists directly to your account.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="03" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <OnboardingWizard />
          <DevTestAccountsPanel />
        </StageReveal>
      </section>
    </div>
  );
}
