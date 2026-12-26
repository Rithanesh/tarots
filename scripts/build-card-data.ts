import { writeFileSync } from 'node:fs'
import { MAJORS, MINORS, RANKS, SUIT_INFO, SUIT_SYMBOL_NOTE } from './card-source'
import { CardSchema, SUITS, type Card } from '../shared/schemas'

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim()
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const NUM_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']

const ELEMENT_DESCRIPTORS: Record<string, { upright: string; reversed: string; kw: string[] }> = {
  fire: {
    upright: 'luminous, kinetic energy inviting bold expression and heartfelt momentum',
    reversed: 'flickering, overheated, or banked flame asking for steadier pacing',
    kw: ['vitality', 'spark', 'courageous action']
  },
  water: {
    upright: 'fluid, empathetic currents honoring vulnerability, intuition, and emotional depth',
    reversed: 'stirred, guarded, or overflowing tides calling for gentle boundaries',
    kw: ['empathy', 'intuition', 'emotional depth']
  },
  air: {
    upright: 'crisp, lucid clarity supporting honest speech, discernment, and fresh perspective',
    reversed: 'cloudy, restless, or sharp thoughts inviting quiet reflection before speaking',
    kw: ['clarity', 'discernment', 'perspective']
  },
  earth: {
    upright: 'steady, tangible presence rooted in patience, craft, and embodied care',
    reversed: 'heavy, hesitant, or restless footing asking you to simplify and re-ground',
    kw: ['grounding', 'stewardship', 'steadiness']
  }
}

const RANK_NUANCE: Record<string, { style: string; stage: string; love: string; career: string; growth: string; kw: string }> = {
  Ace: {
    style: 'a pure seed of potential',
    stage: 'the opening spark before momentum builds',
    love: 'A fresh emotional opening or honest spark invites curiosity without rushing outcomes.',
    career: 'An emerging opportunity, concept, or initiative is ready to take its first practical shape.',
    growth: 'Welcome this raw beginning and give it space to breathe before judging where it leads.',
    kw: 'potential'
  },
  Two: {
    style: 'a poised threshold between two pulls',
    stage: 'balance, partnership, and deliberate choice',
    love: 'Mutual pacing, honest listening, and balancing closeness with autonomy deepen trust.',
    career: 'Weighing options carefully or harmonizing two priorities sharpens your direction.',
    growth: 'Notice the quiet power of holding tension calmly until the right alignment reveals itself.',
    kw: 'equilibrium'
  },
  Three: {
    style: 'an expanding current taking visible form',
    stage: 'collaboration, growth, and early expression',
    love: 'Shared warmth, honest expression, and room to grow side by side bring vitality.',
    career: 'Collaboration, feedback, and creative expansion reward openness and patience.',
    growth: 'Celebrate early signs of movement and keep tending what you have set in motion.',
    kw: 'expansion'
  },
  Four: {
    style: 'a stabilizing structure holding energy in place',
    stage: 'consolidation, pause, and protective boundaries',
    love: 'Safety, reliable presence, and breathing room help tenderness settle deeply.',
    career: 'Protecting your focus, consolidating gains, and reinforcing routines bring resilience.',
    growth: 'Rest inside what you have built—just check that comfort does not harden into stagnation.',
    kw: 'stability'
  },
  Five: {
    style: 'a disruptive ripple shaking loose old comfort',
    stage: 'friction, loss, challenge, and honest recalibration',
    love: 'Unspoken friction or vulnerability surfaces so real understanding can take root.',
    career: 'Competing priorities or shifting demands test flexibility and clarity of purpose.',
    growth: 'Meet discomfort as information rather than failure; growth often begins where certainty cracks.',
    kw: 'recalibration'
  },
  Six: {
    style: 'a restorative bridge easing tension into flow',
    stage: 'harmony, reciprocity, healing, and forward passage',
    love: 'Kindness, fair give-and-take, and softened guards invite genuine closeness.',
    career: 'Recognition, fair exchange, or smoother teamwork restores steady confidence.',
    growth: 'Allow yourself to receive support as graciously as you offer it.',
    kw: 'reciprocity'
  },
  Seven: {
    style: 'a reflective checkpoint asking for strategy',
    stage: 'assessment, discernment, patience, and inner resolve',
    love: 'Pausing to check your real feelings and expectations clarifies what you truly desire.',
    career: 'Long-term assessment, thoughtful positioning, and persistence protect your investment.',
    growth: 'Step back from urgency so you can distinguish intuition from impulse.',
    kw: 'discernment'
  },
  Eight: {
    style: 'a concentrated current of movement or devotion',
    stage: 'momentum, focused effort, release, or discipline',
    love: 'Intentional effort—or honestly releasing a stuck pattern—shifts the relationship dynamic.',
    career: 'Skill-building, decisive momentum, and disciplined focus compound your progress.',
    growth: 'Pay attention to where your daily energy actually flows; small repetitions shape big changes.',
    kw: 'momentum'
  },
  Nine: {
    style: 'a solitary summit nearing completion',
    stage: 'culmination, resilience, self-reliance, and reflection',
    love: 'Knowing yourself deeply allows you to show up whole, honest, and unhurried in love.',
    career: 'Near-completion resilience and earned competence deserve recognition and rest.',
    growth: 'Honor how far you have walked before bracing for the next stretch.',
    kw: 'culmination'
  },
  Ten: {
    style: 'a full cycle reaching its peak weight and closure',
    stage: 'completion, legacy, saturation, and transition',
    love: 'Shared history, deep commitment, or the honest end of an old cycle shapes what comes next.',
    career: 'Long-term outcomes and full responsibilities call for clear delegation and perspective.',
    growth: 'Integrate the full lesson of this cycle so you enter the next chapter lighter and wiser.',
    kw: 'completion'
  },
  Page: {
    style: 'a curious, receptive apprentice bearing a fresh message',
    stage: 'exploration, learning, openness, and playful inquiry',
    love: 'Tender curiosity, candid messages, and a willingness to stay open spark freshness.',
    career: 'Beginner’s curiosity, study, and exploratory prototypes unlock unexpected insights.',
    growth: 'Stay teachable and gently skeptical of perfectionism while trying something new.',
    kw: 'curiosity'
  },
  Knight: {
    style: 'a kinetic messenger moving boldly toward a horizon',
    stage: 'pursuit, devotion, motion, and expressive drive',
    love: 'Expressive pursuit and vivid devotion energize connection—temper haste with listening.',
    career: 'Decisive action, initiative, and visible momentum push projects forward quickly.',
    growth: 'Aim your intensity consciously so enthusiasm builds rather than burns out.',
    kw: 'pursuit'
  },
  Queen: {
    style: 'an inward, nurturing steward of emotional and creative mastery',
    stage: 'receptive wisdom, warmth, authenticity, and grounded presence',
    love: 'Warm presence, deep listening, and steady self-worth create an inviting refuge.',
    career: 'Composed leadership, emotional intelligence, and quiet mastery inspire trust.',
    growth: 'Hold space for yourself with the same generosity and steadiness you extend to others.',
    kw: 'inward mastery'
  },
  King: {
    style: 'an outward, principled steward guiding energy with maturity',
    stage: 'accountable leadership, clarity, composure, and lasting vision',
    love: 'Consistent commitment, fairness, and steady emotional maturity anchor deep partnership.',
    career: 'Strategic judgment, integrity, and calm authority turn vision into durable results.',
    growth: 'Lead your own choices with patience, fairness, and quiet self-respect.',
    kw: 'stewardship'
  }
}

