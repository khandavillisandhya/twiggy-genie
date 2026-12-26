import 'server-only'
import { z } from 'zod'
import { CommerceError, isCommerceErrorCode } from '@/lib/commerce/errors'
import {
  connectMcpClientForUser,
  MCP_TOOL_INPUT_SCHEMAS,
  MCP_TOOL_OUTPUT_SCHEMAS,
} from '@/lib/mcp/server'

export type McpToolName = keyof typeof MCP_TOOL_INPUT_SCHEMAS
type McpOutput<Name extends McpToolName> = z.infer<(typeof MCP_TOOL_OUTPUT_SCHEMAS)[Name]>

function readMcpErrorText(content: unknown) {
  if (!Array.isArray(content)) return ''
  return content.flatMap((part: unknown) => {
    if (!part || typeof part !== 'object' || !('type' in part) || part.type !== 'text') return []
    return 'text' in part && typeof part.text === 'string' ? [part.text] : []
  }).join('\n')
}

export async function callMcpToolForUser<Name extends McpToolName>(
  userId: string,
  name: Name,
  args: unknown,
): Promise<McpOutput<Name>> {
  const input = MCP_TOOL_INPUT_SCHEMAS[name].parse(args)
  const { client, close } = await connectMcpClientForUser(userId)
  try {
    const result = await client.callTool({
      name,
      arguments: Object.fromEntries(Object.entries(input)),
    })
    if (result.isError) {
      const text = readMcpErrorText(result.content)
      const match = /^([A-Z][A-Z0-9_]*):\s*([\s\S]*)$/.exec(text)
      if (match && isCommerceErrorCode(match[1])) {
        throw new CommerceError(match[1], match[2])
      }
      throw new Error(text || 'The MCP tool returned an error.')
    }
    return MCP_TOOL_OUTPUT_SCHEMAS[name].parse(result.structuredContent) as McpOutput<Name>
  } finally {
    await close()
  }
}
