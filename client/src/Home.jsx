import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';

export default function Home() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="center">
      <div className="card">
        <h1>Welcome!</h1>
        <p>
          You are logged in as <strong>{user.email}</strong>.
        </p>
        <p className="muted">Your boards will appear here soon.</p>
        <button onClick={onLogout}>Log out</button>
      </div>
    </div>
  );
}
