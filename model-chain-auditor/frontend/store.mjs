// 页面共享状态与思考强度常量。本模块只存数据，不做 DOM 操作，避免与视图模块互相依赖。
export const state = {
  job: null,
  // 活动中的审计任务：jobId -> { timer, singleModelKey }。支持全量审计与单模型重测并行。
  activeJobs: new Map(),
  config: null,
  report: null,
  catalog: null,
  // 全量审计的结果（流式 partialResults 或最终 report.results），作为卡片展示基准。
  fullResults: [],
  // 单模型重测结果：modelKey -> items；优先于全量结果显示在该模型卡片上。
  singleResults: new Map(),
  // 模型卡片渲染引用：modelKey -> DOM / chips / 结果区 / 元信息
  catalogCards: new Map(),
  catalogChipEls: new Map(),
  catalogResultEls: new Map(),
  catalogMeta: new Map(),
  lastHistoryRefreshJobId: "",
  // 最近一次「发现全部模型」的诊断上下文，供「复制诊断信息」使用。
  lastDiscovery: null,
  // 目录浏览器弹窗状态
  dirPicker: { path: "", parent: "", busy: false }
};

// 思考强度档位：低 / 中 / 高 / 超高 / 最高
export const EFFORT_ORDER = ["LOW", "MEDIUM", "HIGH", "XHIGH", "MAX"];
export const EFFORT_LABELS = { LOW: "低", MEDIUM: "中", HIGH: "高", XHIGH: "超高", MAX: "最高" };