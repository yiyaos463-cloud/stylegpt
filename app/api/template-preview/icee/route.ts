import { ICEE_PREVIEW_PDF_BASE64 } from '@/lib/builtin-templates/icee-preview'

export const runtime = 'nodejs'

export async function GET() {
  const pdf = Buffer.from(ICEE_PREVIEW_PDF_BASE64, 'base64')
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="ICCE_2026_author_instructions.pdf"',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
