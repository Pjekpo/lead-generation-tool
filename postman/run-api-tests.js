#!/usr/bin/env node
// Runs the Postman collection with Newman against throwaway local servers.
//   npm run test:api            regression suite (used in CI)
//   npm run test:api:defects    known-defect checks (expected to fail until each defect is fixed)
// The servers start with APIFY_TOKEN blank, so no paid Apify run can ever be triggered.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const newman = require("newman");

const ROOT = path.resolve(__dirname, "..");
const COLLECTION = path.join(__dirname, "lead-generation-tool.postman_collection.json");
const ENVIRONMENT = path.join(__dirname, "local.postman_environment.json");
const FIXTURE = path.join(__dirname, "fixtures", "last-run-results.json");
const RESULTS_DIR = path.join(__dirname, "results");
const SNAPSHOT_FILES = [".last-run-results.json", "last-run-results.csv"].map((f) => path.join(ROOT, f));
const RATE_LIMIT_MAX = 3;
const defectsMode = process.argv.includes("--defects");

const servers = [];

function startServer(port, extraEnv = {}) {
  const env = {
    ...process.env,
    PORT: String(port),
    // Blank values win over .env / .env.local because dotenv never overrides variables that already exist.
    APIFY_TOKEN: "",
    APIFY_ACTOR_GOOGLE_MAPS: "",
    WEBSITE_REDIRECT_CHECK_ENABLED: "false",
    APP_API_MAX_REQUESTS: "1000",
    ...extraEnv,
  };
  const child = spawn(process.execPath, ["server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  servers.push(child);
  return waitForHealth(`http://localhost:${port}/api/health`, () => output);
}

async function waitForHealth(url, getOutput, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server at ${url} did not start:\n${getOutput()}`);
}

function runFolders(label, folders) {
  return new Promise((resolve, reject) => {
    newman.run(
      {
        collection: require(COLLECTION),
        environment: require(ENVIRONMENT),
        envVar: [{ key: "rateLimitMax", value: String(RATE_LIMIT_MAX) }],
        folder: folders,
        reporters: ["cli", "junit"],
        reporter: { junit: { export: path.join(RESULTS_DIR, `${label}.xml`) } },
      },
      (err, summary) => (err ? reject(err) : resolve(summary.run.failures.length))
    );
  });
}

function backupSnapshots() {
  return SNAPSHOT_FILES.filter((f) => fs.existsSync(f)).map((f) => {
    const backup = `${f}.bak-api-tests`;
    fs.renameSync(f, backup);
    return [f, backup];
  });
}

function restoreSnapshots(backups) {
  for (const f of SNAPSHOT_FILES) if (fs.existsSync(f)) fs.rmSync(f);
  for (const [original, backup] of backups) fs.renameSync(backup, original);
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const backups = backupSnapshots();
  let failures = 0;
  try {
    if (defectsMode) {
      await startServer(3102, { APP_API_MAX_REQUESTS: String(RATE_LIMIT_MAX) });
      const stillFailing = await runFolders("known-defects", ["Known defects"]);
      console.log(`\n${stillFailing} known-defect assertion(s) still failing. Each one is fixed when it passes.`);
      return 0;
    }

    await Promise.all([
      startServer(3100),
      startServer(3101, { APP_API_MAX_REQUESTS: String(RATE_LIMIT_MAX) }),
    ]);
    failures += await runFolders("regression", ["Health and config", "Lead search validation", "Saved results: none yet"]);
    fs.copyFileSync(FIXTURE, SNAPSHOT_FILES[0]);
    failures += await runFolders("saved-results", ["Saved results: seeded"]);
    failures += await runFolders("rate-limiting", ["Rate limiting"]);
    console.log(failures ? `\n${failures} API test failure(s).` : "\nAll API tests passed.");
    return failures ? 1 : 0;
  } finally {
    servers.forEach((s) => s.kill());
    restoreSnapshots(backups);
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    servers.forEach((s) => s.kill());
    process.exit(1);
  }
);
