import type { Candidate, DigestItem, SelectionOutcome } from "./types.ts";
import { hasReadEvidence, platformOf } from "./evidence.ts";
import { DAILY_TARGET, DAILY_MAIN_MAX, DAILY_DISCOVERY_MAX } from "./policy.ts";
import { videoExclusion } from './video-policy.ts';
import { normalizeEvidence,referenceQuotes } from './text-evidence.ts';
import {validateQuality} from './quality.ts';
import {validateTechnicalFocus} from './technical.ts';
import {validateReadingPurpose,validateContentTraits} from './editorial.ts';

export function validateSelection(payload: unknown, candidates: Candidate[], roots: Set<string>, pool=false,strict=false): SelectionOutcome {
  if (!payload || !Array.isArray((payload as { items?: unknown }).items)) throw new Error("模型响应缺少 items 数组");
  const proposals = (payload as { items: unknown[] }).items;
  const allowed = new Map(candidates.filter((candidate) => !candidate.savedByUser && hasReadEvidence(candidate) && !videoExclusion(candidate)).map((candidate) => [candidate.id,candidate]));
  const seen = new Set<string>();
  const items: DigestItem[] = [];
  let mains = 0, extras = 0, discoveries = 0;
  for (const raw of proposals) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as DigestItem;
    if (!allowed.has(item.id) || seen.has(item.id)) continue;
    const content = allowed.get(item.id)!.actualContent!;
    const candidate=allowed.get(item.id)!;
    let visualEvidence:DigestItem['visualEvidence'];
    if(platformOf(candidate)==='xiaohongshu' && candidate.imageAssets?.length) {
      if(!Array.isArray(item.visualEvidence))continue;
      const evidence=item.visualEvidence;
      if(evidence.length!==candidate.imageAssets.length || !candidate.imageAssets.every((asset,index)=>evidence.some(view=>view.index===index+1 && view.sha256===asset.sha256 && typeof view.observation==='string' && view.observation.trim().length>=8)))continue;
      visualEvidence=evidence.map(view=>({index:view.index,sha256:view.sha256,observation:view.observation.slice(0,600),quote:typeof view.quote==='string'?view.quote.slice(0,200):undefined}));
    }
    if (item.readHash !== content.sha256) continue;
    const normalize = (value: string) => normalizeEvidence(value,content.kind==='transcript');
    const quotes=[...(Array.isArray(item.support)?item.support:[]),...referenceQuotes(item.supportRefs,content.text,content.kind==='transcript')];
    const support = quotes.filter((quote): quote is string => typeof quote === 'string' && quote.length >= 12 && quote.length <= 300 && normalize(content.text).includes(normalize(quote))).slice(0,1).map(quote=>normalize(quote).slice(0,100));
    if (!support.length) continue;
    const qualityReview=validateQuality(item.qualityReview,candidate);
    const technicalFocus=validateTechnicalFocus(item.technicalFocus,candidate);
    const contentCategory=item.contentCategory==='technical'?(technicalFocus&&(!strict||(qualityReview?.specificity??0)>=4)?'technical':undefined):['news','creative','essay'].includes(item.contentCategory??'')?item.contentCategory:undefined;
    if(strict&&(!qualityReview||!['introductory','intermediate','advanced'].includes(item.contentLevel??'')))continue;
    let branchProposal:DigestItem['branchProposal'];
    const proposal=item.branchProposal;
    if(proposal&&typeof proposal.topic==='string'&&/^[^\r\n<>:/]{2,32}$/.test(proposal.topic)&&roots.has(proposal.parent)&&typeof proposal.connection==='string'&&proposal.connection.length>=12&&typeof proposal.support==='string'&&proposal.support.length>=12&&proposal.support.length<=300&&normalize(content.text).includes(normalize(proposal.support)))branchProposal={topic:proposal.topic,parent:proposal.parent,connection:proposal.connection.slice(0,400),support:proposal.support};
    if (typeof item.summary !== "string" || !item.summary.trim() || typeof item.why !== "string" || !item.why.trim()) continue;
    if (typeof item.quality !== "number" || item.quality < 4 || item.quality > 5) continue;
    if (typeof item.fit !== "number" || item.fit < (item.path === "core" ? 4 : item.path === "exploration" ? 3 : 2) || item.fit > 5) continue;
    if (item.kind !== "main" && item.kind !== "extra") continue;
    if (item.path !== "core" && item.path !== "exploration" && item.path !== "discovery") continue;
    if (item.path === "exploration" && (!item.branch || !item.relatedTo || !roots.has(item.relatedTo))) continue;
    if (item.path === "discovery" && (!item.branch || (!pool && discoveries >= DAILY_DISCOVERY_MAX))) continue;
    if (!pool && (items.length >= DAILY_TARGET || (item.kind === "main" ? mains >= DAILY_MAIN_MAX : extras >= DAILY_TARGET - DAILY_MAIN_MAX))) continue;
    seen.add(item.id);
    if (item.kind === "main") mains++; else extras++;
    if (item.path === "discovery") discoveries++;
    // Time estimates cannot be substantiated from a feed excerpt. Omit them.
    items.push({ id: item.id, summary: item.summary.slice(0, 1000), why: item.why.slice(0, 1000), kind: item.kind, path: item.path, branch: item.branch?.slice(0, 100), relatedTo: item.relatedTo, fit: item.fit, quality:item.quality, support, readHash:item.readHash,visualEvidence,qualityReview,contentLevel:item.contentLevel,branchProposal,contentCategory,technicalFocus:contentCategory==='technical'?technicalFocus:undefined,readingPurpose:validateReadingPurpose(item.readingPurpose,candidate),contentTraits:validateContentTraits(item.contentTraits,candidate) });
  }
  return { items, proposedCount: proposals.length, rejectedCount: proposals.length - items.length };
}
