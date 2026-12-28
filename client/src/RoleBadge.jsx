export const ROLE_LABELS = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

export default function RoleBadge({ role }) {
  return <span className="role-badge">{ROLE_LABELS[role] ?? role}</span>;
}
