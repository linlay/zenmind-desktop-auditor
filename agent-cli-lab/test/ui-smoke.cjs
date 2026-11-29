const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { app, BrowserWindow } = require('electron');
if (process.env.CLI_LAB_BROWSER_PROFILE) app.setPath('userData', process.env.CLI_LAB_BROWSER_PROFILE);

const [origin, media] = process.argv.slice(-2);
async function smoke() {
  await app.whenReady();
  const window = new BrowserWindow({ show: false, useContentSize: true, width: 1280, height: 720,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const inspect = script => window.webContents.executeJavaScript(script);
  const check = (expression) => inspect(`new Promise((resolve, reject) => {
    const end = performance.now() + 8000;
    function wait() {
      if (${expression}) resolve(true);
      else if (performance.now() > end) reject(Error('UI state did not update'));
      else setTimeout(wait, 50);
    }
    wait();
  })`);
  await window.loadURL(origin);
  await check("document.querySelector('header #agent').value === 'lab-assistant' && !document.querySelector('#chat-send').disabled");
  assert.equal(await inspect("document.querySelectorAll('select#agent').length"), 1);
  assert.equal(await inspect("document.querySelector('aside').getBoundingClientRect().width"), 144);
  if (media !== '-') await writeFile(media + '-chat.png', (await window.webContents.capturePage()).toPNG());
  await inspect("location.hash='execute'");
  await check("document.querySelector('header #agent').value === 'lab-assistant' && !document.querySelector('#execute-send').disabled");
  await inspect("location.hash='tests'");
  await check("!!document.querySelector('[data-test-run=version]')");
  await inspect("document.querySelector('[data-test-run=version]').click()");
  await check("document.querySelector('#test-stdout').innerText.trim() !== '—' && document.querySelector('#test-status').innerText.includes('退出码 0')");
  assert.equal(await inspect("document.querySelector('.command-list').scrollHeight > document.querySelector('.command-list').clientHeight"), true);
  assert.equal(await inspect("getComputedStyle(document.querySelector('#test-stdout')).overflowY"), 'visible');
  await inspect("document.querySelector('.command-list').scrollTop = 160;");
  await check("document.querySelector('.command-list').scrollTop > 0 && scrollY === 0");
  await inspect("document.querySelector('.command-list').scrollTop = 0;");
  if (media !== '-') await writeFile(media + '-tests.png', (await window.webContents.capturePage()).toPNG());
  await inspect("location.hash='provider'");
  await check("document.querySelector('#provider-save') && document.querySelector('#provider-model').value === 'fixture-model'");
  assert.equal(await inspect("document.querySelector('#provider-key').value"), '');
  await inspect("document.querySelector('#provider-test').click()");
  await check("document.querySelector('#provider-status').innerText.includes('已收到模型回复')");
  window.setContentSize(390, 720);
  await check("innerWidth <= 390 && document.documentElement.scrollWidth <= innerWidth");
  if (media !== '-') await writeFile(media + '-narrow.png', (await window.webContents.capturePage()).toPNG());
  window.webContents.debugger.attach('1.3');
  await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await check("matchMedia('(prefers-color-scheme: dark)').matches");
  if (media !== '-') await writeFile(media + '-dark.png', (await window.webContents.capturePage()).toPNG());
  console.log('Electron shared Agent selector, independent command scrolling, Provider and narrow layout passed.');
}
smoke().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
