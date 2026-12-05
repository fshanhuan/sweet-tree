export type Candidate = {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  description: string;
  language: string;
  topics: string[];
  technicalCandidate?: boolean;
  evidence?: "feed_excerpt" | "user_supplied" | "platform_review";
  platform?: "bilibili" | "xiaohongshu";
  savedByUser?: boolean;
  creator?: string;
  durationSeconds?: number;
  durationScope?: 'video' | 'part';
  durationSource?: 'search' | 'metadata';
  creatorId?: string;
  discovery?: {query:string;root:string;branch:string;lane:'core'|'adjacent'|'recent'|'creator'|'gem'};
  imageAssets?: {path:string;sha256:string;mimeType:string}[];
  visualEvidence?: {index:number;sha256:string;observation:string;quote?:string}[];
  metrics?: { observedAt: string; views?: number; likes?: number; favorites?: number; comments?: number };
  review?: ContentReview;
  actualContent?: {
    text: string;
    kind: "article" | "transcript" | "image_text";
    fetchedAt: string;
    sha256: string;
    url: string;
    coverage: "full_text" | "partial";
    readerVersion?: number;
    codeRanges?: {start:number;end:number;kind:'block'|'inline'}[];
  };
};

export type ContentReview = {
  observedAt: string;
  method: "browser" | "connector";
  kind: "article" | "image_note" | "video";
  bodyRead: boolean;
  visuals?: { reviewed: number; total: number };
  videoSamples?: { atSeconds: number; finding: string }[];
  transcript?: { characters: number; coverage: "partial" | "full" };
  findings: string[];
  limits: string[];
};

export type PlatformLibrary = {
  observedAt: string;
  scope: string;
  platforms: { name: string; loginVerified: boolean; totalSaved?: number; folders?: { name: string; count: number }[] }[];
  items: Candidate[];
};

export type DigestItem = {
  id: string;
  summary: string;
  why: string;
  readMinutes?: number;
  kind: "main" | "extra";
  path?: "core" | "exploration" | "discovery";
  branch?: string;
  relatedTo?: string;
  fit?: number;
  quality?: number;
  contentCategory?: 'technical'|'news'|'creative'|'essay';
  technicalFocus?: {domain:'software'|'ai'|'hardware'|'data'|'imaging'|'audio';concepts:string[];takeaway:string};
  readingPurpose?: {kind:'news'|'evergreen';reason:string;support:string};
  contentTraits?: {kind:'principles'|'practical'|'tool_intro'|'buying';support:string}[];
  translation?: TranslationMeta;
  qualityReview?: QualityReview;
  contentLevel?: LearningLevel;
  branchProposal?: {topic:string;parent:string;connection:string;support:string};
  support?: string[];
  supportRefs?: number[];
  readHash?: string;
  visualEvidence?: {index:number;sha256:string;observation:string;quote?:string}[];
};

export type SelectionOutcome = {
  items: DigestItem[];
  proposedCount: number;
  rejectedCount: number;
  usage?: { input: number; output: number; cost: number };
};

export type Feedback = {
  syncId?: string;
  id: string;
  rating: "more" | "less" | "skip";
  title: string;
  topics: string[];
  reason?: string;
  reasonCodes?: string[];
  assessment?: Assessment;
  instruction?: PreferenceInstruction;
  path?: "core" | "exploration" | "discovery";
  branch?: string;
  relatedTo?: string;
  createdAt: string;
};

export type PreferenceRule={axis:'depth'|'approach'|'tools'|'buying';value:'deeper'|'gentler'|'principles'|'practical'|'balanced'|'reduce'|'normal'};
export type PreferenceInstruction={text:string;scope:string;rules:PreferenceRule[];unmatched:string[]};
export type DeliveryItem={id:string;source:string;topics:string[];relatedTo?:string;branch?:string;contentLevel?:LearningLevel;technicalDomain?:string;lowPopularity:boolean|null;readingLane:'news'|'evergreen'|'archive'|'unknown'};
export type Delivery={date:string;generatedAt:string;items:DeliveryItem[]};

export type Interest = {
  topic: string;
  confidence: "provisional" | "confirmed" | "learned";
  related: string[];
  strength?: number;
  level?: LearningLevel;
};

export type LearningLevel = 'unknown'|'introductory'|'intermediate'|'advanced';
export type Assessment = Partial<Record<'relevance'|'quality'|'novelty',number>>;
export type QualityReview = {specificity:number;evidence:number;originality:number;commercial:'none'|'disclosed'|'dominant';reason:string;support:string[];supportRefs?:number[]};
export type BranchHypothesis = {id:string;topic:string;parent:string;connection:string;status:'testing'|'accepted'|'dismissed';createdAt:string;updatedAt:string;evidence:{id:string;title:string;url:string;quote:string;readHash:string}[]};
export type TranslationMeta={status:'ready';sourceHash:string;titleZh:string;model:string;createdAt:string;coverage:'full_extracted_text';segments:number};
export type TranslationSegment={id:string;start:number;end:number;kind:'text'|'code'|'inline_code';text:string;literals?:string[]};
export type ArticleTranslation=TranslationMeta&{version:1|2;items:TranslationSegment[]};

export type Preferences = {
  status: "calibrating" | "confirmed";
  interests: Interest[];
  exclusions: string[];
  preferredFormats: string[];
  preferredPlatforms: string[];
  preferredCreators?: string[];
  editorial?: {technicalArticles:number;translateEnglish:boolean;diversify?:boolean};
  qualitySignals: string[];
  favoriteSignals?: { topic: string; confidence: "observed"; basis: string[]; caution: string }[];
  examples: { liked: string[]; disliked: string[] };
};

export type SourceStatus = {
  name: string;
  status: "ok" | "failed";
  count: number;
  error?: string;
  endpoint?: string;
  fallbackUsed?: boolean;
  cached?: boolean;
  checkedAt?: string;
  group?: string;
};

export type Collection = { candidates: Candidate[]; sources: SourceStatus[] };
export type RecommendedItem = Candidate & DigestItem;
export type Digest = {
  date: string;
  generatedAt: string;
  status: "recommended" | "no_match" | "no_new" | "source_failure" | "reading_failure" | "validation_failure";
  candidateCount: number;
  sources: SourceStatus[];
  items: RecommendedItem[];
  usage?: SelectionOutcome["usage"];
  pipelineVersion?: number;
  reading?: { discovered: number; attempted: number; available: number; suppliedToAI: number; failures: { id: string; title: string; reason: string }[] };
  sections?: {key:'articles'|'xiaohongshu'|'bilibili';target:number;actual:number;shortfall:number;reason:string}[];
  batches?: {index:number;count:number;characters:number;status:'ok'|'failed';error?:string}[];
  screening?: {proposed:number;validated:number;rejected:number;commercialFlags:number};
  articleBalance?: {technicalTarget:number;technicalActual:number;translated:number;translationFailures:{id:string;title:string;error:string}[]};
};

export type History = {
  recommended: string[];
  items: Candidate[];
  recommendationMeta: Pick<DigestItem, "id" | "path" | "branch" | "relatedTo">[];
  deliveries?: Delivery[];
};
