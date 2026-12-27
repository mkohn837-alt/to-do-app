import { COVERS } from './covers.js';

/** Dates have no time zone, so build them from parts: new Date('2027-01-05') would be UTC. */
function formatDate(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

/** Labels, due date and checklist progress on the front of a card. */
export default function CardBadges({ card }) {
  const { labels, due_date: due, checklist_total: total, checklist_done: done } = card;
  if (!labels.length && !due && !total) return null;
  return (
    <ul className="card-badges" aria-label="Card details">
      {labels.map((id) => (
        <li key={id} className="card-label" style={{ background: COVERS[id]?.color }}>
          {COVERS[id]?.label ?? id}
        </li>
      ))}
      {due && <li>Due {formatDate(due)}</li>}
      {total > 0 && <li>{done}/{total} done</li>}
    </ul>
  );
}