const MAJOR_EXTRA_KW: Record<number, string[]> = {
  0: ['leap of faith', 'wonder', 'unscripted path'],
  1: ['manifestation', 'channeling', 'clarity of intent'],
  2: ['sacred silence', 'discernment', 'subconscious'],
  3: ['fertility', 'sensuality', 'generous care'],
  4: ['steadiness', 'protection', 'self-mastery'],
  5: ['wisdom', 'ritual', 'integrity'],
  6: ['devotion', 'harmony', 'conscious commitment'],
  7: ['momentum', 'aligned will', 'triumph'],
  8: ['gentle power', 'fortitude', 'poise'],
  9: ['introspection', 'lantern light', 'discernment'],
  10: ['synchronicity', 'evolution', 'pivot'],
  11: ['integrity', 'clarity', 'equanimity'],
  12: ['stillness', 'reorientation', 'grace'],
  13: ['metamorphosis', 'closure', 'rebirth'],
  14: ['alchemy', 'equilibrium', 'healing flow'],
  15: ['liberation', 'awareness', 'reclaiming agency'],
  16: ['breakthrough', 'awakening', 'honest ground'],
  17: ['serenity', 'optimism', 'rejuvenation'],
  18: ['mystery', 'deep psyche', 'nuance'],
  19: ['radiance', 'optimism', 'wholeness'],
  20: ['reckoning', 'clarity', 'renewal'],
  21: ['fulfillment', 'synthesis', 'mastery']
}

const dedupe = (list: string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))]

