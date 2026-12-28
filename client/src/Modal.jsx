import { useEffect, useId, useRef } from 'react';

/**
 * A titled dialog. Every way of closing it goes through the native dialog, which returns focus
 * to the button that opened it.
 */
export default function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const headingId = useId();
  const close = () => ref.current.close();

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog card-dialog"
      aria-labelledby={headingId}
      onClose={onClose}
      // The body fills the dialog, so a press on the dialog itself is a press on the backdrop.
      onMouseDown={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault(); // or the press would take focus from the button it returns to
        close();
      }}
    >
      <div className="dialog-body">
        <div className="card-dialog-top">
          <h2 id={headingId}>{title}</h2>
          <button type="button" className="btn-subtle" onClick={close}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
