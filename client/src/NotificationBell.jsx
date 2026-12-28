import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useRealtime } from './realtime.js';

const formatTime = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Where a notification leads. Invites are answered on the boards page. */
function linkTo({ type, board_id: boardId, card_id: cardId }) {
  if (type === 'invite') return '/';
  return cardId ? `/boards/${boardId}?card=${cardId}` : `/boards/${boardId}`;
}

export default function NotificationBell() {
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const lastLoad = useRef(0);
  const [items, setItems] = useState(null);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    lastLoad.current += 1;
    const id = lastLoad.current;
    try {
      const data = await api.notifications.list();
      if (id !== lastLoad.current) return; // a newer one is on its way
      setItems(data.notifications);
      setUnread(data.unread_count);
      setError('');
    } catch (err) {
      if (id === lastLoad.current) setError(err.message);
    }
  };

  useEffect(() => {
    load();
    return () => {
      lastLoad.current += 1; // ignore the answer
    };
  }, []);

  useRealtime((event) => {
    if (event.type === 'notification.created' || event.type === 'notifications.updated') {
      setUnread(event.unread_count);
      load();
    } else if (event.type === 'connected') {
      load();
    }
  });

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (!rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const markRead = async (request) => {
    try {
      setUnread((await request).unread_count);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const openItem = (item) => {
    if (!item.read_at) markRead(api.notifications.markRead(item.id));
    setOpen(false);
    buttonRef.current.focus();
    navigate(linkTo(item));
  };

  return (
    <div
      className="bell"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        buttonRef.current.focus();
      }}
      onBlur={(e) => {
        // Tabbing out closes it; a press elsewhere is handled above.
        if (e.relatedTarget && !rootRef.current.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={buttonRef}
        className="btn-subtle bell-button"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls="notifications-panel"
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a2 2 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && <span className="bell-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <span className="visually-hidden" role="status">
        {unread > 0 && `${unread} unread notification${unread === 1 ? '' : 's'}`}
      </span>
      {open && (
        <section id="notifications-panel" className="bell-panel" aria-label="Notifications">
          <div className="bell-top">
            <h2>Notifications</h2>
            {unread > 0 && (
              <button
                type="button"
                className="btn-subtle"
                onClick={() => {
                  buttonRef.current.focus(); // this button goes away once all are read
                  markRead(api.notifications.markAllRead());
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          {error && <div className="alert" role="alert">{error}</div>}
          {!items && !error && <p className="muted">Loading notifications…</p>}
          {items?.length === 0 && <p className="muted">No notifications yet.</p>}
          {items?.length > 0 && (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={item.read_at ? 'bell-item' : 'bell-item bell-unread'}
                    onClick={() => openItem(item)}
                  >
                    {!item.read_at && <span className="visually-hidden">Unread: </span>}
                    <span className="break-anywhere">{item.message}</span>
                    <time dateTime={item.created_at}>{formatTime(item.created_at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
