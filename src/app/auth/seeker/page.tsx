import { RoleEntryForm } from "@/components/RoleEntryForm";

export default function SeekerAuthPage() {
  return (
    <RoleEntryForm
      portalId="seeker"
      eyebrow="Find Your Naseeb · Seeker Portal"
      title="Begin with calm intention"
      subtitle="Sign in or create your seeker account. Male and female seekers share this portal and are routed automatically to Ustadh or Ustadhah supervision."
      allowSignup
      allowedRoles={["seeker"]}
      defaultRedirect="/seeker"
      portalNote="New accounts start as unverified seekers. Identity verification in this build is a manual prototype review workflow — not connected to Fayda or external eKYC."
    />
  );
}
