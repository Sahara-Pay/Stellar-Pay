import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import path from "path";

function parseSemver(ver: string): [number, number, number] {
  const clean = ver.replace(/^[^\d]*/, "");
  const [maj = "0", min = "0", pat = "0"] = clean.split(".");
  return [Number(maj), Number(min), Number(pat)];
}

function isAtLeast(ver: string, minVer: [number, number, number]): boolean {
  const [maj, min, pat] = parseSemver(ver);
  if (maj !== minVer[0]) return maj > minVer[0];
  if (min !== minVer[1]) return min > minVer[1];
  return pat >= minVer[2];
}

describe("Soroban SDK Dependency Audit", () => {
  const cargoTomlPath = path.resolve(__dirname, "../../../contracts/Cargo.toml");

  it("should use soroban-sdk >= 21.7.7 (Protocol 22+ compatible) in Cargo.toml", () => {
    expect(existsSync(cargoTomlPath)).toBe(true);
    const content = readFileSync(cargoTomlPath, "utf8");

    const runtimeMatch = content.match(/soroban-sdk\s*=\s*\{\s*version\s*=\s*"([^"]+)"/);
    const devMatch = content.match(/soroban-sdk\s*=\s*\{\s*version\s*=\s*"([^"]+)"\s*,\s*features/);

    expect(runtimeMatch).not.toBeNull();
    expect(isAtLeast(runtimeMatch![1]!, [21, 7, 7])).toBe(true);

    expect(devMatch).not.toBeNull();
    expect(isAtLeast(devMatch![1]!, [21, 7, 7])).toBe(true);
  });
});
