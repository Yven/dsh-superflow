/**
 * Minimal MCP client over streamable HTTP.
 *
 * The Feishu Project MCP server is a plain HTTP endpoint (`url` plus an `X-Mcp-Token` header), so a Source can speak to it
 * without going through DSH's agent-scoped MCP client. Only what a Source needs is implemented: initialize the session and
 * call a tool.
 */
export interface McpCaller {
  call(name: string, args: Record<string, unknown>): Promise<unknown>
}

export interface McpOptions {
  url: string
  token?: string | undefined
  signal?: AbortSignal | undefined
  /** Per-request limit; a tool call that outlives it fails the poll rather than hanging the Source. */
  timeoutMs?: number
}

/** A tool call the MCP server answered with `isError`, carrying the server's message so a poll can report it. */
export class McpError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'McpError'
  }
}

/** Parses either a plain JSON body or the single SSE `data:` line MCP servers may answer with. */
function payload(text: string): unknown {
  const data = text.split('\n').find(line => line.startsWith('data:'))
  try {
    return JSON.parse(data ? data.slice(5).trim() : text)
  } catch {
    throw new McpError(`MCP answered something that is not JSON: ${text.slice(0, 200)}`)
  }
}

export function mcpClient(options: McpOptions): McpCaller {
  let session: string | undefined
  let nextId = 1
  let ready: Promise<void> | undefined

  const headers = (): Record<string, string> => ({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(options.token ? { 'X-Mcp-Token': options.token } : {}),
    ...(session ? { 'mcp-session-id': session } : {}),
  })

  const post = async (body: unknown): Promise<Response> => {
    const response = await fetch(options.url, {
      method: 'POST', headers: headers(), body: JSON.stringify(body),
      signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 60_000),
    })
    const id = response.headers.get('mcp-session-id')
    if (id) session = id
    return response
  }

  const rpc = async (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    const id = nextId++
    const response = await post({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })
    if (!response.ok) throw new McpError(`MCP ${method}: ${response.status} ${response.statusText}`, response.status)
    const body = payload(await response.text()) as { result?: unknown; error?: { message?: string } }
    if (body.error) throw new McpError(`MCP ${method}: ${body.error.message ?? 'error'}`)
    return body.result
  }

  const initialize = (): Promise<void> => {
    ready ??= (async () => {
      await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'dsh-superagent', version: '2' } })
      // A failed notification is not fatal: some servers treat the session as ready after initialize alone.
      await post({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => undefined)
    })()
    return ready
  }

  return {
    async call(name, args) {
      await initialize()
      const result = await rpc('tools/call', { name, arguments: args }) as { isError?: boolean; content?: { type: string; text?: string }[] }
      const text = result?.content?.filter(part => part.type === 'text').map(part => part.text ?? '').join('') ?? ''
      if (result?.isError) throw new McpError(`MCP tool ${name} failed: ${text.slice(0, 400)}`)
      // The server answers tool results as a JSON string inside a text block.
      // Some servers append a `log_id:` line after the JSON document.
      const end = text.lastIndexOf('}')
      try {
        return text ? JSON.parse(end >= 0 ? text.slice(0, end + 1) : text) : {}
      } catch {
        return text
      }
    },
  }
}
