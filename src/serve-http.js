import { createListener } from './http.js';

createListener(process.env.POWERSHELL_MCP_TOKEN_SHA256).listen(8001, '127.0.0.1');
