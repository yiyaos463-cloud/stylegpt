// 简单的OAuth实现
import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  return NextResponse.json({ message: 'OAuth endpoint' }, { status: 200 })
}

export async function POST(request: NextRequest) {
  return NextResponse.json({ message: 'OAuth endpoint' }, { status: 200 })
}