import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const lockfilePath = resolve(process.argv[2] ?? "package-lock.json")
const lockfile = JSON.parse(readFileSync(lockfilePath, "utf8"))
const version = lockfile.packages?.["node_modules/@playwright/test"]?.version

if (typeof version !== "string" || version.length === 0) {
  throw new Error(`Unable to resolve @playwright/test from ${lockfilePath}`)
}

process.stdout.write(`image=mcr.microsoft.com/playwright:v${version}-noble\n`)
