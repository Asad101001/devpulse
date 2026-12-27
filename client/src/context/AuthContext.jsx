import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api, { setToken } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setTokenState] = useState(() => localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);

  const login = useCallback((newToken) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    setLoading(true);
    setTokenState(newToken);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (token) await api.post('/auth/logout');
    } catch {
      // Local logout must still complete if the API is unavailable.
    } finally {
      localStorage.removeItem('token');
      setToken(null);
      setTokenState(null);
      setUser(null);
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    setToken(token);

    if (!token) {
      setUser(null);
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    api.get('/auth/me')
      .then(({ data }) => {
        if (active) setUser(data.data);
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem('token');
        setToken(null);
        setTokenState(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [token]);

  const value = {
    user,
    token,
    loading,
    login,
    logout,
    isAuthenticated: Boolean(token),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
