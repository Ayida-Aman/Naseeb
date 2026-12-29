import { WorkspaceShell } from "@/components/WorkspaceShell";

export default function WaliMeetingsPage() {
  return (
    <WorkspaceShell
      roleLabel="Wali · Family Stewardship"
      heading="Family meetings"
      subtitle="Once a guided conversation reaches 10 answered questions and is escalated, supervised sit-downs appear here."
      navItems={[
        { label: "Wards", href: "/wali" },
        { label: "Requests", href: "/wali/requests" },
        { label: "Family Meetings", href: "/wali/meetings" },
      ]}
      onSignOutRedirect="/auth/wali"
    >
      <div className="workspace-card">
        <span className="stage-card__badge">Upcoming feature</span>
        <h2 className="workspace-card__title" style={{ marginTop: 14 }}>
          No scheduled family meetings yet
        </h2>
        <p className="workspace-card__copy">
          Family meeting scheduling and escalation notifications are planned in
          an upcoming release. Your ward&apos;s Stage 07 escalations and approved
          meeting locations will be displayed here without exposing private
          messages or personal residential addresses.
        </p>
      </div>
    </WorkspaceShell>
  );
}