export function buildCards(): Card[] {
  const cards: Card[] = []
  for (const m of MAJORS) {
    const el = ELEMENT_DESCRIPTORS[m.element]
    const kw = dedupe([...m.kw, ...(MAJOR_EXTRA_KW[m.n] ?? []), el.kw[0]])
    const upLong = `${m.up} Through its ${m.element} current (${m.astro}), this Major Arcana archetype brings ${el.upright}. In love: ${m.love} In work: ${m.career} For personal growth: ${m.growth}`
    const revLong = `${m.rev} When reversed, this ${m.element} energy can feel like ${el.reversed}. Return to the heart of the card: ${m.growth}`
    const sym = `${m.sym} Associated with ${cap(m.element)} and ${m.astro}, it invites deeper attention to ${m.themes.join(', ')}.`
    cards.push({
      id: slug(m.name),
      name: m.name,
      arcana: 'major',
      suit: null,
      number: m.n,
      rank: null,
      element: m.element,
      astrology: m.astro,
      tone: m.tone,
      keywords: kw,
      upright: {
        short: firstSentence(m.up),
        medium: m.up,
        long: upLong
      },
      reversed: {
        short: firstSentence(m.rev),
        medium: m.rev,
        long: revLong
      },
      love: `${m.love} Let ${m.kw[0]} and ${m.kw[1] ?? m.kw[0]} guide honest conversations.`,
      career: `${m.career} Leaning into ${m.kw[0]} supports steady, values-aligned progress.`,
      general: m.up,
      growth: `${m.growth} Reflect on how ${m.themes.join(' and ')} are shaping your choices right now.`,
      symbolism: sym,
      themes: dedupe([...m.themes, m.element]),
      reflectionQuestions: [m.q[0], m.q[1]],
      reviewStatus: 'draft',
      origin: 'original-draft'
    })
  }

  for (const suit of SUITS) {
    const info = SUIT_INFO[suit]
    const el = ELEMENT_DESCRIPTORS[info.element]
    MINORS[suit].forEach((row, i) => {
      const [kwText, up, rev, tone] = row
      const baseKw = kwText.split(',').map((s) => s.trim())
      const rank = RANKS[i]
      const number = i + 1
      const name = `${rank} of ${cap(suit)}`
      const rn = RANK_NUANCE[rank]
      const kw = dedupe([...baseKw, rn.kw, el.kw[0], el.kw[1], el.kw[2]])
      const symbolism =
        number === 1
          ? `A hand emerging from a cloud offering ${SUIT_SYMBOL_NOTE[suit]}, embodying ${rn.style} in the element of ${cap(info.element)}.`
          : number <= 10
            ? `${NUM_WORDS[number]} ${SUIT_SYMBOL_NOTE[suit]}; the number ${number} marks ${rn.stage}, echoing ${el.upright}.`
            : `A ${rank.toLowerCase()} figure holding the emblem of ${suit}, expressing ${info.domain} as ${rn.style}.`
      const love = `${info.love} ${rn.love} With ${baseKw[0]} in focus, notice how it shapes openness and trust in your closest bonds.`
      const career = `${info.career} ${rn.career} The theme of ${baseKw[0]} highlights where attention pays off most right now.`
      const growth = `${info.growth} ${rn.growth} Notice how ${baseKw[1] ?? baseKw[0]} appears in your daily rhythm and what small step honors it.`
      const upMed = `${up} As ${rn.style}, it brings ${baseKw[0]} and ${baseKw[1] ?? baseKw[0]} into ${info.domain}.`
      const revMed = `${rev} Reversed, this ${suit} energy can reflect ${el.reversed}.`
      cards.push({
        id: slug(name),
        name,
        arcana: 'minor',
        suit,
        number,
        rank,
        element: info.element,
        astrology: info.astro,
        tone: TONE[tone],
        keywords: kw,
        upright: {
          short: firstSentence(up),
          medium: upMed,
          long: `${upMed} ${growth}`
        },
        reversed: {
          short: firstSentence(rev),
          medium: revMed,
          long: `${revMed} In the suit of ${suit} (${info.domain}), pause to check where ${baseKw[0]} needs gentler balance or clearer boundaries.`
        },
        love,
        career,
        general: upMed,
        growth,
        symbolism,
        themes: dedupe([baseKw[0], baseKw[1] ?? baseKw[0], suit, rn.kw]),
        reflectionQuestions: [
          `Where does ${baseKw[0]} show up in my life right now, and what is it teaching me?`,
          `What would a healthy, grounded balance of ${baseKw[1] ?? baseKw[0]} look like for me this week?`
        ],
        reviewStatus: 'draft',
        origin: 'original-draft'
      })
    })
  }
  return cards.map((c) => CardSchema.parse(c))
}

const TONE = { p: 'positive', m: 'mixed', c: 'challenging' } as const

if (process.argv[1]?.endsWith('build-card-data.ts')) {
  const cards = buildCards()
  writeFileSync('src/data/cards.json', JSON.stringify(cards, null, 1) + '\n')
  console.log(`wrote ${cards.length} cards`)
}
