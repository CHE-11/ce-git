export const SECURITY_GROUPS = ["Snyk", "Audits", "Dependabot", "Cargo"] as const;

export type SecurityGroup = (typeof SECURITY_GROUPS)[number];

export type SecurityScript = {
  id: string;
  group: SecurityGroup;
  label: string;
};

export const SECURITY_SCRIPTS: readonly SecurityScript[] = [
  { id: "snyk-monitor", group: "Snyk", label: "Monitor" },
  { id: "snyk-test", group: "Snyk", label: "Dependency test" },
  { id: "snyk-fixes", group: "Snyk", label: "Dependencies with fixes" },
  { id: "snyk-code", group: "Snyk", label: "Code test" },
  { id: "snyk-auth", group: "Snyk", label: "Sign in" },
  { id: "pnpm-audit", group: "Audits", label: "pnpm audit" },
  { id: "pip-audit", group: "Audits", label: "pip audit" },
  { id: "dependabot", group: "Dependabot", label: "Dependabot alerts" },
  { id: "cargo-deny-sources", group: "Cargo", label: "Deny sources" },
  { id: "cargo-deny-licenses", group: "Cargo", label: "Deny licenses" },
  { id: "cargo-deny-init", group: "Cargo", label: "Deny init" },
  { id: "cargo-deny-bans", group: "Cargo", label: "Deny bans" },
  { id: "cargo-deny-advisories", group: "Cargo", label: "Deny advisories" },
  { id: "cargo-audit-install", group: "Cargo", label: "Install cargo-audit" },
  { id: "cargo-audit", group: "Cargo", label: "cargo audit" },
];
