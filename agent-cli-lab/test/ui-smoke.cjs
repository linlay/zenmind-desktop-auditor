const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { app, BrowserWindow } = require('electron');
if (process.env.CLI_LAB_BROWSER_PROFILE) app.setPath('userData', process.env.CLI_LAB_BROWSER_PROFILE);

const [origin, media] = process.argv.slice(-2);
async function smoke() {
  await app.whenReady();
  const window = new BrowserWindow({ show: false, useContentSize: true, width: 1280, height: 720,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const inspect = script => window.webContents.executeJavaScript(script).catch(error => {
    throw Error('Renderer assertion failed for ' + script, { cause: error });
  });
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
  for (const message of ['Remember cli-lab-marker', 'Recall the marker']) {
    await inspect(`document.querySelector('#chat-message').value = ${JSON.stringify(message)}; document.querySelector('#chat-send').click()`);
    await check("!document.querySelector('#chat-send').disabled && document.querySelector('#chat-message').value === ''");
  }
  const closeHistory = () => inspect("document.querySelector('#call-history form button').click()");
  await inspect("document.querySelector('.bubble.user button').click()");
  await check("document.querySelector('#call-history').open && document.querySelector('#history-detail').textContent.includes('Remember cli-lab-marker')");
  assert.equal(await inspect("document.querySelectorAll('#history-entries li').length"), 2);
  await inspect("document.querySelector('#history-entries li:first-child button').click()");
  assert.match(await inspect("document.querySelector('#history-detail').textContent"), /Recall the marker/u);
  await closeHistory();
  await inspect("location.hash='execute'");
  await check("document.querySelector('header #agent').value === 'lab-assistant' && !document.querySelector('#execute-send').disabled && !document.querySelector('[data-view=execute]').hidden");
  assert.equal(await inspect("document.querySelectorAll('#execute-example option').length"), 5);
  const pick = value => inspect(`(() => {
    const picker = document.querySelector('#execute-example');
    picker.value = '${value}';
    picker.dispatchEvent(new Event('change'));
  })()`);
  await pick('order');
  assert.equal(await inspect("JSON.parse(document.querySelector('#execute-input').value).orderId"), 'ZM-1042');
  assert.equal(await inspect("JSON.parse(document.querySelector('#execute-schema').value).properties.totalCents.type"), 'integer');
  await pick('ticket');
  await inspect("document.querySelector('#execute-send').click()");
  await check("document.querySelector('#execute-output').innerText.includes('billing')");
  await inspect("document.querySelector('#execute-history').click()");
  await check("document.querySelector('#call-history').open && document.querySelector('#history-detail').textContent.includes('--message=')");
  assert.match(await inspect("document.querySelector('#history-detail').textContent"), /--input-file 内容.*ZM-2048.*--output-schema 内容.*stdout.*billing/su);
  assert.equal(await inspect("document.querySelectorAll('#history-entries li').length"), 1);
  await closeHistory();
  if (media !== '-') await writeFile(media + '-execute.png', (await window.webContents.capturePage()).toPNG());
  await inspect("location.hash='tests'");
  await check("!!document.querySelector('[data-test-run=version]')");
  await inspect("document.querySelector('[data-test-run=version]').click()");
  await check("document.querySelector('#test-stdout').innerText.trim() !== '—' && document.querySelector('#test-status').innerText.includes('退出码 0')");
  assert.equal(await inspect("document.querySelector('.command-list').scrollHeight > document.querySelector('.command-list').clientHeight"), true);
  assert.equal(await inspect("Math.abs(document.querySelector('.command-list').clientHeight - document.querySelector('.test-output').clientHeight) < 3"), true);
  assert.equal(await inspect("document.querySelector('.command-list').getBoundingClientRect().bottom > 670"), true);
  await inspect("document.querySelector('#test-stdout').textContent = 'Long diagnostic output\\n'.repeat(110)");
  await inspect("document.querySelector('.command-list').scrollTop = 160");
  await check("document.querySelector('.command-list').classList.contains('is-scrolling') && document.querySelector('.test-output').scrollTop === 0");
  await inspect("document.querySelector('.test-output').scrollTop = 250");
  await check("document.querySelector('.test-output').classList.contains('is-scrolling') && document.querySelector('.command-list').scrollTop === 160 && scrollY === 0");
  assert.equal(await inspect("document.querySelector('#test-title').getBoundingClientRect().top >= document.querySelector('.test-output').getBoundingClientRect().top"), true);
  assert.equal(await inspect("getComputedStyle(document.querySelector('.test-output'), '::-webkit-scrollbar').width"), '4px');
  const outputWidth = await inspect("document.querySelector('.test-output').clientWidth");
  await check("!document.querySelector('.test-output').classList.contains('is-scrolling')");
  assert.equal(await inspect("document.querySelector('.test-output').clientWidth"), outputWidth);
  await inspect("document.querySelector('.command-list').scrollTop = 0; document.querySelector('[data-test-run=version]').click()");
  if (media !== '-') await writeFile(media + '-tests.png', (await window.webContents.capturePage()).toPNG());
  await inspect("location.hash='provider'");
  await check("document.querySelector('#provider-save') && document.querySelector('#provider-model').value === 'fixture-model'");
  assert.equal(await inspect("document.querySelector('#provider-key').value"), '');
  await inspect("document.querySelector('#provider-test').click()");
  await check("document.querySelector('#provider-status').innerText.includes('已收到模型回复')");
  await inspect("document.querySelector('#open-history').click()");
  await check("document.querySelector('#call-history').open && document.querySelector('#history-detail').textContent.includes('测试 Provider')");
  assert.equal(await inspect("document.querySelectorAll('#history-entries li').length"), 8);
  if (media !== '-') {
    await inspect("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    await writeFile(media + '-history.png', (await window.webContents.capturePage()).toPNG());
  }
  await closeHistory();
  await inspect("location.hash='observe'");
  await check("!document.querySelector('[data-view=observe]').hidden");
  assert.equal(await inspect("getComputedStyle(document.querySelector('#event-panel')).overflowY"), 'auto');
  assert.equal(await inspect("document.querySelector('#event-panel').getBoundingClientRect().bottom > 670"), true);
  window.setContentSize(390, 720);
  await check("innerWidth <= 390 && document.documentElement.scrollWidth <= innerWidth");
  await inspect("location.hash='tests'");
  await check("document.querySelector('.test-output').getBoundingClientRect().top >= document.querySelector('.command-list').getBoundingClientRect().bottom && document.documentElement.scrollHeight <= innerHeight");
  if (media !== '-') await writeFile(media + '-narrow.png', (await window.webContents.capturePage()).toPNG());
  window.webContents.debugger.attach('1.3');
  await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await check("document.documentElement.dataset.theme === 'dark'");
  const darkBackground = await inspect("getComputedStyle(document.body).backgroundColor");
  await inspect("document.querySelector('#theme-toggle').click()");
  await check("document.documentElement.dataset.theme === 'light'");
  assert.notEqual(await inspect("getComputedStyle(document.body).backgroundColor"), darkBackground);
  await window.loadURL(origin);
  await check("document.documentElement.dataset.theme === 'light'");
  await inspect("document.querySelector('#theme-toggle').click()");
  await check("document.documentElement.dataset.theme === 'dark'");
  if (media !== '-') await writeFile(media + '-dark.png', (await window.webContents.capturePage()).toPNG());
  console.log('Electron presets, both CLI scrolling regions, theme switching, Provider and narrow layout passed.');
}
smoke().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
