import type JSZip from 'jszip'

const RESTRICTION_TAGS = [
  'documentProtection',
  'writeProtection',
  'readOnlyRecommended',
  'fileSharing',
  'trackRevisions',
  'formProt',
  'lock',
  'permStart',
  'permEnd',
]

function removeElement(xml: string, tag: string): string {
  return xml.replace(new RegExp(`<w:${tag}\\b[^>]*(?:\\/>|>[\\s\\S]*?<\\/w:${tag}>)`, 'gi'), '')
}

export function removeEditingRestrictionsFromXml(xml: string): string {
  return RESTRICTION_TAGS.reduce((result, tag) => removeElement(result, tag), xml)
}

/**
 * Remove every OOXML flag that can make an output DOCX read-only, require
 * permission, force tracked changes, or lock content controls. Formatting and
 * document objects are otherwise left intact.
 */
export async function makeDocxDirectlyEditable(zip: JSZip): Promise<void> {
  const editableParts = Object.keys(zip.files).filter(path =>
    /^word\/(?:document|settings|header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/i.test(path)
  )
  await Promise.all(editableParts.map(async path => {
    const part = zip.file(path)
    if (part) zip.file(path, removeEditingRestrictionsFromXml(await part.async('text')))
  }))

  const customProperties = zip.file('docProps/custom.xml')
  if (customProperties) {
    const xml = await customProperties.async('text')
    zip.file('docProps/custom.xml', xml.replace(
      /<property\b[^>]*\bname="(?:_?MarkAsFinal|_MarkAsFinal)"[^>]*>[\s\S]*?<\/property>/gi,
      '',
    ))
  }
}
