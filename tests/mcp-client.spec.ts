import { createServer, type Server, type ServerResponse } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { mcpClient } from '../src/sources/mcp.ts'

let server: Server | undefined

afterEach(async () => { server?.close(); server = undefined })

/** Answers JSON-RPC on a loopback port; `answer` decides each body. */
async function serve(answer: (body: any, response: ServerResponse) => void): Promise<string> {
  const running = createServer((request, response) => {
    let raw = ''
    request.on('data', chunk => { raw += chunk })
    request.on('end', () => {
      response.setHeader('mcp-session-id', 'session-1')
      response.setHeader('content-type', 'application/json')
      answer(JSON.parse(raw), response)
    })
  })
  server = running
  await new Promise<void>(resolve => running.listen(0, '127.0.0.1', resolve))
  const address = running.address()
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/mcp`
}

describe('mcpClient', () => {
  it('initializes once, then calls a tool and parses the JSON text answer', async () => {
    const seen: string[] = []
    const url = await serve((body, response) => {
      seen.push(body.method)
      if (body.method === 'initialize') { response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { serverInfo: { name: 'fake' } } })); return }
      if (body.method === 'notifications/initialized') { response.end(''); return }
      response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify({ list: [{ count: 2 }] }) }] } }))
    })
    const client = mcpClient({ url, token: 't' })
    await expect(client.call('search_by_mql', { mql: 'SELECT 1' })).resolves.toEqual({ list: [{ count: 2 }] })
    await client.call('search_by_mql', { mql: 'SELECT 2' })
    expect(seen.filter(method => method === 'initialize')).toHaveLength(1)
  })

  it('drops the log_id line the server appends after the JSON document', async () => {
    const url = await serve((body, response) => {
      if (body.method === 'initialize') { response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} })); return }
      if (body.method === 'notifications/initialized') { response.end(''); return }
      response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '{"data":{"1":[]}}\nlog_id: 123' }] } }))
    })
    await expect(mcpClient({ url, token: 't' }).call('search_by_mql', { mql: 'SELECT 1' })).resolves.toEqual({ data: { 1: [] } })
  })

  it('reads an SSE answer', async () => {
    const url = await serve((body, response) => {
      if (body.method === 'initialize') { response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} })); return }
      if (body.method === 'notifications/initialized') { response.end(''); return }
      response.setHeader('content-type', 'text/event-stream')
      response.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '{"ok":true}' }] } })}\n\n`)
    })
    await expect(mcpClient({ url }).call('t', {})).resolves.toEqual({ ok: true })
  })

  it('reports a tool that answered with isError', async () => {
    const url = await serve((body, response) => {
      if (body.method === 'initialize') { response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} })); return }
      if (body.method === 'notifications/initialized') { response.end(''); return }
      response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: 'bad MQL' }] } }))
    })
    await expect(mcpClient({ url }).call('search_by_mql', {})).rejects.toThrow('bad MQL')
  })
})
