import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(root, 'data');
await mkdir(dataDir, { recursive: true });

async function initializeJson(path, value) {
  try {
    await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    console.log(`created ${path.slice(root.length + 1)}`);
  }
}

await initializeJson(resolve(dataDir, 'preferences.json'), {
  status: 'calibrating',
  interests: [],
  exclusions: ['明星八卦', '综艺', '搞笑娱乐'],
  preferredFormats: [],
  preferredPlatforms: ['B站', '小红书'],
  preferredCreators: [],
  editorial: { technicalArticles: 4, translateEnglish: true, diversify: true },
  qualitySignals: ['有完整正文或字幕', '有具体论据或演示', '有清晰的信息增量'],
  examples: { liked: [], disliked: [] },
});
await initializeJson(resolve(dataDir, 'feedback.json'), []);
await initializeJson(resolve(dataDir, 'history.json'), { recommended: [], items: [], recommendationMeta: [], deliveries: [] });
await initializeJson(resolve(dataDir, 'manual-candidates.json'), []);
await initializeJson(resolve(dataDir, 'schedule.json'), { enabled: true, time: '21:00', timezone: 'Asia/Shanghai', intervalDays: 3 });
await initializeJson(resolve(dataDir, 'branch-hypotheses.json'), []);
await initializeJson(resolve(dataDir, 'platform-library.json'), { observedAt: null, scope: 'empty', platforms: [], items: [] });

for (const [name, example] of [['bilibili.json', 'bilibili.example.json'], ['xiaohongshu.json', 'xiaohongshu.example.json']]) {
  const target = resolve(root, name);
  try {
    await readFile(target, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const template = await readFile(resolve(root, example), 'utf8');
    await writeFile(target, template, 'utf8');
    console.log(`created ${name}`);
  }
}

console.log('Setup complete. Add your interests in the local web app and set DEEPSEEK_API_KEY before generating recommendations.');
