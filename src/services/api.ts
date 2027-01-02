import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { ProfileService } from './profile';

const TOKEN_KEY = 'cloudvault_auth_token';

// Use VITE_API_BASE_URL when configured (required for native Capacitor APK builds);
// on Capacitor native platforms, fall back to production Pages URL if env var was omitted at build time.
// On web browsers, empty string uses same-origin relative /api/* paths.
const DEFAULT_NATIVE_API_URL = 'https://my-cloud-vault.pages.dev';
const RAW_API_URL = (import.meta.env.VITE_API_BASE_URL || '').trim()
  || (Capacitor.isNativePlatform() ? DEFAULT_NATIVE_API_URL : '');
export const API_BASE_URL = RAW_API_URL.replace(/\/$/, '');

export class ApiClient {
  private static cachedToken: string | null = null;

  static async getToken(): Promise<string | null> {
    if (this.cachedToken) return this.cachedToken;
    try {
      const { value } = await Preferences.get({ key: TOKEN_KEY });
      if (value) {
        this.cachedToken = value;
        return value;
      }
    } catch {}

    // Fallback to localStorage if Preferences is cold
    try {
      const localVal = localStorage.getItem(TOKEN_KEY);
      if (localVal) {
        this.cachedToken = localVal;
        return localVal;
      }
    } catch {}

    return null;
  }

  static async setToken(token: string): Promise<void> {
    this.cachedToken = token;
    await Preferences.set({ key: TOKEN_KEY, value: token });
    // Also mirror to localStorage for instantaneous synchronous access across tabs/components
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {}
  }

  static async clearToken(): Promise<void> {
    this.cachedToken = null;
    await Preferences.remove({ key: TOKEN_KEY });
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  static getFullUrl(path: string): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${API_BASE_URL}${cleanPath}`;
  }

  static getSyncToken(): string | null {
    if (this.cachedToken) return this.cachedToken;
    try {
      const localVal = localStorage.getItem(TOKEN_KEY);
      if (localVal) {
        this.cachedToken = localVal;
        return localVal;
      }
    } catch {}
    return null;
  }

  static getAuthenticatedUrl(path: string): string {
    const base = this.getFullUrl(path);
    const token = this.getSyncToken();
    if (!token) return base;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}token=${encodeURIComponent(token)}`;
  }

  static async fetchWithAuth(path: string, options: RequestInit = {}): Promise<Response> {
    const url = this.getFullUrl(path);
    const headers = new Headers(options.headers || {});

    // In Capacitor native or if token is stored, send Bearer token
    const token = await this.getToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    // Attach active family profile name in header for backend auditing & filtering
    const activeProfile = ProfileService.getActiveProfile();
    if (activeProfile?.name && !headers.has('X-Uploaded-By')) {
      headers.set('X-Uploaded-By', activeProfile.name);
    }

    // Always include credentials for cookies on same-origin web
    const fetchOptions: RequestInit = {
      ...options,
      headers,
      credentials: options.credentials || 'include'
    };

    const response = await fetch(url, fetchOptions);

    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('vault-unauthorized'));
    }

    return response;
  }

  static async login(pinOrPassword: string): Promise<{ success: boolean; token?: string; error?: string }> {
    try {
      const res = await fetch(this.getFullUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ password: pinOrPassword.trim() })
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          success: false,
          error: `Unexpected server response (HTTP ${res.status}) from ${this.getFullUrl('/api/auth/login')}`
        };
      }

      const data = await res.json() as any;
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || 'Login failed' };
      }

      if (data.token) {
        await this.setToken(data.token);
      }

      return { success: true, token: data.token };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error during login' };
    }
  }

  static async checkAuth(): Promise<boolean> {
    try {
      const res = await this.fetchWithAuth('/api/auth/check');
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          success: false,
          error: `Unexpected server response (HTTP ${res.status}) from ${this.getFullUrl('/api/auth/login')}`
        };
      }

      const data = await res.json() as any;
        return !!data.authenticated;
      }
      return false;
    } catch {
      return false;
    }
  }

  static async logout(): Promise<void> {
    try {
      await this.fetchWithAuth('/api/auth/logout', { method: 'POST' });
    } catch {}
    await this.clearToken();
  }
}
