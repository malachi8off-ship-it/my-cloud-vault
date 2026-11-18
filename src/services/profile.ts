import { UserProfile } from '../types';

const PROFILES_KEY = 'cloudvault_profiles';
const ACTIVE_PROFILE_KEY = 'cloudvault_active_profile';

export const DEFAULT_PROFILES: UserProfile[] = [
  { id: 'malachi', name: 'Malachi', avatarColor: 'from-blue-600 to-indigo-600' },
  { id: 'brother', name: 'Brother', avatarColor: 'from-emerald-600 to-teal-600' }
];

export const PROFILE_COLOR_PALETTE = [
  'from-blue-600 to-indigo-600',
  'from-emerald-600 to-teal-600',
  'from-purple-600 to-pink-600',
  'from-amber-600 to-orange-600',
  'from-rose-600 to-red-600',
  'from-cyan-600 to-blue-600',
  'from-fuchsia-600 to-purple-600'
];

export class ProfileService {
  static getProfiles(): UserProfile[] {
    try {
      const stored = localStorage.getItem(PROFILES_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_PROFILES;
  }

  static saveProfiles(profiles: UserProfile[]): void {
    try {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    } catch {}
  }

  static getActiveProfile(): UserProfile {
    const profiles = this.getProfiles();
    try {
      const activeId = localStorage.getItem(ACTIVE_PROFILE_KEY);
      if (activeId) {
        const found = profiles.find(p => p.id === activeId || p.name.toLowerCase() === activeId.toLowerCase());
        if (found) return found;
      }
    } catch {}
    return profiles[0] || DEFAULT_PROFILES[0];
  }

  static setActiveProfile(profile: UserProfile): void {
    try {
      localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
      window.dispatchEvent(new CustomEvent('vault-profile-changed', { detail: profile }));
    } catch {}
  }

  static addProfile(name: string): UserProfile {
    const trimmed = name.trim();
    const profiles = this.getProfiles();
    const colorIndex = profiles.length % PROFILE_COLOR_PALETTE.length;
    const newProfile: UserProfile = {
      id: trimmed.toLowerCase().replace(/\s+/g, '-'),
      name: trimmed,
      avatarColor: PROFILE_COLOR_PALETTE[colorIndex]
    };
    const updated = [...profiles, newProfile];
    this.saveProfiles(updated);
    this.setActiveProfile(newProfile);
    return newProfile;
  }
}
