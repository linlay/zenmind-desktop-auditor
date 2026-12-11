// 页面入口：绑定事件、加载配置与历史、接管仍在运行的任务。
import { elements } from "./dom.mjs";
import { state } from "./store.mjs";
import { api } from "./api.mjs";
import { loadConfig, saveConnection } from "./connection.mjs";
import { pickDataHome, navigateDir, confirmDirPicker, pickDataHomeNative } from "./directory-picker.mjs";
import { discoverModels } from "./discovery.mjs";
import { startAudit, stopAudit, initPolling, renderJob } from "./jobs.mjs";
import { copyReport, exportReport } from "./report.mjs";
import { loadHistory } from "./history.mjs";

function bindEvents() {
  elements.saveConfigButton.addEventListener("click", () => void saveConnection());
  elements.pickDataHomeButton.addEventListener("click", () => void pickDataHome());
  elements.dirPickerUp.addEventListener("click", () => {
    if (elements.dirPickerPath.textContent === "请选择磁盘") {
      void navigateDir("");
    } else if (state.dirPicker.parent) {
      void navigateDir(state.dirPicker.parent);
    }
  });
  elements.dirPickerHome.addEventListener("click", () => void navigateDir(""));
  elements.dirPickerClose.addEventListener("click", () => elements.dirPickerDialog.close());
  elements.dirPickerCancel.addEventListener("click", () => elements.dirPickerDialog.close());
  elements.dirPickerConfirm.addEventListener("click", confirmDirPicker);
  elements.dirPickerUseNative.addEventListener("click", () => {
    elements.dirPickerDialog.close();
    void pickDataHomeNative();
  });
  elements.dirPickerDialog.addEventListener("click", (event) => {
    if (event.target === elements.dirPickerDialog) elements.dirPickerDialog.close();
  });
  elements.discoverButton.addEventListener("click", () => void discoverModels());
  elements.startButton.addEventListener("click", () => void startAudit());
  elements.stopButton.addEventListener("click", () => void stopAudit());
  elements.copyButton.addEventListener("click", () => void copyReport());
  elements.exportButton.addEventListener("click", exportReport);
  elements.refreshHistoryButton.addEventListener("click", () => void loadHistory());
  elements.closeResultDialog.addEventListener("click", () => elements.resultDialog.close());
  elements.resultDialog.addEventListener("click", (event) => {
    if (event.target === elements.resultDialog) elements.resultDialog.close();
  });
}

async function init() {
  bindEvents();
  await loadConfig();
  void loadHistory();
  try {
    const payload = await api("/api/runs");
    for (const job of payload.jobs || []) {
      if (["queued", "running"].includes(job.status)) {
        initPolling(job.id, job.options?.singleModelKey || "", job.status);
        renderJob(job);
      }
    }
  } catch {
    // No run history yet.
  }
}

void init();