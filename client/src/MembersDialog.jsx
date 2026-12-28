import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useAuth } from './AuthContext.jsx';
import MemberRow from './MemberRow.jsx';
import Modal from './Modal.jsx';
import RoleBadge from './RoleBadge.jsx';

/** Who is on the board. The owner can also invite people, change roles and remove members. */
export default function MembersDialog({ board, members, setMembers, onClose }) {
  const { user } = useAuth();
  const canManage = board.role === 'owner';
  const emailRef = useRef(null);
  const [invites, setInvites] = useState(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canManage) return undefined;
    let active = true;
    api.members
      .invites(board.id)
      .then(({ invites }) => active && setInvites(invites))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
    // Members changing may mean that an invite was accepted.
  }, [board.id, canManage, members]);

  const changeRole = async (userId, next) => {
    const { member } = await api.members.setRole(board.id, userId, next);
    setMembers((all) => all.map((m) => (m.user_id === userId ? member : m)));
  };

  const removeMember = async (userId) => {
    await api.members.remove(board.id, userId);
    setMembers((all) => all.filter((m) => m.user_id !== userId));
    // The focused button is gone with its row.
    emailRef.current?.focus();
  };

  const invite = async (e) => {
    e.preventDefault();
    if (saving) return;
    emailRef.current.focus();
    if (!email.trim()) return setError('Please enter an email address.');
    setSaving(true);
    setError('');
    try {
      const { invite } = await api.members.invite(board.id, { email: email.trim(), role });
      setInvites((all) => [...(all ?? []), invite]);
      setEmail('');
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  const cancelInvite = async (id) => {
    setError('');
    try {
      await api.members.cancelInvite(board.id, id);
      setInvites((all) => all.filter((i) => i.id !== id));
      emailRef.current?.focus();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal title="Members" onClose={onClose}>
      <ul className="member-list" aria-label="Board members">
        {members.map((member) => (
          <MemberRow
            key={member.user_id}
            member={member}
            isYou={member.user_id === user.id}
            canManage={canManage}
            onChangeRole={changeRole}
            onRemove={removeMember}
          />
        ))}
      </ul>
      {canManage && (
        <section className="card-dialog-section" aria-labelledby="invites-heading">
          <h3 id="invites-heading">Invite someone</h3>
          <form className="card-dialog-row" onSubmit={invite} noValidate>
            <input
              ref={emailRef}
              type="email"
              aria-label="Email to invite"
              placeholder="name@example.com"
              value={email}
              maxLength={254}
              readOnly={saving}
              onChange={(e) => {
                setEmail(e.target.value);
                setError('');
              }}
            />
            <select aria-label="Role for invite" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button type="submit">{saving ? 'Inviting…' : 'Invite'}</button>
          </form>
          <p className="muted small">
            No email is sent. They will see the invite on their boards page after logging in with
            this address.
          </p>
          {error && <span className="field-error" role="alert">{error}</span>}
          {invites?.length > 0 && (
            <ul className="member-list" aria-label="Pending invites">
              {invites.map((pending) => (
                <li key={pending.id} className="member-row">
                  <span className="break-anywhere">
                    {pending.invited_email} <span className="muted">(pending)</span>
                  </span>
                  <RoleBadge role={pending.role} />
                  <button
                    type="button"
                    className="btn-subtle"
                    aria-label={`Cancel invite for ${pending.invited_email}`}
                    onClick={() => cancelInvite(pending.id)}
                  >
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Modal>
  );
}
