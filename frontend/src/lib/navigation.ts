import type { UserRole } from "../types";
export const adminGroups = [
  {
    label: "Overview",
    items: [
      ["dashboard", "Dashboard"],
      ["analytics", "Operational Analytics"],
      ["notifications", "Notifications"],
    ],
  },
  {
    label: "Management",
    items: [
      ["users", "Users & Roles"],
      ["jobs", "Processing Jobs"],
    ],
  },
  {
    label: "AI management",
    items: [
      ["models", "AI Model Registry"],
      ["evaluation", "AI Evaluation"],
      ["rules_admin", "Audit Rules Engine"],
    ],
  },
  {
    label: "System & security",
    items: [
      ["health", "System Monitoring"],
      ["audit_log", "Audit Logs"],
      ["backup", "Backup & Recovery"],
      ["settings", "Settings"],
    ],
  },
] as const;
export const reviewerGroups = [
  {
    label: "Workspace",
    items: [
      ["dashboard", "Dashboard"],
      ["analytics", "Operational Analytics"],
      ["notifications", "Notifications"],
      ["cases", "Clinical Cases"],
      ["upload", "Upload Documents"],
      ["bulk", "Bulk Document Processing"],
      ["library", "Document Library"],
    ],
  },
  {
    label: "AI intelligence",
    items: [
      ["extraction", "Clinical Extraction"],
      ["search_rag", "Semantic Search"],
      ["assistant", "Medical AI Assistant"],
      ["comparison", "Document Comparison"],
      ["timeline", "Patient Timeline"],
      ["summary", "Case Summary"],
      ["agents", "Multi-Agent Audit"],
      ["graph", "Medical Knowledge Graph"],
    ],
  },
  {
    label: "Clinical audit",
    items: [
      ["checks", "Documentation Rule Checks"],
      ["findings", "Discrepancy Findings"],
      ["evidence", "Evidence Verification"],
      ["review", "Audit Workspace"],
      ["reports", "Audit Reports"],
    ],
  },
] as const;
export type NavTab = (
  | (typeof adminGroups)[number]["items"][number]
  | (typeof reviewerGroups)[number]["items"][number]
)[0];
export function navigationFor(role: UserRole) {
  return role === "administrator" ? adminGroups : reviewerGroups;
}
export function canNavigate(role: UserRole, tab: NavTab) {
  return navigationFor(role).some((g) => g.items.some((i) => i[0] === tab));
}
export function navLabel(role: UserRole, tab: NavTab) {
  for (const g of navigationFor(role))
    for (const i of g.items) if (i[0] === tab) return i[1];
  return "Dashboard";
}
/** No case IDs, account data or evidence in the URL. Invalid or unauthorized routes fall back. */
export function routeFromHash(role: UserRole, hash: string): NavTab {
  const route = hash.replace(/^#\/?/, "");
  return canNavigate(role, route as NavTab) ? (route as NavTab) : "dashboard";
}
export function routeHash(tab: NavTab) {
  return "#/" + tab;
}
