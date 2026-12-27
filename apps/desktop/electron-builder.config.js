import app from '../web/src/config/app.json' with { type: 'json' };
import desktop from './src/desktop.json' with { type: 'json' };

const { APP_VERSION } = process.env; // set by the workflow, so every build has its own

/** Makes the downloads. Nothing is signed with a paid certificate, so both systems warn at the first start. */
export default {
  appId: app.appId,
  productName: app.name,
  artifactName: `${app.id}-\${os}-\${arch}.\${ext}`,
  ...(APP_VERSION && { extraMetadata: { version: APP_VERSION } }),
  directories: { output: 'release' },
  files: ['dist/**'],
  publish: null, // the workflow uploads the downloads itself
  mac: {
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }],
    category: 'public.app-category.graphics-design',
    identity: '-', // signed as nobody in particular, which Apple's own chips need to run it at all
    hardenedRuntime: false,
    extendInfo: desktop.macAsks,
  },
  win: { target: [{ target: 'nsis', arch: ['x64'] }] },
};
