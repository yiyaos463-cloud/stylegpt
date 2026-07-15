import { GCCCE_EN_PREVIEW_PDF_BASE64 } from '@/lib/builtin-templates/gccce-previews'

export const runtime = 'nodejs'

export async function GET() {
  return new Response(Buffer.from(GCCCE_EN_PREVIEW_PDF_BASE64, 'base64'), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="GCCCE2026_English_template.pdf"',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
