import { createMcpLabServer } from '../backend/server.mjs';
const server = createMcpLabServer({ preview: true });
server.listen(Number(process.env.PORT || 4184), '127.0.0.1', () => console.log(`MCP Lab preview: http://127.0.0.1:${server.address().port}/ (Desktop SDK unavailable outside Desktop)`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.closeLab());
