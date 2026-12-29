import { JourneyRail } from "@/components/JourneyRail";
import { PrepareHub } from "@/components/PrepareHub";
import { StageReveal } from "@/components/StageReveal";

export default function PreparePage() {
  return (
    <div className="wrap">
      <section className="workspace-top">
        <p className="eyebrow tabular-nums hero-enter">
          Naseeb &middot; Stage 02 Prepare
        </p>
        <h1 className="workspace-top__heading hero-enter hero-enter--delay-1">
          Preparation &amp; Verification
        </h1>
        <p className="lead workspace-top__lead hero-enter hero-enter--delay-2">
          Verify your marriage preparation through one of three paths: upload an
          existing certificate, complete an external course, or request a
          scholar-led knowledge check.
        </p>
        <div className="workspace-rail-wrap hero-enter hero-enter--delay-2">
          <JourneyRail mode="workspace" activeStage="02" />
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <StageReveal>
          <PrepareHub />
        </StageReveal>
      </section>
    </div>
  );
}
