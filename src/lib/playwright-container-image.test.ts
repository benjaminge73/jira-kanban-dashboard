import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, describe, expect, it } from "vitest"

const scriptPath = fileURLToPath(new URL("../../scripts/playwright-container-image.mjs", import.meta.url))
const temporaryDirectories: string[] = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("playwright-container-image", () => {
  it("derives the container tag from the resolved @playwright/test version", () => {
    const directory = mkdtempSync(join(tmpdir(), "playwright-image-"))
    temporaryDirectories.push(directory)
    const lockfilePath = join(directory, "package-lock.json")

    writeFileSync(
      lockfilePath,
      JSON.stringify({
        packages: {
          "node_modules/@playwright/test": { version: "9.8.7" },
        },
      }),
    )

    const result = spawnSync(process.execPath, [scriptPath, lockfilePath], {
      encoding: "utf8",
    })

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe("image=mcr.microsoft.com/playwright:v9.8.7-noble\n")
  })

  it("wires the e2e container to the lockfile-derived image", () => {
    const workflowPath = fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url))
    const workflow = readFileSync(workflowPath, "utf8")

    expect(workflow).toContain("playwright-image:")
    expect(workflow).toContain("node scripts/playwright-container-image.mjs >> \"$GITHUB_OUTPUT\"")
    expect(workflow).toContain("needs: [test, playwright-image]")
    expect(workflow).toContain("image: ${{ needs.playwright-image.outputs.image }}")
    expect(workflow).not.toMatch(/^\s+image: mcr\.microsoft\.com\/playwright:v/m)
  })
})
