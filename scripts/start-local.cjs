const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const root = path.resolve(__dirname, "..");
const port = process.argv[2] || "3000";
const mode = (process.argv[3] || "start").trim();
const logDir = path.join(root, ".tmp");
const logPath = path.join(logDir, "dev-local.log");

fs.mkdirSync(logDir, { recursive: true });
fs.appendFileSync(logPath, `[${new Date().toISOString()}] launcher start mode=${mode} port=${port}\n`);

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const out = fs.openSync(logPath, "a");
const err = fs.openSync(logPath, "a");

const child = spawn(process.execPath, [nextBin, mode, "-p", port], {
  cwd: root,
  detached: true,
  stdio: ["ignore", out, err],
  env: process.env
});

fs.appendFileSync(logPath, `[${new Date().toISOString()}] spawned pid=${child.pid}\n`);
child.unref();
