import { RoleEntryForm } from "@/components/RoleEntryForm";

export default function ScholarAuthPage() {
  return (
    <RoleEntryForm
      portalId="scholar"
      eyebrow="Find Your Naseeb · Scholar Desk"
      title="Ustadh & Ustadhah sign in"
      subtitle="Review Stage 2 preparation certificates, manage same-gender knowledge checks, and approve proposals as a scholar pair."
      allowSignup={false}
      allowedRoles={["ustadh", "ustadhah"]}
      defaultRedirect="/scholar"
      portalNote="Scholar desk accounts are appointed by administration and cannot be created through public registration. Access is scoped by gender and active assignments."
    />
  );
}
