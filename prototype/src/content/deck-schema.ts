export type DesignLang = 'zh' | 'en' | 'ja';
export interface DesignCard {
  id: string; name: string; cls: DesignLang | 'neutral'; flow: string;
  tier: number; channel: string; affix: boolean;
}
export interface DesignDeck {
  profile: 'first-batch'; id: string; name: string; cls: DesignLang;
  ult: string; cards: string[]; channel: 'full' | 'gift'; coreIds: string[];
}
export interface DeckValidation {
  valid: boolean; errors: string[]; runtimeReady: boolean; runtimeReasons: string[];
}
