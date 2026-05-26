import axios from 'axios';

const getBaseURL = () => {
  // If VITE_API_URL is set at build time, use it (always preferred)
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  // In production, use the same origin (nginx proxies /api to the backend)
  return `${window.location.origin}/api`;
};

const api = axios.create({
  baseURL: getBaseURL(),
  withCredentials: true,
});

// Add request interceptor to include JWT token
api.interceptors.request.use(
  (config) => {
    // Session token is now managed via secure httpOnly cookies
    // No need to manually inject it into headers, Axios will send it automatically
    // due to withCredentials: true
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Global response interceptor to handle session expiration
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      // Clear local auth state if backend rejects the session
      sessionStorage.removeItem('user');
      
      // Force redirect to login page if we're not already on an auth page
      const authPages = ['/login', '/register', '/forgot-password', '/reset-password', '/'];
      const isAuthPage = authPages.some(path => {
        if (path === '/') return window.location.pathname === '/' || window.location.pathname === '';
        return window.location.pathname.endsWith(path) || window.location.pathname.includes(path + '?');
      });
      
      if (!isAuthPage) {
        console.log('Redirecting to login: unauthorized request from', window.location.pathname);
        alert("You have been logged out of your account due to 15 minutes of inactivity.");
        window.location.href = '/';
      } else {
        console.warn('Unauthorized request blocked redirect while on auth page:', window.location.pathname);
      }
    }
    return Promise.reject(error);
  }
);

export default api;
