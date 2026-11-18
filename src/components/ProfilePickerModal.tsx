import React, { useState } from 'react';
import { User, Plus, Check, Sparkles } from 'lucide-react';
import { UserProfile } from '../types';
import { ProfileService } from '../services/profile';

interface ProfilePickerModalProps {
  onSelectProfile: (profile: UserProfile) => void;
  canDismiss?: boolean;
  onDismiss?: () => void;
}

export const ProfilePickerModal: React.FC<ProfilePickerModalProps> = ({
  onSelectProfile,
  canDismiss = false,
  onDismiss
}) => {
  const [profiles, setProfiles] = useState<UserProfile[]>(() => ProfileService.getProfiles());
  const [activeProfile, setActiveProfileState] = useState<UserProfile>(() => ProfileService.getActiveProfile());
  const [isAdding, setIsAdding] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');

  const handleSelect = (profile: UserProfile) => {
    ProfileService.setActiveProfile(profile);
    setActiveProfileState(profile);
    onSelectProfile(profile);
  };

  const handleAddMember = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newMemberName.trim()) return;
    const created = ProfileService.addProfile(newMemberName);
    setProfiles(ProfileService.getProfiles());
    setNewMemberName('');
    setIsAdding(false);
    onSelectProfile(created);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-vault-950/95 backdrop-blur-xl px-4 animate-in fade-in duration-200">
      <div className="w-full max-w-xl text-center space-y-8 p-6">
        {/* Header */}
        <div className="space-y-2">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-tr from-blue-600 to-indigo-500 shadow-xl shadow-blue-500/20 text-white">
            <Sparkles className="h-8 w-8" />
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Who's Uploading?
          </h1>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Choose your family profile to tag your photos, track storage, and organize your camera-roll backup.
          </p>
        </div>

        {/* Profile Cards Grid */}
        <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-8 pt-2">
          {profiles.map((p) => {
            const isSelected = activeProfile.id === p.id;
            return (
              <button
                key={p.id}
                onClick={() => handleSelect(p)}
                className="group flex flex-col items-center gap-3 focus:outline-none transition-transform active:scale-95"
              >
                <div
                  className={`relative flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-2xl bg-gradient-to-br ${p.avatarColor} shadow-xl transition-all duration-300 group-hover:scale-105 group-hover:shadow-blue-500/30 ${
                    isSelected
                      ? 'ring-4 ring-white ring-offset-4 ring-offset-vault-950 scale-105'
                      : 'opacity-90 group-hover:opacity-100'
                  }`}
                >
                  <User className="h-12 w-12 sm:h-14 sm:w-14 text-white drop-shadow-md" />
                  {isSelected && (
                    <div className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-vault-950 shadow-md">
                      <Check className="h-4 w-4 stroke-[3]" />
                    </div>
                  )}
                </div>
                <span className="text-sm sm:text-base font-semibold text-slate-200 group-hover:text-white transition-colors">
                  {p.name}
                </span>
              </button>
            );
          })}

          {/* Add Member Card */}
          {!isAdding ? (
            <button
              onClick={() => setIsAdding(true)}
              className="group flex flex-col items-center gap-3 focus:outline-none transition-transform active:scale-95"
            >
              <div className="flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-2xl border-2 border-dashed border-vault-700 bg-vault-900/60 text-slate-400 group-hover:border-blue-500 group-hover:bg-vault-850 group-hover:text-blue-400 transition-all duration-300">
                <Plus className="h-10 w-10 transition-transform group-hover:rotate-90 duration-300" />
              </div>
              <span className="text-sm sm:text-base font-semibold text-slate-400 group-hover:text-blue-400 transition-colors">
                Add Member
              </span>
            </button>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-vault-700 bg-vault-900 p-4 shadow-xl">
              <span className="text-xs font-semibold text-slate-300">New Profile Name</span>
              <form onSubmit={handleAddMember} className="space-y-2">
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="e.g. Sister, Mom"
                  className="w-36 rounded-xl bg-vault-950 border border-vault-700 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 text-center"
                  autoFocus
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={!newMemberName.trim()}
                    className="flex-1 rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdding(false);
                      setNewMemberName('');
                    }}
                    className="flex-1 rounded-lg bg-vault-800 px-2 py-1 text-[11px] font-semibold text-slate-400 hover:text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {canDismiss && onDismiss && (
          <div className="pt-4">
            <button
              onClick={onDismiss}
              className="text-xs font-medium text-slate-500 hover:text-slate-300 transition-colors"
            >
              Close and keep current profile
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
