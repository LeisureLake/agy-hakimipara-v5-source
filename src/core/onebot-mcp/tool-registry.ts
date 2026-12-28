import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Fields, Output } from './contracts.js';
import type { compileToolContract } from './tool-contract.js';

export type Handler = (args: Fields, ...tail: unknown[]) => Promise<Output>;
type Contract = ReturnType<typeof compileToolContract>;
type Guard = (args: Fields) => Output | undefined;

export function guardedHandler(contract: Contract, authorize: Guard, execute: Handler): Handler {
  return async (raw, ...tail) => {
    let args: Fields;
    try {
      args = contract.decode(raw);
    } catch (error) {
      return { content: [{ type: 'text', text: `参数错误：${(error as Error).message}` }], isError: true };
    }
    const denied = authorize(args);
    if (denied) return denied;
    return execute(args, ...tail);
  };
}

export function createToolRegistry(sdk: Pick<McpServer, 'registerTool'>) {
  const registeredTools = new Map<string, Handler>();
  function publish(name: string, description: string, contract: Contract, authorize: Guard, execute: Handler) {
    const guarded = guardedHandler(contract, authorize, execute);
    const registered = sdk.registerTool(name, { description, inputSchema: contract.inputSchema }, async (args, extra) =>
      CallToolResultSchema.parse(await guarded(args, extra)),
    );
    // A rejected SDK registration cannot replace the handler in the local registry.
    registeredTools.set(name, guarded);
    return registered;
  }
  return { registeredTools, publish };
}
