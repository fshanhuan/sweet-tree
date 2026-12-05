import { readFile } from "node:fs/promises";
import type { Feedback, Preferences } from "./types.ts";
import { FEEDBACK_REASONS } from './feedback-policy.ts';
import {calibrateInterests,latestFeedback} from './learning.ts';
import {activeInstructions,feedbackEffects,RULE_LABELS} from './corrections.ts';

export async function buildRecommendationProfile(preferencesPath: string, feedbackPath: string): Promise<string> {
  const preferences = JSON.parse(await readFile(preferencesPath, "utf8")) as Preferences;
  const feedback = JSON.parse(await readFile(feedbackPath, "utf8")) as Feedback[];
  const recent = latestFeedback(feedback).slice(-60);
  return JSON.stringify({
    calibrationStatus: preferences.status,
    explicitPreferences: preferences,
    calibratedInterests:calibrateInterests(preferences,feedback),
    recommendationInstructions:activeInstructions(feedback).map(entry=>({...entry,effect:RULE_LABELS[entry.rule.axis+':'+entry.rule.value]})),
    feedbackInterpretation:'太浅/太难调整难度；广告重调整质量；重复/已掌握/已看过调整新颖性；今天没空/太长调整时间适配；只有主题不对才是主题负信号，均不得扩展成对整个根兴趣的否定。喜欢单篇不代表喜欢所有器材购买评测。',
    observedFeedback: recent.map(event => ({...event,effects:feedbackEffects(event),reasons:event.reasonCodes?.map(code=>FEEDBACK_REASONS[code as keyof typeof FEEDBACK_REASONS])})),
  }, null, 2);
}
