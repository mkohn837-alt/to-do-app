import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import AuthForm from './AuthForm.jsx';
import Boards from './Boards.jsx';
import BoardView from './BoardView.jsx';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="center muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center muted">Loading…</div>;
  if (user) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<RequireAuth><Boards /></RequireAuth>} />
      <Route path="/boards/:id" element={<RequireAuth><BoardView /></RequireAuth>} />
      <Route path="/login" element={<GuestOnly><AuthForm mode="login" /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><AuthForm mode="signup" /></GuestOnly>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
