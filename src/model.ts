export type Card = { term: string; definition: string; imageUrl?: string; termImageUrl?: string; imageSource?: string; termImageSource?: string };
export type DailyStudyCard = Card & { isNew: boolean };
export type ImageSuggestion = { url: string; title: string; source?: string };
export type DeckSummary = {
  id: string;
  title: string;
  description: string;
  cardCount: number;
  revision: number;
  known: number | null;
  studiedTotal: number | null;
};
export type Deck = DeckSummary & { cards: Card[]; cardsRevision: number; canEdit: boolean };
export type StudyResult = { id: string; known: number; total: number; completedAt: number; revision: number };
export type TestWordAnswer = { term: string; correct: boolean };
export type User = { name: string; email: string };
export type MailMode = 'email' | 'local' | 'off' | 'unavailable';
export type Session = {
  user: User | null;
  draftScope: string | null;
  mail: MailMode;
  verificationPending: boolean;
  googleEnabled: boolean;
  imageAI: boolean;
  googleImages: boolean;
  photoUploads: boolean;
};
export type ImageFeatures = Pick<Session, 'imageAI' | 'googleImages' | 'photoUploads'>;
export type DeviceSession = { id: string; current: boolean; device: string | null; expiresAt: number };
export type AccountDetails = {
  provider: 'password' | 'google';
  emailVerified: boolean;
  sessions: DeviceSession[];
};
export type StudyGroupSummary = { id: string; name: string; isOwner: boolean };
export type StudyGroup = StudyGroupSummary & {
  inviteToken: string | null;
  members: { name: string; isOwner: boolean; membershipId?: string }[];
  decks: DeckSummary[];
};
