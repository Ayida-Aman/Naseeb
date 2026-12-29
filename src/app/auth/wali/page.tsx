import { RoleEntryForm } from "@/components/RoleEntryForm";

export default function WaliAuthPage() {
  return (
    <RoleEntryForm
      portalId="wali"
      eyebrow="Find Your Naseeb · Wali Portal"
      title="Family stewardship sign in"
      subtitle="Sign in with your invited wali account to confirm ward links and follow your ward's journey."
      allowSignup={false}
      allowedRoles={["wali"]}
      defaultRedirect="/wali"
      portalNote="Wali accounts are linked by a seeker during onboarding and verified by a scholar. Walis can never accept or decline match proposals on behalf of a seeker."
    />
  );
}
