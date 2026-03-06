import { readFileSync, existsSync, mkdirSync, copyFileSync } from "fs";
import { homedir } from "os";
import { resolve, join, dirname } from "path";
import { fileURLToPath } from "url";
import type { Config } from "../types/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const XDG_CONFIG_HOME =
  process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
const CONFIG_DIR = join(XDG_CONFIG_HOME, "filesystemai");
const CONFIG_PATH = join(CONFIG_DIR, "config.json");

function getPackageRoot(): string {
  return resolve(__dirname, "../..");
}

const SAMPLE_CONFIG_PATH = join(getPackageRoot(), "config.sample.json");

export function expandPath(filePath: string): string {
  if (filePath.startsWith("~")) {
    return filePath.replace("~", homedir());
  }
  return filePath;
}

export function loadConfig(): Config {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }

  if (!existsSync(CONFIG_PATH)) {
    if (existsSync(SAMPLE_CONFIG_PATH)) {
      copyFileSync(SAMPLE_CONFIG_PATH, CONFIG_PATH);
      console.error(`Created config file: ${CONFIG_PATH}`);
      console.error(`Review and adjust settings, especially protectedPaths.`);
    } else {
      console.error(`Config file not found: ${CONFIG_PATH}`);
      console.error(`Sample config not found: ${SAMPLE_CONFIG_PATH}`);
      console.error(`Create a config file manually.`);
      process.exit(1);
    }
  }

  const raw = readFileSync(CONFIG_PATH, "utf-8");
  const config: Config = JSON.parse(raw);

  config.protectedPaths = config.protectedPaths.map(expandPath);
  config.stagingFile = expandPath(config.stagingFile);

  return config;
}

export function isProtectedPath(filePath: string, config: Config): boolean {
  const normalized = expandPath(filePath);
  return config.protectedPaths.some(
    (pp) => normalized === pp || normalized.startsWith(pp + "/")
  );
}

export function getConfigPath(): string {
  return CONFIG_PATH;
}

export function getConfigDir(): string {
  return CONFIG_DIR;
}
