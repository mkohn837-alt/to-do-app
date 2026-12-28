import { useEffect, useState } from 'react';
import ConfirmDelete from './ConfirmDelete.jsx';
import RoleBadge from './RoleBadge.jsx';

export default function MemberRow({ member, isYou, canManage, onChangeRole, onRemove }) {
  const { user_id: id, email } = member;
  const [role, setRole] = useState(member.role);
  const [confirming, setConfirming] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const [error, setError] = useState('');

  // The role may also be changed from another page.
  useEffect(() => setRole(member.role), [member.role]);

  const changeRole = async (next) => {
    setRole(next);
    setError('');
    try {
      await onChangeRole(id, next);
    } catch (err) {
      setRole(member.role);
      setError(err.message);
    }
  };

  return (
    <li>
      <div className="member-row">
        <span className="break-anywhere">{email}{isYou && ' (you)'}</span>
        {canManage && member.role !== 'owner' ? (
          <>
            <select
              aria-label={`Role of ${email}`}
              value={role}
              onChange={(e) => changeRole(e.target.value)}
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            {!confirming && (
              <button
                type="button"
                className="btn-subtle"
                aria-label={`Remove ${email}`}
                onClick={() => {
                  setReturnFocus(true);
                  setConfirming(true);
                }}
                autoFocus={returnFocus}
              >
                Remove
              </button>
            )}
          </>
        ) : (
          <RoleBadge role={member.role} />
        )}
      </div>
      {error && <span className="field-error" role="alert">{error}</span>}
      {confirming && (
        <ConfirmDelete
          label={`Remove ${email}`}
          action="Remove"
          busyAction="Removing…"
          onConfirm={() => onRemove(id)}
          onCancel={() => setConfirming(false)}
        >
          Remove this person? They will lose access and be unassigned from every card.
        </ConfirmDelete>
      )}
    </li>
  );
}
