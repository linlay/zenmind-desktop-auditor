import { execFile } from "node:child_process";

// 用系统原生目录选择器选取目录，返回 { ok, path } 或 { ok:false, canceled } / { ok:false, error }。
// 通过 execFileImpl 可注入假实现以便测试。

function escapeAppleScript(value) {
  return String(value).replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function escapePowerShellSingle(value) {
  return String(value).replace(/'/gu, "''");
}

function canceledLike(text) {
  return /cancel|abort|user canceled|取消/iu.test(String(text || ""));
}

function normalizeResult(stdout) {
  const dir = String(stdout || "").trim().split(/\r?\n/u)[0] || "";
  return dir ? { ok: true, path: dir } : { ok: false, canceled: true };
}

export function pickDirectory({
  startPath = "",
  platform = process.platform,
  execFileImpl = execFile,
  timeoutMs = 120_000
} = {}) {
  return new Promise((resolve) => {
    const handler = (error, stdout, stderr) => {
      if (error) {
        const text = `${error.message || ""} ${stderr || ""}`;
        if (canceledLike(text)) {
          resolve({ ok: false, canceled: true });
          return;
        }
        resolve({ ok: false, error: `无法打开系统目录选择器：${String(text).trim()}` });
        return;
      }
      resolve(normalizeResult(stdout));
    };

    if (platform === "darwin") {
      const defaultLocation = startPath
        ? ` default location (POSIX file "${escapeAppleScript(startPath)}")`
        : "";
      const script = `POSIX path of (choose folder with prompt "选择 CuteJ 数据目录"${defaultLocation})`;
      execFileImpl("/usr/bin/osascript", ["-e", script], { timeout: timeoutMs }, handler);
      return;
    }

    if (platform === "win32") {
      const ps = [
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -AssemblyName System.Drawing",
        // 先用一个屏幕外的 TopMost 窗口作为 owner：
        // 1) TopMost 保证弹出的对话框在 Z 序上始终在最前；
        // 2) owner 激活 + 发送一次 ALT 键，绕过 Windows 的“前台锁定”，
        //    让从后台 Node 进程派生的对话框能真正抢到前台焦点。
        "$owner = New-Object System.Windows.Forms.Form",
        "$owner.Text = '选择 CuteJ 数据目录'",
        "$owner.StartPosition = 'Manual'",
        "$owner.Location = New-Object System.Drawing.Point(-32000, -32000)",
        "$owner.Size = New-Object System.Drawing.Size(1, 1)",
        "$owner.FormBorderStyle = 'None'",
        "$owner.ShowInTaskbar = $false",
        "$owner.TopMost = $true",
        "$owner.Show()",
        "try { $owner.Activate() } catch {}",
        "[System.Windows.Forms.SendKeys]::SendWait('{ALT}')",
        "$f = New-Object System.Windows.Forms.FolderBrowserDialog",
        "$f.Description = '选择 CuteJ 数据目录'",
        "$f.ShowNewFolderButton = $true",
        `if ('${escapePowerShellSingle(startPath)}' -and (Test-Path -LiteralPath '${escapePowerShellSingle(startPath)}')) { $f.SelectedPath = '${escapePowerShellSingle(startPath)}' }`,
        "try {",
        "  if ($f.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }",
        "} catch { Write-Error $_ }",
        "finally { $f.Dispose(); $owner.Dispose() }"
      ].join("; ");
      execFileImpl(
        "powershell.exe",
        ["-NoProfile", "-STA", "-Command", ps],
        { timeout: timeoutMs },
        handler
      );
      return;
    }

    // Linux / 其他：按顺序尝试 zenity、kdialog。
    const candidates = [
      ["zenity", ["--file-selection", "--directory", ...(startPath ? ["--filename", `${startPath}/`] : [])]],
      ["kdialog", ["--getexistingdirectory", startPath].filter(Boolean)]
    ];
    let index = 0;
    const tryNext = () => {
      if (index >= candidates.length) {
        resolve({ ok: false, error: "当前系统没有可用的目录选择器（zenity / kdialog / osascript）。" });
        return;
      }
      const [command, args] = candidates[index];
      index += 1;
      execFileImpl(command, args, { timeout: timeoutMs }, (error, stdout) => {
        if (error) {
          tryNext();
          return;
        }
        resolve(normalizeResult(stdout));
      });
    };
    tryNext();
  });
}
