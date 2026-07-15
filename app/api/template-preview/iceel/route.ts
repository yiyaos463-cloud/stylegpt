import { ICEEL_PREVIEW_PDF_BASE64 } from '@/lib/builtin-templates/iceel-preview'

export const runtime = 'nodejs'

export async function GET() {
  const pdf = Buffer.from(ICEEL_PREVIEW_PDF_BASE64, 'base64')
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="ICEEL_ACM_submission_template.pdf"',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
