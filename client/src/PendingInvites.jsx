import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useRealtime } from './realtime.js';
import { ROLE_LABELS } from './RoleBadge.jsx';

/** Invites waiting for the current user's answer. Shows nothing when there are none. */
export default function PendingInvites({ onAccepted, onAnswered }) {
  const [invites, setInvites] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const lastLoad = useRef(0);

  const load = () => {
    lastLoad.current += 1;
    const id = lastLoad.current;
    const isLatest = () => id === lastLoad.current;
    api.invites
      .list()
      .then(({ invites }) => isLatest() && setInvites(invites))
      .catch((err) => isLatest() && setError(`Couldn’t load your invites: ${err.message}`));
  };

  useEffect(() => {
    load();
    return () => {
      lastLoad.current += 1; // ignore the answer
    };
  }, []);

  useRealtime(({ type, notification }) => {
    if (type === 'connected' || notification?.type === 'invite') load();
  });

  const answer = async (invite, accept) => {
    if (busyId) return;
    setBusyId(invite.id);
    setError('');
    try {
      if (accept) onAccepted((await api.invites.accept(invite.id)).board);
      else await api.invites.decline(invite.id);
      lastLoad.current += 1; // an answer on its way may still include this invite
      setInvites((all) => all.filter((i) => i.id !== invite.id));
      onAnswered(); // the focused button is gone with its invite
    } catch (err) {
      setError(err.message);
    }
    setBusyId(null);
  };

  return (
    <>
      {error && <div className="alert" role="alert">{error}</div>}
      {invites.length > 0 && (
        <section className="invites" aria-labelledby="pending-invites-heading">
          <h2 id="pending-invites-heading">Pending invites</h2>
          <ul className="member-list">
            {invites.map((invite) => (
              <li key={invite.id} className="member-row">
                <span className="break-anywhere">
                  <strong>{invite.board_title}</strong> from {invite.invited_by_email}, as{' '}
                  {ROLE_LABELS[invite.role].toLowerCase()}
                </span>
                <button
                  type="button"
                  aria-label={`Accept invite to ${invite.board_title}`}
                  onClick={() => answer(invite, true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn-subtle"
                  aria-label={`Decline invite to ${invite.board_title}`}
                  onClick={() => answer(invite, false)}
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
