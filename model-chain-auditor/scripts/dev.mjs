// 本地预览：直接以当前源码启动后端，不打包、不自动打开浏览器。
// 宿主（Desktop WebApp）运行时由 webapp.json 的 backend.command.entry 启动，走同一条路径。
import { createModelAuditorServer } from "../backend/server.mjs";

const port = Number(process.env.PORT || 4327);
const server = createModelAuditorServer({});
server.listen(port, "127.0.0.1", () => {
  console.log(`Model Chain Auditor: http://127.0.0.1:${server.address().port}/`);
  console.log(`历史报告目录：output/model-audits（作为 WebApp 运行时改用宿主提供的数据目录）`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.abortRunningJobs?.();
    server.close();
    server.closeAllConnections();
  });
}