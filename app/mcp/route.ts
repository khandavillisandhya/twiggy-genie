import { handleMcpRequest } from '@/lib/mcp/server'
import type { NextRequest } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(request: NextRequest) {
  return handleMcpRequest(request)
}

export function POST(request: NextRequest) {
  return handleMcpRequest(request)
}

export function DELETE(request: NextRequest) {
  return handleMcpRequest(request)
}
