import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPowerShellTools } from './tools/powershell-tools.js';
import { registerSystemTools } from './tools/system-tools.js';
import { registerFileTools } from './tools/file-tools.js';

export function createServer() {
  const server = new McpServer({ name: 'powershell-mcp-server', version: '1.2.0' });
  registerPowerShellTools(server);
  registerSystemTools(server);
  registerFileTools(server);
  return server;
}
