import { readFile } from "node:fs/promises"
import path from "node:path"

const TEMPLATE_PAGES: Record<string, number> = {
  ieee: 3,
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ template: string; page: string }> },
) {
  const { template, page } = await params
  const pageNumber = Number(page)
  const pageCount = TEMPLATE_PAGES[template]

  if (!pageCount || !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
    return new Response("Template preview not found", { status: 404 })
  }

  try {
    const previewPath = path.join(
      process.cwd(),
      "tmp",
      "pdfs",
      `${template}-reference`,
      `page-${pageNumber}.png`,
    )
    const image = await readFile(previewPath)

    return new Response(image, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=3600",
      },
    })
  } catch (error) {
    console.error("读取模板预览失败:", error)
    return new Response("Template preview not found", { status: 404 })
  }
}
