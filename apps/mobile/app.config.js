const ANDROID_PACKAGE_ID = 'com.marketly.nigeria';

/** @type {({ config }: { config: import('expo/config').ExpoConfig }) => import('expo/config').ExpoConfig} */
module.exports = ({ config }) => {
  const appEnv = process.env.EXPO_PUBLIC_APP_ENV || 'development';
  const apiUrl =
    process.env.EXPO_PUBLIC_API_URL ||
    (appEnv === 'production'
      ? 'https://marketly.encif.com'
      : appEnv === 'staging'
        ? 'https://staging.marketly.encif.com'
        : 'http://10.0.2.2:3000');

  return {
    ...config,
    owner: 'encif-web',
    name: appEnv === 'staging' ? 'Marketly Staging' : 'Marketly',
    slug: 'marketly',
    scheme: 'marketly',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    newArchEnabled: true,
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#0F6B4E',
    },
    android: {
      package: ANDROID_PACKAGE_ID,
      versionCode: 1,
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#0F6B4E',
      },
      permissions: ['android.permission.CAMERA', 'android.permission.READ_MEDIA_IMAGES'],
      blockedPermissions: ['android.permission.RECORD_AUDIO'],
    },
    plugins: [
      'expo-asset',
      'expo-font',
      'expo-secure-store',
      [
        'expo-image-picker',
        {
          photosPermission: 'Marketly uses your photos so you can attach clear item pictures to your listings.',
          cameraPermission: 'Marketly uses your camera to photograph items for sale directly from your phone.',
        },
      ],
    ],
    extra: {
      ...config?.extra,
      eas: {
        projectId: '66121162-1f41-4f8c-b51e-4a23c0ecf457',
      },
      appEnv,
      apiUrl,
      androidPackageId: ANDROID_PACKAGE_ID,
      appVersion: '1.0.0',
    },
  };
};
