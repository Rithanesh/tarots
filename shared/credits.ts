export interface ImgRec { cardId?: string; sourceUrl?: string; license?: string; licenseUrl?: string; author?: string; retrieved?: string; sha256?: string }
export interface CreditManifest { id: string; name: string; license: string; author: string; source: string; generated?: boolean; partial?: boolean; images?: ImgRec[] }

export function renderArtCredits(manifests: CreditManifest[]): string {
  const lines = ['# Art Credits', '', '_Generated from deck manifests by scripts/credits.ts. Do not edit by hand._', '']
  for (const m of manifests) {
    lines.push(`## ${m.name}`, '', `- Deck id: \`${m.id}\``, `- License: ${m.license}`, `- Author/source: ${m.author} (${m.source})`, `- Partial: ${m.partial ? 'yes (missing cards fall back to Arcana Original)' : 'no'}`)
    if (m.generated) lines.push('- Generated procedurally in this repository. Original design, personal use.')
    if (m.images?.length) {
      lines.push('', '| Card | Author | License | Source |', '|---|---|---|---|')
      for (const i of m.images) lines.push(`| ${i.cardId ?? ''} | ${i.author ?? 'unknown'} | ${i.license ?? ''} | ${i.sourceUrl ?? ''} |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

