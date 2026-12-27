import { useEffect, useRef } from 'react';
import BoardForm from './BoardForm.jsx';

export default function CreateBoardDialog({ onCreate, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="create-board-heading"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // The form fills the dialog, so a press on the dialog itself is a press on the backdrop.
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <h2 id="create-board-heading">Create board</h2>
        <BoardForm submitLabel="Create" onSubmit={onCreate} onCancel={onClose} />
      </div>
    </dialog>
  );
}
