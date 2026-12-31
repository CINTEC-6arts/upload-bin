// watch-commit.ts
import { parseArgs } from "node:util";
import { $ } from "bun";

const { values, positionals } = parseArgs({
    args: Bun.argv,
    options: {
        ref: { type: "string", short: "r", default: "HEAD" },
        interval: { type: "string", short: "i", default: "15000" },
        help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
});

const repoUrl = positionals[2]; // [0] is bun, [1] is script path

if (values.help || !repoUrl) {
    console.log(`Usage: bun run watch-commit.ts <repo-url> [options]

Options:
  -r, --ref <ref>         Git ref to watch (default: HEAD)
  -i, --interval <ms>     Poll interval in milliseconds (default: 15000)
  -h, --help              Show this help message

Example:
  bun run watch-commit.ts https://github.com/oven-sh/bun.git -r refs/heads/main -i 30000`);
    process.exit(values.help ? 0 : 1);
}

const ref = values.ref;
const intervalMs = Number(values.interval);

if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    console.error(`Invalid --interval "${values.interval}". Must be a positive number.`);
    process.exit(1);
}

let lastHash: string | null = null;
let stopping = false;

async function fetchLatestCommitHash(url: string, targetRef: string): Promise<string> {
    const output = await $`git ls-remote ${url} ${targetRef}`.text();
    const firstLine = output.trim().split("\n")[0];
    const hash = firstLine?.split(/\s+/)[0];

    if (!hash) {
        throw new Error(`No commit hash returned for ref "${targetRef}" at ${url}`);
    }

    return hash;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve();
        const onAbort = () => {
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

async function poll(controller: AbortController) {
    while (!stopping && !controller.signal.aborted) {
        const startedAt = new Date().toISOString();

        try {
            const latestHash = await fetchLatestCommitHash(repoUrl, ref);

            if (lastHash === null) {
                lastHash = latestHash;
                console.log(`[${startedAt}] Initial commit: ${latestHash}`);
            } else if (latestHash !== lastHash) {
                const previousHash = lastHash;
                lastHash = latestHash;
                console.log(`[${startedAt}] New commit detected: ${previousHash} -> ${latestHash}`);
                // Trigger your deployment, webhook, or build hook here.
            } else {
                console.log(`[${startedAt}] Unchanged: ${latestHash}`);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[${startedAt}] Poll failed: ${message}`);
        }

        await sleep(intervalMs, controller.signal);
    }
}

const controller = new AbortController();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
        stopping = true;
        controller.abort();
    });
}

console.log(`Watching ${repoUrl} (${ref}) every ${intervalMs}ms...`);
await poll(controller);