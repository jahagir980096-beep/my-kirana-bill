import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'np.com.mykiranabill.app',
  appName: 'My Kirana Bill',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
