import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import api, { setAuthToken, setUnauthorizedHandler } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    localStorage.removeItem('erm_token');
    localStorage.removeItem('erm_user');
    setAuthToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    const interceptor = axios.interceptors.response.use(
      (res) => res,
      (err) => {
        if (err.response?.status === 401 && !err.config?.url?.includes('/api/auth/login')) {
          logout();
        }
        return Promise.reject(err);
      }
    );
    return () => {
      setUnauthorizedHandler(null);
      axios.interceptors.response.eject(interceptor);
    };
  }, [logout]);

  useEffect(() => {
    const token = localStorage.getItem('erm_token');
    const saved = localStorage.getItem('erm_user');
    if (token && saved) {
      setAuthToken(token);
      try {
        setUser(JSON.parse(saved));
      } catch {
        logout();
      }
      api.get('/api/auth/me')
        .then(({ data }) => {
          setUser(data);
          localStorage.setItem('erm_user', JSON.stringify(data));
        })
        .catch(() => logout())
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [logout]);

  const persist = ({ token, user: nextUser }) => {
    localStorage.setItem('erm_token', token);
    localStorage.setItem('erm_user', JSON.stringify(nextUser));
    setAuthToken(token);
    setUser(nextUser);
  };

  const login = async (email, password) => {
    const { data } = await api.post('/api/auth/login', { email, password });
    persist(data);
    return data.user;
  };

  const createAccount = async (payload) => {
    const { data } = await api.post('/api/auth/register', payload);
    return data.user;
  };

  return (
    <AuthContext.Provider value={{ user, login, createAccount, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
