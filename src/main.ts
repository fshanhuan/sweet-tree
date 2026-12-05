import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateDigest, renderDigest } from "./engine.ts";
import { saveFeedback } from "./store.ts";
import { closeBilibili } from "./bilibili.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [command, id, rating, ...reason] = process.argv.slice(2);
try {
  if (command === "feedback" && id && ["more", "less", "skip"].includes(rating)) {
    await saveFeedback(root, id, rating as "more" | "less" | "skip", reason.join(" "));
    console.log("反馈已保存");
  } else if (!command || command === "generate") {
    console.log(renderDigest(await generateDigest(root, process.argv.includes("--refresh"))));
  } else throw new Error("用法：pnpm start generate [--refresh] | pnpm start feedback <id> <more|less|skip> [原因]");
} catch (error) { console.error(error instanceof Error ? error.message : "运行失败"); process.exitCode = 1; }
finally { await closeBilibili(); }
