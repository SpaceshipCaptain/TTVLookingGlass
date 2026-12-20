import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: ({ browser }) => ({
    name: 'TTV Looking Glass',
    description:
      'Helps you sync clips and vods across both Twitch.tv and Kick.com by generating links.',
    version: '0.0.1.41',
    icons: {
      48: 'icons/48.png',
      128: 'icons/128.png',
    },
    permissions: ['storage'],
    web_accessible_resources: [
      {
        resources: ['icons/twitch.svg', 'icons/kick.svg'],
        matches: ['https://*.twitch.tv/*', 'https://*.kick.com/*'],
      },
    ],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: '{b54ef0ac-b5f4-4083-b02d-f58dbcb7a42d}',
              data_collection_permissions: {
                required: ['none'],
              },
            },
          },
        }
      : {}),
  }),
});
