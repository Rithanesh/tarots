// Tiny string table so translation stays possible later. Full i18n is out of scope.
export const S = {
  appName: 'Tarot Desktop',
  disclaimer: 'For reflection and entertainment. Not medical, legal, financial or mental-health advice.',
  pinNote: 'Keeps casual snoopers out. Data is not encrypted.',
  nav: { home: 'Home', new: 'New reading', readings: 'Readings', journal: 'Journal', library: 'Card Library', spreads: 'Spreads', settings: 'Settings' }
} as const
export const depthLabel = { quick: 'Quick', standard: 'Standard', deep: 'Deep' } as const
