import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';

export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="topbar">
      <Link to="/" className="topbar-brand">To-Do App</Link>
      <span className="topbar-user" title={user.email}>{user.email}</span>
      <button type="button" className="btn-subtle" onClick={onLogout}>Log out</button>
    </header>
  );
}
