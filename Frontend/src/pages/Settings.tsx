import React, { useState } from 'react';
import { Lock, Bell, Moon, ChevronRight, X, ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { useTheme } from '../context/ThemeContext';
import api from '../services/api';

const SettingsPage = () => {

  const { addNotification, notificationsEnabled, setNotificationsEnabled } = useNotifications();
  const { isDarkMode, setTheme } = useTheme();
  const theme = isDarkMode ? 'dark' : 'light';
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  // Password change state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const handleSave = () => {
    addNotification('Settings Updated', 'Your preferences have been saved.', 'success');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match');
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters long');
      return;
    }

    setPasswordLoading(true);
    setPasswordError('');

    try {
      await api.put('/auth/profile-update', {
        password: newPassword
      });
      addNotification('Success', 'Security key updated successfully.', 'success');
      setShowPasswordModal(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordError(err.response?.data?.message || 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="content-container py-12 animate-in fade-in duration-500">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-8">
          <div className="p-2 bg-[#DEEBFF] text-[#0052CC] rounded-lg">
            <ShieldCheck size={24} />
          </div>
          <h1 className="section-title tracking-tight">System Settings</h1>
        </div>

        <div className="bg-white border border-[#DFE1E6] rounded-lg overflow-hidden shadow-sm">
          {/* Change Password Trigger */}
          <button
            onClick={() => setShowPasswordModal(true)}
            className="w-full flex items-center justify-between p-6 hover:bg-[#F4F5F7] transition-all group text-left"
          >
            <div className="flex items-center gap-4">
              <div className="p-2 bg-[#DEEBFF] text-[#0052CC] rounded-lg group-hover:scale-110 transition-transform">
                <Lock size={20} />
              </div>
              <div>
                <p className="font-bold text-[#172B4D]">Change Password</p>
                <p className="text-xs text-[#6B778C]">Update your security credentials for FlowTrack access.</p>
              </div>
            </div>
            <ChevronRight size={18} className="text-[#A5ADBA] group-hover:text-[#0052CC] transition-colors" />
          </button>

          <div className="h-[1px] bg-[#DFE1E6] mx-6" />

          {/* Notifications */}
          <div className="flex items-center justify-between p-6">
            <div className="flex items-center gap-4">
              <div className="p-2 bg-[#E3FCEF] text-[#006644] rounded-lg">
                <Bell size={20} />
              </div>
              <div>
                <p className="font-bold text-[#172B4D]">Notifications</p>
                <p className="text-xs text-[#6B778C]">Manage how you receive project and task notifications.</p>
              </div>
            </div>
            <button
              onClick={() => setNotificationsEnabled(!notificationsEnabled)}
              className={`w-12 h-6 rounded-full relative transition-all duration-300 ${notificationsEnabled ? 'bg-[#36B37E]' : 'bg-[#DFE1E6]'}`}
            >
              <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all duration-300 ${notificationsEnabled ? 'right-1' : 'left-1'}`} />
            </button>
          </div>

          <div className="h-[1px] bg-[#DFE1E6] mx-6" />

          {/* Theme Switcher */}
          <div className="flex items-center justify-between p-6">
            <div className="flex items-center gap-4">
              <div className="p-2 bg-[#F4F5F7] text-[#42526E] rounded-lg">
                <Moon size={20} />
              </div>
              <div>
                <p className="font-bold text-[#172B4D]">Appearance</p>
                <p className="text-xs text-[#6B778C]">Switch between high-contrast and low-light modes.</p>
              </div>
            </div>
            <div className="flex bg-[#F4F5F7] p-1.5 rounded-lg border border-[#DFE1E6]">
              <button
                onClick={() => setTheme('light')}
                className={`px-5 py-1.5 text-xs font-bold rounded-md transition-all ${theme === 'light' ? 'bg-white text-[#0052CC] shadow-md' : 'text-[#5E6C84] hover:text-[#0052CC]'}`}
              >
                Light
              </button>
              <button
                onClick={() => setTheme('dark')}
                className={`px-5 py-1.5 text-xs font-bold rounded-md transition-all ${theme === 'dark' ? 'bg-white text-[#0052CC] shadow-md' : 'text-[#5E6C84] hover:text-[#0052CC]'}`}
              >
                Dark
              </button>
            </div>
          </div>
        </div>

        <div className="mt-10 flex justify-end">
          <button
            onClick={handleSave}
            className="px-10 py-2.5 bg-[#0052CC] text-white rounded-[3px] text-sm font-bold hover:bg-[#003484] hover:shadow-lg hover:-translate-y-0.5 transition-all active:scale-95 shadow-md shadow-blue-500/20"
          >
            Save Preferences
          </button>
        </div>
      </div>

      {/* Password Change Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-[7000] flex items-center justify-center p-4 bg-[#091E42]/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="px-6 py-4 bg-[#F4F5F7] border-b border-[#DFE1E6] flex justify-between items-center">
              <h3 className="font-bold text-[#172B4D]">Update Security Key</h3>
              <button onClick={() => setShowPasswordModal(false)} className="text-[#5E6C84] hover:text-[#172B4D] p-1"><X size={20} /></button>
            </div>
            <form onSubmit={handleChangePassword} className="p-8 space-y-6">
              {passwordError && (
                <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-xs font-bold flex items-center gap-2">
                  <AlertCircle size={14} /> {passwordError}
                </div>
              )}
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-[#5E6C84] uppercase tracking-widest">New Password</label>
                <input
                  type="password"
                  required
                  className="w-full px-4 py-3 bg-[#F4F5F7] border-2 border-transparent focus:border-[#4C9AFF] focus:bg-white rounded-[3px] outline-none text-sm font-medium transition-all"
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-[#5E6C84] uppercase tracking-widest">Confirm New Password</label>
                <input
                  type="password"
                  required
                  className="w-full px-4 py-3 bg-[#F4F5F7] border-2 border-transparent focus:border-[#4C9AFF] focus:bg-white rounded-[3px] outline-none text-sm font-medium transition-all"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={passwordLoading}
                className="w-full py-3 bg-[#0052CC] text-white rounded-[3px] font-bold text-sm hover:bg-[#003484] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {passwordLoading ? 'Updating Key...' : <>Update Access Key <CheckCircle2 size={16} /></>}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsPage;
