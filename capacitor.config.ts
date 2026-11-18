import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mycloudvault.app',
  appName: 'CloudVault',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true
  },
  plugins: {
    Preferences: {},
    Network: {},
    Filesystem: {}
  }
};

export default config;
