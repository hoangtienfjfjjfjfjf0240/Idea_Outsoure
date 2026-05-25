export type AppRole = "admin" | "editor" | "viewer";

export type RolePermissions = {
  canViewApp: boolean;
  canWriteWorkflow: boolean;
  canManageChecklist: boolean;
  canManageUsers: boolean;
};

export type AuthProfile = {
  id: string;
  email: string | null;
  fullName: string;
  role: AppRole;
};

const roleLabels: Record<AppRole, string> = {
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer"
};

export function normalizeRole(value?: string | null): AppRole {
  if (value === "admin" || value === "editor" || value === "viewer") return value;
  return "editor";
}

export function roleLabel(value?: string | null) {
  return roleLabels[normalizeRole(value)];
}

export function rolePermissions(value?: string | null): RolePermissions {
  const role = normalizeRole(value);
  return {
    canViewApp: true,
    canWriteWorkflow: role === "admin" || role === "editor",
    canManageChecklist: role === "admin",
    canManageUsers: role === "admin"
  };
}
