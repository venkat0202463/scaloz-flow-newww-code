import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User } from '../types';

interface AuthContextType {
  user: User | null;
  login: (user: User) => void;
  logout: () => void;
  isAuthenticated: () => boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

// Token persistence is now handled by secure httpOnly browser cookies
// as per security guideline 2e, 2g, and 14

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const initAuth = () => {
      try {
        // Force cleanup of legacy localStorage state from previous versions
        localStorage.removeItem('user');
        
        const storedUser = sessionStorage.getItem('user');
        if (storedUser) {
          setUser(JSON.parse(storedUser));
        }
      } catch (e) {
        console.error("Auth init failed", e);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);


  const login = (newUser: User) => {
    // Ensure token is NOT stored in sessionStorage as per security guideline 2e
    const { token, ...userWithoutToken } = newUser;
    setUser(userWithoutToken as User);
    sessionStorage.setItem('user', JSON.stringify(userWithoutToken));
  };

  const logout = () => {
    setUser(null);
    sessionStorage.removeItem('user');
  };

  useEffect(() => {
    let inactivityTimer: any;

    const resetTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      if (user) {
        inactivityTimer = setTimeout(() => {
          handleInactivityLogout();
        }, 15 * 60 * 1000); // 15 minutes
      }
    };

    const handleInactivityLogout = () => {
      logout();
      alert("You have been logged out of your account due to 15 minutes of inactivity.");
      window.location.href = '/';
    };

    if (user) {
      const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
      events.forEach(event => document.addEventListener(event, resetTimer));
      resetTimer();

      return () => {
        if (inactivityTimer) clearTimeout(inactivityTimer);
        events.forEach(event => document.removeEventListener(event, resetTimer));
      };
    }
  }, [user]);

   const isAuthenticated = () => !!user && !!user.id;

  return (
    <AuthContext.Provider value={{ user, login, logout, isAuthenticated, isLoading }}>
      {!isLoading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
