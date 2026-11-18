import { useState, useEffect, useCallback } from 'react';
import { ApiClient } from '../services/api';

export function useAuth() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);

  const checkAuth = useCallback(async () => {
    setLoading(true);
    const authed = await ApiClient.checkAuth();
    setIsAuthenticated(authed);
    setLoading(false);
  }, []);

  useEffect(() => {
    checkAuth();

    const handleUnauthorized = () => {
      setIsAuthenticated(false);
    };

    window.addEventListener('vault-unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('vault-unauthorized', handleUnauthorized);
    };
  }, [checkAuth]);

  const login = async (pinOrPassword: string) => {
    const res = await ApiClient.login(pinOrPassword);
    if (res.success) {
      setIsAuthenticated(true);
    }
    return res;
  };

  const logout = async () => {
    await ApiClient.logout();
    setIsAuthenticated(false);
  };

  return {
    isAuthenticated,
    loading,
    login,
    logout,
    checkAuth
  };
}
