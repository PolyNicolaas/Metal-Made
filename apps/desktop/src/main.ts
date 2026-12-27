import { join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import details from '@metal-made/web/app.json';
import { app, BrowserWindow, Menu, net, protocol, session, shell, systemPreferences } from 'electron';
import settings from './desktop.json';
import { serveMills } from './mills';

const HOME = `${settings.scheme}://${details.id}/`;
const here = fileURLToPath(new URL('.', import.meta.url));
const web = join(here, 'web');
const isOurs = (address: string | undefined) => address?.startsWith(HOME) ?? false;
const onMac = process.platform === 'darwin';

app.setName(details.name);
// a scheme of its own keeps the page's storage, and lets it use the camera as a secure page
protocol.registerSchemesAsPrivileged([{ scheme: settings.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

/** Hands out the files of the web app, and no others. */
async function serve({ url }: Request): Promise<Response> {
  const { host, pathname } = new URL(url);
  const file = join(web, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  if (host !== details.id || !file.startsWith(web + sep)) return new Response(null, { status: 404 });
  try {
    const found = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(found.headers);
    // for a script this only counts when it runs as a worker. The STEP reader there makes code from text
    headers.set('Content-Security-Policy', file.endsWith('.js') ? settings.workerPolicy : settings.pagePolicy);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(found.body, { status: found.status, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/** Of everything a page can ask for, ours gets the camera, without sound. */
function allowCamera() {
  session.defaultSession.setPermissionRequestHandler((page, permission, answer, asked) => {
    const types = 'mediaTypes' in asked ? (asked.mediaTypes ?? []) : [];
    if (permission !== 'media' || !isOurs(page.getURL()) || !types.length || types.some((t) => t !== 'video')) return answer(false);
    if (!onMac) return answer(true);
    systemPreferences.askForMediaAccess('camera').then(answer, () => answer(false));
  });
  session.defaultSession.setPermissionCheckHandler((_, permission, origin, asked) => permission === 'media' && isOurs(`${origin.replace(/\/$/, '')}/`) && asked.mediaType !== 'audio');
}

function openWindow() {
  const window = new BrowserWindow({
    ...settings.window,
    title: details.name,
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const page = window.webContents;
  const openOutside = (address: string) => {
    if (/^https?:$/.test(URL.parse(address)?.protocol ?? '')) void shell.openExternal(address);
  };
  page.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  page.on('will-navigate', (event) => {
    if (isOurs(event.url)) return;
    event.preventDefault();
    openOutside(event.url);
  });
  page.on('will-attach-webview', (event) => event.preventDefault());
  serveMills(page, (event) => event.senderFrame === page.mainFrame && isOurs(event.senderFrame?.url));
  void window.loadURL(HOME);
}

// a second copy would be a second hand on the same mill
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    // a Mac needs the menu for copy and paste. Elsewhere the keys work without one
    Menu.setApplicationMenu(onMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]) : null);
    protocol.handle(settings.scheme, serve);
    allowCamera();
    openWindow();
  });
}
