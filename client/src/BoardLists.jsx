import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import ListColumn from './ListColumn.jsx';
import ListForm from './ListForm.jsx';

export default function BoardLists({ boardId, initialLists }) {
  const [lists, setLists] = useState(initialLists);
  const [adding, setAdding] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const addRef = useRef(null);

  // Each new column pushes the open form sideways; keep it on screen.
  useEffect(() => {
    if (adding) addRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [adding, lists.length]);

  const createList = async (title) => {
    const { list } = await api.lists.create(boardId, { title });
    setLists((all) => [...all, list]);
  };

  const renameList = async (id, title) => {
    const { list } = await api.lists.update(boardId, id, { title });
    setLists((all) => all.map((l) => (l.id === id ? list : l)));
  };

  const deleteList = async (id) => {
    await api.lists.remove(boardId, id);
    setLists((all) => all.filter((l) => l.id !== id));
    // The focused button is gone with its column, so move focus to "Add list".
    addRef.current?.querySelector('input, button').focus();
  };

  return (
    <ul className="list-row" aria-label="Lists">
      {lists.map((list) => (
        <ListColumn key={list.id} list={list} onRename={renameList} onDelete={deleteList} />
      ))}
      <li className="list-add" ref={addRef}>
        {adding ? (
          <ListForm
            submitLabel="Add list"
            onSubmit={createList}
            onCancel={() => {
              setReturnFocus(true);
              setAdding(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="list-open"
            onClick={() => setAdding(true)}
            autoFocus={returnFocus}
          >
            + Add list
          </button>
        )}
      </li>
    </ul>
  );
}
