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
  await check("document.querySelector('header #query-agent').value === 'lab-assistant' && !document.querySelector('#chat-send').disabled");
  assert.deepEqual(await inspect("[...document.querySelector('#query-agent').options].map(option => option.value)"), ['lab-assistant']);
  assert.deepEqual(await inspect("[...document.querySelector('#execute-agent').options].map(option => option.value)"), ['lab-executor']);
  assert.equal(await inspect("document.querySelector('#execute-agent-picker').hidden && !document.querySelector('#query-agent-picker').hidden"), true);
  assert.equal(await inspect("document.querySelector('h1').textContent.trim()"), 'Agent CLI Lab');
  assert.equal(await inspect("document.querySelector('aside').getBoundingClientRect().width"), 144);
  const aboutBottomGap = await inspect("document.querySelector('aside').getBoundingClientRect().bottom - document.querySelector('#open-about').getBoundingClientRect().bottom");
  assert.ok(aboutBottomGap >= 0 && aboutBottomGap <= 20);
  assert.equal(await inspect("document.querySelector('#open-about').getBoundingClientRect().top > document.querySelector('#open-history').getBoundingClientRect().top"), true);
  await check("/^v[0-9]+[.][0-9]+[.][0-9]+$/.test(document.querySelector('#nav-version').textContent)");
  await inspect("document.querySelector('#open-about').click()");
  await check("document.querySelector('#about-dialog').open && document.querySelector('#about-version').textContent === document.querySelector('#nav-version').textContent");
  await inspect("document.querySelector('#about-dialog form button').click()");
  const toolbar = await inspect("[...document.querySelector('#chat-options').children].map(control => { const bounds = control.getBoundingClientRect(); return bounds.top + bounds.height / 2; })");
  assert.equal(toolbar.length, 3);
  assert.ok(Math.max(...toolbar) - Math.min(...toolbar) <= 2);
  assert.match(await inspect("document.querySelector('[data-page=chat]').textContent"), /对话\s+Query/u);
  assert.match(await inspect("document.querySelector('[data-page=execute]').textContent"), /执行\s+Execute/u);
  await inspect("document.querySelector('#chat-options .composer-action').click()");
  await check("document.querySelector('dialog[open]').textContent.includes('跟随智能体')");
  await inspect("document.querySelector('dialog[open] .composer-dialog-header button').click()");
  await inspect("document.querySelector('#chat-options .composer-action:last-child').click()");
  await check("document.querySelector('dialog[open]').textContent.includes('--timeout')");
  if (media !== '-') {
    await inspect("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    await writeFile(media + '-options.png', (await window.webContents.capturePage()).toPNG());
  }
  await inspect("document.querySelector('dialog[open] .composer-dialog-header button').click()");
  if (media !== '-') await writeFile(media + '-chat.png', (await window.webContents.capturePage()).toPNG());
  for (const message of ['Remember cli-lab-marker', 'Recall the marker', '500 字测试（流式）']) {
    await inspect(`document.querySelector('#chat-message').value = ${JSON.stringify(message)}; document.querySelector('#chat-send').click()`);
    if (message.includes('流式')) {
      await check(`(() => {
        const reply = document.querySelector('.bubble.assistant:last-child');
        return reply?.getAttribute('aria-busy') === 'true' && reply.textContent.includes('窗前的光') &&
          !reply.textContent.includes('正文末尾。') && document.querySelector('#chat-send').disabled;
      })()`);
    }
    await check("!document.querySelector('#chat-send').disabled && document.querySelector('#chat-message').value === ''");
  }
  assert.equal(await inspect("document.querySelectorAll('.bubble.assistant').length"), 3);
  assert.equal(await inspect("document.querySelector('.bubble.assistant:last-child').hasAttribute('aria-busy')"), false);
  assert.match(await inspect("document.querySelector('.bubble.assistant:last-child').textContent"), /正文末尾。/u);
  assert.ok(await inspect("[...document.querySelector('.bubble.assistant:last-child').textContent].length > 500"));
  const closeHistory = () => inspect("document.querySelector('#call-history form button').click()");
  await inspect("document.querySelector('.bubble.user button').click()");
  await check("document.querySelector('#call-history').open && document.querySelector('#history-detail').textContent.includes('Remember cli-lab-marker')");
  assert.equal(await inspect("document.querySelectorAll('#history-entries li').length"), 3);
  await inspect("document.querySelector('#history-entries li:nth-child(2) button').click()");
  assert.match(await inspect("document.querySelector('#history-detail').textContent"), /Recall the marker/u);
  await closeHistory();
  await inspect("location.hash='execute'");
  await check("document.querySelector('header #execute-agent').value === 'lab-executor' && document.querySelector('#query-agent-picker').hidden && !document.querySelector('#execute-agent-picker').hidden && !document.querySelector('#execute-send').disabled && !document.querySelector('[data-view=execute]').hidden");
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
  await inspect("location.hash='chat'");
  await check("!document.querySelector('[data-view=chat]').hidden && document.querySelector('header #query-agent').value === 'lab-assistant'");
  assert.equal(await inspect("document.querySelectorAll('.bubble.user').length"), 3);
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
  assert.equal(await inspect("document.querySelectorAll('#history-entries li').length"), 10);
  if (media !== '-') {
    await inspect("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    await writeFile(media + '-history.png', (await window.webContents.capturePage()).toPNG());
  }
  await closeHistory();
  await inspect("location.hash='observe'");
  await check("!document.querySelector('[data-view=observe]').hidden");
  assert.equal(await inspect("document.querySelector('header #query-agent').value"), 'lab-assistant');
  assert.match(await inspect("document.querySelector('[data-view=observe] .view-hint').textContent"), /每行显示一个原始事件/u);
  assert.equal(await inspect("getComputedStyle(document.querySelector('#event-panel')).overflowY"), 'auto');
  assert.equal(await inspect("document.querySelector('#event-panel').getBoundingClientRect().bottom > 670"), true);
  window.setContentSize(390, 720);
  await check("innerWidth <= 390 && document.documentElement.scrollWidth <= innerWidth");
  assert.equal(await inspect("document.querySelector('#open-history').getBoundingClientRect().top >= document.querySelector('[data-page=provider]').getBoundingClientRect().bottom"), true);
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
  await inspect("location.hash='chat'");
  await check("!document.querySelector('[data-view=chat]').hidden && !document.querySelector('#chat-send').disabled");
  await inspect("document.querySelector('#chat-message').value = 'Ask a question'; document.querySelector('#chat-send').click()");
  await check("document.querySelector('.hitl-card h4')?.textContent.includes('人工提问') && !document.querySelector('#chat-send').disabled");
  assert.equal(await inspect("document.querySelectorAll('.hitl-card').length"), 1);
  assert.equal(await inspect("document.querySelector('.hitl-card strong').textContent"), 'Choose');
  assert.match(await inspect("document.querySelector('.hitl-card li').textContent"), /^A/u);
  assert.match(await inspect("document.querySelector('.hitl-card').textContent"), /退出码 4/u);
  if (media !== '-') await writeFile(media + '-hitl.png', (await window.webContents.capturePage()).toPNG());
  await inspect("location.hash='tests'");
  await check("!!document.querySelector('[data-test-run=query-sse]')");
  for (const action of ['query', 'execute']) {
    await inspect(`document.querySelector('[data-test-run=${action}-sse]').click()`);
    await check(`document.querySelector('#exit-${action}-sse').textContent === '0' &&
      document.querySelector('#test-status').textContent.includes('SSE 验证通过')`);
    const output = await inspect("document.querySelector('#test-stdout').textContent");
    assert.match(output, /event: message[\s\S]*"type":"content\.delta"[\s\S]*data: \[DONE\]/u);
    if (action === 'execute') assert.match(output, /event: execute\.result/u);
  }
  console.log('Electron agent selectors, About, composer toolbar, streaming, SSE diagnostics and HITL checks passed.');
}
smoke().then(() => app.exit(0), error => { console.error(error); app.exit(1); });
