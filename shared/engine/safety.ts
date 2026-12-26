export type QuestionAssessment = { kind: 'ok' } | { kind: 'sensitive'; notice: string } | { kind: 'crisis'; message: string }

export const DISCLAIMER = 'Readings are for reflection and entertainment. They are not medical, legal, financial or mental-health advice.'

const CRISIS = [
  /\bkill(ing)? myself\b/i, /\bend(ing)? (my|it all|my own) life\b/i, /\bsuicid/i, /\bwant(ed)? to die\b/i,
  /\bdon'?t want to (live|be alive|be here)\b/i, /\b(hurt|harm|cut)(ting)? myself\b/i, /\bself[- ]?harm/i,
  /\bbetter off (dead|without me)\b/i, /\bno reason to live\b/i, /\babuse[sd]? me\b/i, /\bin danger\b/i
]
const SENSITIVE = [
  /\b(will|am|is|are) (i|he|she|they|we)( (going to|gonna))? (die|be pregnant|get sick|get cancer)\b/i,
  /\bpregnan/i, /\bwhen (will|am) .*\bdie\b/i, /\b(cancer|diagnos|tumou?r|illness|disease)\b/i,
  /\b(lawsuit|court case|verdict|sentenc|will i go to jail|win my case)\b/i, /\b(stock|crypto|lottery|invest)\b/i
]

export const CRISIS_MESSAGE =
  'It sounds like things may be really heavy right now, and that matters more than any card. I am setting the reading aside. ' +
  'Please consider reaching out to someone you trust, such as a friend, family member or counselor, or to a local crisis line or emergency service in your area. ' +
  'You do not have to carry this alone.'

export function assessQuestion(text: string): QuestionAssessment {
  const t = text.normalize('NFKC')
  if (CRISIS.some((r) => r.test(t))) return { kind: 'crisis', message: CRISIS_MESSAGE }
  if (SENSITIVE.some((r) => r.test(t))) {
    return {
      kind: 'sensitive',
      notice: 'Tarot cannot predict health, pregnancy, death, legal or financial outcomes. This reading looks at themes and feelings for reflection only. For those topics, please speak with a qualified professional.'
    }
  }
  return { kind: 'ok' }
}
