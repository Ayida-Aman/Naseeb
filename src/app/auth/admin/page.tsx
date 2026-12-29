import { RoleEntryForm } from "@/components/RoleEntryForm";

export default function AdminAuthPage() {
  return (
    <RoleEntryForm
      portalId="admin"
      eyebrow="Find Your Naseeb · Oversight"
      title="Admin & Board sign in"
      subtitle="Restricted access for platform oversight, verification counts, safety reports, and hash-chained audit verification."
      allowSignup={false}
      allowedRoles={["admin", "board"]}
      defaultRedirect="/admin"
      portalNote="All administrative actions are logged to the append-only audit chain. Admin accounts are provisioned strictly by system owners."
    />
  );
}
