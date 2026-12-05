import os from 'node:os';

// Sample the serving process, not Electron main or the whole computer.
export function createHealthService() {
  let previousCpu = process.cpuUsage();
  let previousTime = process.hrtime.bigint();
  let cpuPercent = null;
  let sampleSeconds = null;
  return {
    snapshot() {
      const time = process.hrtime.bigint();
      const elapsed = Number(time - previousTime) / 1e9;
      if (elapsed >= 1) {
        const current = process.cpuUsage();
        cpuPercent = Math.round(((current.user - previousCpu.user + current.system - previousCpu.system) / 1e6 / elapsed) * 1000) / 10;
        sampleSeconds = Math.round(elapsed * 10) / 10;
        previousCpu = current;
        previousTime = time;
      }
      const memory = process.memoryUsage();
      return {
        status: 'ok', app: 'personal-workbench', checkedAt: new Date().toISOString(),
        runtime: { nodeVersion: process.versions.node, electronVersion: process.versions.electron || null, platform: process.platform, arch: process.arch, pid: process.pid, uptimeSeconds: Math.floor(process.uptime()) },
        cpu: { percent: cpuPercent, sampleSeconds, logicalCores: os.cpus().length },
        memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed, heapTotalBytes: memory.heapTotal, externalBytes: memory.external },
        system: { totalMemoryBytes: os.totalmem(), freeMemoryBytes: os.freemem() }
      };
    }
  };
}
