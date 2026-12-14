// 浏览器内置目录树：在页面里直接浏览目录并选择（系统对话框在 Windows 上易被前台锁压制，且是古董树形 UI）。
import { elements } from "./dom.mjs";
import { state } from "./store.mjs";
import { api } from "./api.mjs";

export async function pickDataHome() {
  const initial = elements.dataHome.value.trim();
  elements.dirPickerDialog.showModal();
  await navigateDir(initial);
}

export async function navigateDir(requestedPath) {
  if (state.dirPicker.busy) return;
  state.dirPicker.busy = true;
  elements.dirPickerError.textContent = "";
  elements.dirPickerList.textContent = "";
  const empty = document.createElement("div");
  empty.className = "dir-picker-empty";
  empty.textContent = "正在读取目录…";
  elements.dirPickerList.append(empty);
  try {
    // 空路径交给服务端决定：Windows 回到磁盘列表，其它系统回到主目录
    const data = await api(`/api/fs/list?path=${encodeURIComponent(requestedPath)}`);
    renderDirList(data);
  } catch (error) {
    elements.dirPickerError.textContent = error.message;
    elements.dirPickerList.textContent = "";
    const row = document.createElement("div");
    row.className = "dir-picker-empty";
    row.textContent = "目录读取失败：" + error.message;
    elements.dirPickerList.append(row);
  } finally {
    state.dirPicker.busy = false;
  }
}

export function renderDirList(data) {
  state.dirPicker.path = data.cwd || "";
  state.dirPicker.parent = data.parent || "";
  const isDriveTier = !data.cwd;
  elements.dirPickerPath.textContent = isDriveTier ? "请选择磁盘" : data.cwd;
  elements.dirPickerUp.disabled = !data.parent && !isDriveTier;
  elements.dirPickerHomeLabel.textContent = isDriveTier ? "刷新" : "主目录";
  if (data.error && data.fellBack) {
    elements.dirPickerError.textContent = `目录不可访问，已跳转到上一级：${data.error}`;
  } else if (data.error) {
    elements.dirPickerError.textContent = data.error;
  }
  // 磁盘层或目录读取失败时不允许直接“选择此目录”
  elements.dirPickerConfirm.disabled = Boolean(isDriveTier || data.error);
  elements.dirPickerList.textContent = "";

  if (isDriveTier && data.roots.length) {
    for (const root of data.roots) {
      const row = document.createElement("li");
      row.className = "dir-picker-row drive";
      row.innerHTML = `<svg class="icon"><use href="#i-drive"></use></svg><span class="dir-picker-name"></span><span class="dir-picker-path">本地磁盘</span>`;
      row.querySelector(".dir-picker-name").textContent = root;
      row.addEventListener("click", () => void navigateDir(root));
      elements.dirPickerList.append(row);
    }
    return;
  }

  if (!data.entries.length) {
    const empty = document.createElement("li");
    empty.className = "dir-picker-empty";
    empty.textContent = "此目录下没有子文件夹。";
    elements.dirPickerList.append(empty);
    return;
  }

  for (const entry of data.entries) {
    const row = document.createElement("li");
    row.className = "dir-picker-row";
    row.innerHTML = `<svg class="icon"><use href="#i-folder"></use></svg><span class="dir-picker-name"></span>`;
    row.querySelector(".dir-picker-name").textContent = entry.name;
    row.title = entry.path;
    row.addEventListener("click", () => void navigateDir(entry.path));
    elements.dirPickerList.append(row);
  }
}

export function confirmDirPicker() {
  const picked = state.dirPicker.path;
  if (!picked) return;
  elements.dataHome.value = picked;
  elements.connectionHint.textContent = "已选择目录，点击「保存连接配置」生效。";
  elements.dirPickerDialog.close();
}

// 弹窗底部的「改用系统对话框」兜底入口
export async function pickDataHomeNative() {
  try {
    const result = await api("/api/pick-directory", {
      method: "POST",
      body: JSON.stringify({ startPath: elements.dataHome.value.trim() })
    });
    if (result.ok && result.path) {
      elements.dataHome.value = result.path;
      elements.connectionHint.textContent = "已选择目录，点击「保存连接配置」生效。";
    } else if (!result.canceled) {
      elements.connectionHint.textContent = result.error || "选择目录失败";
    }
  } catch (error) {
    elements.connectionHint.textContent = error.message;
  }
}