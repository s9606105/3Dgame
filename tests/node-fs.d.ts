// Minimal typing for the one Node API the solution generator uses (the repo has no @types/node).
declare module 'node:fs' {
  export function existsSync(path: URL | string): boolean;
  export function readFileSync(path: URL | string, enc: 'utf8'): string;
  export function writeFileSync(path: URL | string, data: string): void;
}
declare const process: { env: Record<string, string | undefined> };
